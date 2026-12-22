import type { Result } from '../../common/result';

export interface AsanaAccountSyncOptions {
  /** 이 PC에 저장된 아사나 계정 번호. 인증하지 않았으면 null. 아사나에 묻지 않는다. */
  userGid: (userId: string) => Promise<string | null>;
  /** Deeri 서버에 내 아사나 계정 번호를 적어 둔다. 토큰은 올리지 않는다. */
  save: (gid: string) => Promise<Result<{ ok: true }>>;
  /** Deeri 서버에서 내 아사나 계정 번호를 지운다. */
  remove: () => Promise<Result<{ ok: true }>>;
  /** 참석자의 아사나 계정 번호를 서버에 알린다. */
  notify: (gids: readonly string[]) => Promise<Result<{ ok: true }>>;
  /** 지금 로그인한 사람이 이 사람인가. 서버 요청은 지금 로그인한 계정으로 나가므로, 보내기 직전에 확인한다. */
  isCurrent: (userId: string) => boolean;
}

export interface AsanaAccountSync {
  /** 로그인했거나 인증을 마쳤다: 계정 번호를 올린다. 같은 번호를 이미 올렸으면 다시 올리지 않는다. */
  upload(userId: string): Promise<void>;
  /** 인증을 풀었다: 서버에서도 지운다. */
  unlinked(userId: string): Promise<void>;
  /** 회의를 잡거나 고쳤다: 참석자(나는 빼고)에게 알리게 한다. */
  booked(userId: string, attendeeGids: readonly string[]): Promise<void>;
}

/**
 * 회의를 잡으면 참석자의 앱에 바로 느낌표가 뜨게 하는 데 쓰는, 아사나 계정 번호 올리기.
 * 모두 "되면 좋은" 일이다: 실패해도 예약은 그대로이고, 참석자는 메뉴를 펼칠 때 알게 된다. 그래서 결과를 돌려주지 않는다.
 */
export function createAsanaAccountSync({ userGid, save, remove, notify, isCurrent }: AsanaAccountSyncOptions): AsanaAccountSync {
  /** 이번 실행에서 서버에 올린 번호. 앱을 켤 때마다 한 번은 다시 올린다(서버가 잃었어도 되살아난다). */
  const uploaded = new Map<string, string>();

  return {
    async upload(userId) {
      const gid = await userGid(userId).catch(() => null);
      // 읽는 사이 계정이 바뀌었으면 남의 번호를 그 계정에 적게 된다: 보내지 않는다.
      if (!gid || uploaded.get(userId) === gid || !isCurrent(userId)) return;
      const result = await save(gid).catch(() => null);
      if (result?.ok) uploaded.set(userId, gid);
    },

    async unlinked(userId) {
      uploaded.delete(userId);
      if (isCurrent(userId)) await remove().catch(() => null);
    },

    async booked(userId, attendeeGids) {
      const mine = await userGid(userId).catch(() => null);
      const others = [...new Set(attendeeGids)].filter((gid) => gid !== mine);
      if (others.length > 0 && isCurrent(userId)) await notify(others).catch(() => null);
    },
  };
}
