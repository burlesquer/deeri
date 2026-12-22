import { z } from 'zod';

/**
 * 아사나 회의의 "봤다" 기록 계약. 펫 메뉴의 아사나 느낌표(새로 참석하게 된 회의)에 쓴다.
 *
 * 서버는 아사나를 모른다: 토큰도 회의 제목·시간·참석자도 받지 않는다. 앱이 아사나에서 읽은
 * "내가 참석자인 남의 회의(아직 끝나지 않은 것)"의 작업 gid만 올리고, 서버는 계정마다 그 가운데 무엇을 봤는지만 적어 둔다.
 * 그래서 PC를 바꾸거나 아사나 인증을 풀었다 다시 해도 본 것은 본 것으로 남는다.
 *
 * 엔드포인트 (Bearer. 팀이 없어도 된다)
 * POST /asana/meetings/sync  { gids }  -> AsanaMeetingNewsDto
 *   - 처음 부르면 올린 회의를 모두 본 것으로 적고 unseen은 빈 배열이다(업데이트하자마자 느낌표가 쏟아지지 않게).
 *   - 그 뒤로는 올린 것 가운데 아직 보지 않은 gid를 올린 순서대로 돌려준다.
 *   - 올리지 않은 gid의 기록은 지운다(끝났거나 참석자에서 빠진 회의). 다시 참석자가 되면 새 회의로 친다.
 * POST /asana/meetings/seen  { gid }   -> { ok: true }   (그 회의 하나를 본 것으로 적는다. 여러 번 불러도 같다)
 *
 * 참석자에게 바로 알리기 (서버는 여전히 아사나를 부르지 않는다)
 * PUT    /asana/account  { gid } -> { ok: true }   내 아사나 계정 번호(사용자 gid)를 적어 둔다. 토큰은 올리지 않는다. 여러 번 불러도 같다.
 * DELETE /asana/account          -> { ok: true }   인증을 풀었다: 적어 둔 번호를 지운다.
 * POST   /asana/meetings/notify  { gids } -> { ok: true }
 *   - Deeri에서 회의를 잡거나 고친 앱이 참석자의 아사나 계정 번호를 올린다. 서버는 그 번호를 적어 둔 Deeri 사용자의
 *     열린 앱에 신호(signals.ts의 'asana')만 보낸다. 받은 앱이 아사나에서 직접 읽어 느낌표를 정한다.
 *   - 회의의 내용도, 누가 참석자인지도 서버에 남지 않는다. 부른 사람 자신에게는 보내지 않는다.
 */

export const ASANA_MEETING_LIMITS = {
  gidMax: 64,
  /** 한 번에 올리는 회의 수. 넘는 것은 앱이 가까운 날짜부터 이만큼만 올린다. */
  listMax: 300,
} as const;

/** 아사나 작업 gid. 숫자 문자열이지만 모양을 좁게 믿지는 않는다. */
export const asanaMeetingGidSchema = z.string().regex(/^[A-Za-z0-9_-]+$/).max(ASANA_MEETING_LIMITS.gidMax);

export const asanaMeetingSyncSchema = z.object({
  gids: z.array(asanaMeetingGidSchema).max(ASANA_MEETING_LIMITS.listMax),
});
export type AsanaMeetingSyncRequest = z.infer<typeof asanaMeetingSyncSchema>;

export const asanaMeetingSeenSchema = z.object({ gid: asanaMeetingGidSchema });
export type AsanaMeetingSeenRequest = z.infer<typeof asanaMeetingSeenSchema>;

export const asanaAccountSchema = z.object({ gid: asanaMeetingGidSchema });
export type AsanaAccountRequest = z.infer<typeof asanaAccountSchema>;

/** 한 회의의 참석자 수 한도(앱의 ASANA_LIMITS.attendeesMax)와 같다. */
export const ASANA_NOTIFY_MAX = 30;
export const asanaMeetingNotifySchema = z.object({ gids: z.array(asanaMeetingGidSchema).max(ASANA_NOTIFY_MAX) });
export type AsanaMeetingNotifyRequest = z.infer<typeof asanaMeetingNotifySchema>;

export const asanaMeetingNewsDtoSchema = z.object({
  /** 아직 보지 않은 회의의 gid */
  unseen: z.array(asanaMeetingGidSchema).max(ASANA_MEETING_LIMITS.listMax),
});
export type AsanaMeetingNewsDto = z.infer<typeof asanaMeetingNewsDtoSchema>;
