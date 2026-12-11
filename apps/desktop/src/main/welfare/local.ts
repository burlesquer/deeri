import { join } from 'node:path';
import type { UserDto, WelfareAccountDto } from '@deeri/shared';
import { createCollector } from '@deeri/welfare-collector';
import { accountView, type WelfareAccountView } from '../../common/welfare-account';
import type { Result } from '../../common/result';
import type { Endpoints } from '../api/endpoints';
import type { WelfareDriver } from '../env';
import { logError } from '../log';
import type { SafeStorageLike } from '../session/store';
import { createCollectRunner, type CollectApi } from './collect-runner';
import { COLLECT_CHECK_MS, firstRunDelayMs, shouldDropCredentials } from './collect-steps';
import { createCredentialVault, type VaultFileSystem } from './credential-vault';
import { createVerifyLimiter, type LimiterFileSystem } from './verify-limiter';
import { createVerifyService, type VerifyService } from './verify-service';

const WELFARE_DIR = 'welfare';
const LIMITER_FILE = 'verify-attempts.json';
const BROWSER_PROFILES_DIR = 'browser';

export interface WelfareLocalOptions {
  /** app.getPath('userData') */
  userData: string;
  fs: VaultFileSystem & LimiterFileSystem;
  safeStorage: SafeStorageLike;
  driver: WelfareDriver;
  endpoints: Pick<
    Endpoints,
    'welfareCollectPlan' | 'welfareCollectUpload' | 'welfareCaptureUpload' | 'welfareReportFailure' | 'welfareReportVerified'
  >;
  getUser: () => UserDto | null;
  /** 세션 가드: UNAUTHORIZED면 세션을 정리한다. */
  guard: <T>(call: () => Promise<Result<T>>) => Promise<Result<T>>;
  /** 두 창에 welfare:changed를 알린다. */
  onChanged: () => void;
  /** 컴퓨터를 켤 때 자동으로 실행됐는지. 그렇다면 첫 수집을 조금 미룬다. */
  autostarted: boolean;
}

/** 이 PC에서 하는 복후비 일: 우리카드 인증, 계정 보관, 자동 수집 */
export interface WelfareLocal {
  verify: VerifyService;
  /** 서버의 계정 상태에 이 PC의 상태를 덧씌운다. 서버와 어긋난 저장 계정은 여기서 지운다. */
  accountView(user: UserDto, server: WelfareAccountDto): Promise<WelfareAccountView>;
  /** 인증을 해제했다: 돌던 수집을 멈추고 이 PC에 저장한 우리카드 계정을 지운다. 인증 실패 기록(한 시간 제한)은 남는다. */
  unverified(userId: string): void;
  /** 탈퇴했다: 이 PC에 저장한 그 사람의 우리카드 계정을 지운다. */
  forgetUser(userId: string): void;
  /** 세션이 바뀔 때마다 부른다(로그인, 로그아웃, 내 정보 갱신). */
  onSession(user: UserDto | null): void;
  /** 정시 수집 확인을 시작한다. */
  start(): void;
  /** 절전에서 깨어났다: 한 시간이 지났으면 밀린 수집을 한다. */
  resumed(): void;
  /** 앱을 끌 때: 타이머를 멈추고 돌던 브라우저를 끝낸다. */
  dispose(): Promise<void>;
}

/**
 * 수집기, 보관함, 인증, 자동 수집을 엮는다. 여기에는 판단이 없다:
 * 규칙은 collect-steps / verify-limiter / collect-runner / verify-service에 있고 각각 테스트한다.
 */
export function createWelfareLocal(options: WelfareLocalOptions): WelfareLocal {
  const { userData, fs, safeStorage, endpoints, getUser, guard, onChanged } = options;
  const dir = join(userData, WELFARE_DIR);

  const vault = createCredentialVault({ safeStorage, fs, dir });
  const limiter = createVerifyLimiter({ fs, dir, filePath: join(dir, LIMITER_FILE), now: Date.now });
  // 설치된 Edge/Chrome을 쓴다. 작업마다 새 프로필 폴더를 만들고 끝나면 지운다.
  const collector = createCollector({ driver: options.driver, userDataRoot: join(dir, BROWSER_PROFILES_DIR) });

  const api: CollectApi = {
    plan: () => guard(() => endpoints.welfareCollectPlan()),
    upload: (body) => guard(() => endpoints.welfareCollectUpload(body)),
    uploadCapture: (body) => guard(() => endpoints.welfareCaptureUpload(body)),
    reportFailure: (body) => guard(() => endpoints.welfareReportFailure(body)),
    reportVerified: (body) => guard(() => endpoints.welfareReportVerified(body)),
  };
  const runner = createCollectRunner({ getUser, vault, collector, api, onChanged, now: Date.now });
  const verify = createVerifyService({
    getUser,
    vault,
    limiter,
    collector,
    api,
    runner,
    onChanged,
    now: () => new Date(),
  });

  /** 이보다 전에는 자동 수집을 하지 않는다(자동 실행 직후의 부팅과 겹치지 않게). */
  const notBefore = Date.now() + firstRunDelayMs(options.autostarted);
  let lastUserId: string | null = null;
  let checkTimer: NodeJS.Timeout | null = null;
  let firstRunTimer: NodeJS.Timeout | null = null;
  let disposed = false;

  const collect = (due: 'now' | 'if-due'): void => {
    if (disposed) return;
    const wait = notBefore - Date.now();
    if (wait > 0) {
      // 미뤄 둔 첫 수집은 한 번만 예약한다.
      firstRunTimer ??= setTimeout(() => {
        firstRunTimer = null;
        collect('now');
      }, wait);
      return;
    }
    const work = due === 'now' ? runner.run() : runner.runIfDue();
    work.catch((error: unknown) => logError('welfare-collect', error instanceof Error ? error.name : 'error'));
  };

  return {
    verify,
    async accountView(user, server) {
      const local = verify.stateOf(user.id);
      const stored = await vault.load(user.id);
      const drop = shouldDropCredentials(server, stored, local.verifying);
      if (drop) vault.remove(user.id);
      // 다른 PC에서 재인증해 풀렸거나, 서버가 잠갔으면 이 PC의 정시 수집도 따라간다.
      if (server.status === 'verified') runner.unblock(user.id);
      else if (server.status === 'blocked') runner.block(user.id);
      return accountView(server, { ...local, hasLocalCredentials: stored !== null && !drop });
    },
    unverified(userId) {
      runner.cancel();
      vault.remove(userId);
    },
    forgetUser: (userId) => vault.remove(userId),
    onSession(user) {
      const userId = user?.id ?? null;
      const changed = userId !== lastUserId;
      lastUserId = userId;
      if (!user) return runner.cancel();
      // 팀을 나갔거나 내보내졌으면 그 팀에서 쓰던 계정은 더 쓸 일이 없다.
      if (!user.team) return vault.remove(user.id);
      // 로그인했거나 앱을 켜서 세션이 복원됐다: 밀린 수집을 한다.
      if (changed) collect('now');
    },
    start() {
      if (checkTimer || disposed) return;
      checkTimer = setInterval(() => collect('if-due'), COLLECT_CHECK_MS);
      checkTimer.unref();
    },
    resumed: () => collect('if-due'),
    async dispose() {
      disposed = true;
      if (checkTimer) clearInterval(checkTimer);
      if (firstRunTimer) clearTimeout(firstRunTimer);
      runner.cancel();
      try {
        await collector.dispose();
      } catch (error) {
        logError('welfare-collector', error instanceof Error ? error.name : 'error');
      }
    },
  };
}
