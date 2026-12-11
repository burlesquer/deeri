import type { SessionResult, UserDto } from '@deeri/shared';
import type { Result } from '../../common/result';
import type { Endpoints } from '../api/endpoints';
import type { TokenStore } from './store';
import type { VerificationVault } from './verification-vault';

export interface SessionManagerOptions {
  endpoints: Pick<Endpoints, 'me' | 'logout'>;
  tokenStore: TokenStore;
  /** 로그아웃하거나 다른 사용자로 바뀌면 비운다. 슬랙 인증 토큰이 세션보다 오래 남지 않게 한다. */
  vault: Pick<VerificationVault, 'clearAll'>;
  /** 두 창에 session:changed를 알린다. */
  onChange: (user: UserDto | null) => void;
}

export interface SessionManager {
  getUser(): UserDto | null;
  /** 저장된 토큰이 있으면 /me로 사용자를 복원한다. 서버에 닿지 못하면 토큰은 남겨 둔다. */
  restore(): Promise<UserDto | null>;
  establish(session: SessionResult): UserDto;
  setUser(user: UserDto): void;
  logout(): Promise<void>;
  /** 서버에 알리지 않고 이 기기의 세션만 지운다. (탈퇴처럼 서버 쪽 세션이 이미 없어진 경우)
   */
  forget(): void;
  /** 인증이 필요한 호출을 감싼다. 서버가 UNAUTHORIZED를 돌려주면 세션을 정리한다. */
  guard<T>(call: () => Promise<Result<T>>): Promise<Result<T>>;
}

export function createSessionManager(options: SessionManagerOptions): SessionManager {
  const { endpoints, tokenStore, vault, onChange } = options;
  let user: UserDto | null = null;

  const publish = (next: UserDto | null): void => {
    // 로그인, 로그아웃, 계정 전환처럼 사용자가 달라지는 순간마다 인증 토큰을 버린다.
    if ((next?.id ?? null) !== (user?.id ?? null)) vault.clearAll();
    user = next;
    onChange(next);
  };

  const drop = (): void => {
    tokenStore.clear();
    vault.clearAll();
    publish(null);
  };

  async function guard<T>(call: () => Promise<Result<T>>): Promise<Result<T>> {
    const tokenAtCall = tokenStore.get();
    const result = await call();
    // 응답을 기다리는 사이 다시 로그인했다면, 예전 토큰에 대한 401로 새 세션을 지우지 않는다.
    const sameSession = tokenStore.get() === tokenAtCall;
    if (!result.ok && result.error.code === 'UNAUTHORIZED' && sameSession) drop();
    return result;
  }

  return {
    getUser: () => user,
    async restore() {
      if (user || !tokenStore.get()) return user;
      const tokenAtCall = tokenStore.get();
      const result = await guard(() => endpoints.me());
      // 기다리는 사이 로그아웃/재로그인했다면 늦게 온 응답은 버린다.
      if (result.ok && tokenStore.get() === tokenAtCall) publish(result.data);
      return user;
    },
    establish(session) {
      // 메모리에는 즉시 반영된다. 디스크 저장은 뒤에서 끝나며 실패해도 거부되지 않는다.
      void tokenStore.set(session.token);
      publish(session.user);
      return session.user;
    },
    setUser(next) {
      // 로그아웃한 뒤 늦게 도착한 응답으로 로그인 상태가 되살아나지 않게 한다.
      if (tokenStore.get()) publish(next);
    },
    async logout() {
      // 서버에 닿지 못해도 이 기기에서는 로그아웃한다.
      if (tokenStore.get()) await endpoints.logout();
      drop();
    },
    forget: drop,
    guard,
  };
}
