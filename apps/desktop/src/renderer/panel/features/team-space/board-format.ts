import type { BoardPageDto } from '@deeri/shared';

/** 게시판에 보여 줄 글귀와 날짜. (순수 계산) 시각은 모두 한국 시간(KST)이다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** ISO 시각을 한국 시간 'YYYY-MM-DDTHH:MM'으로. 해석할 수 없으면 null */
function kst(iso: string): string | null {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : new Date(time + KST_OFFSET_MS).toISOString().slice(0, 16);
}

/** 목록 제목: 글 23개 · 안 읽은 글 2개 · 내 글 새 댓글 1개 (0인 부분은 뺀다) */
export function boardListTitle(page: Pick<BoardPageDto, 'total' | 'unreadPosts' | 'newCommentPosts'>): string {
  return [
    `글 ${page.total}개`,
    page.unreadPosts > 0 ? `안 읽은 글 ${page.unreadPosts}개` : null,
    page.newCommentPosts > 0 ? `내 글 새 댓글 ${page.newCommentPosts}개` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 목록의 날짜: 12.09 */
export function postDay(iso: string): string {
  const at = kst(iso);
  return at ? `${at.slice(5, 7)}.${at.slice(8, 10)}` : '-';
}

/** 글 보기의 시각: 12월 9일 14:20 */
export function postDateTime(iso: string): string {
  const at = kst(iso);
  return at ? `${Number(at.slice(5, 7))}월 ${Number(at.slice(8, 10))}일 ${at.slice(11, 16)}` : '-';
}

/** 댓글의 시각: 12.09 14:20 */
export function commentTime(iso: string): string {
  const at = kst(iso);
  return at ? `${postDay(iso)} ${at.slice(11, 16)}` : '-';
}
