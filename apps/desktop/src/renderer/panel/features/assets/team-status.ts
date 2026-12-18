import type { AssetCollectionMemberSummaryDto, AssetConfirmStatus, AssetTeamDto, AssetTeamMemberDto, CollectionSignStatus } from '@deeri/shared';
import { collectionCard, lapsedStateText, namesText, signMark, signStateText, unsignedLine, type CollectCard, type SignMark } from '../collections/collection-text';
import { LIST_CHANGED_TEXT, type RequestPerson } from '../collections/request-people';
import { countText } from './asset-rows';

/** 취합 화면(자산 관리자)의 문구: 취합 카드와 팀원 줄. (순수 계산) 상태는 서버가 말한 대로 따르고, 이 PC의 시계는 남은 시간 글에만 쓴다. */

/** 취합이 진행 중인 동안 다시 묻는 간격: 누가 서명했는지 따라간다. */
export const TEAM_REFRESH_MS = 30_000;

type Member = Pick<AssetTeamMemberDto, 'status' | 'confirmedAt' | 'askedAgain' | 'listChanged' | 'assetCount' | 'sharedCount'>;

/** 자산은 서명 완료를 confirmed라고 부른다(이전 앱과 같은 이름을 쓴다). */
export const toSignStatus = (status: AssetConfirmStatus | null): CollectionSignStatus | null =>
  status === 'confirmed' ? 'signed' : status;

/** 팀원 한 사람의 취합 상태. 취합이 없거나 대상이 아니면(그 뒤에 들어온 팀원) null */
export function memberStateText(member: Pick<Member, 'status' | 'confirmedAt' | 'askedAgain' | 'listChanged'>): string | null {
  const status = toSignStatus(member.status);
  if (status === null) return null;
  return member.listChanged ? LIST_CHANGED_TEXT : signStateText({ status, signedAt: member.confirmedAt, askedAgain: member.askedAgain });
}

/** 줄 끝의 표시. 서명했어도 그 뒤에 목록이 바뀌었으면 느낌표로 알린다. lapsed: 새로 취합할 차례라 지난 서명은 표시하지 않는다. */
export function memberMark(
  { status, listChanged }: Pick<Member, 'status' | 'listChanged'>,
  lapsed = false,
): { mark: SignMark | null; alertLabel?: string } {
  if (listChanged) return { mark: 'alert', alertLabel: LIST_CHANGED_TEXT };
  return { mark: lapsed ? null : signMark(toSignStatus(status)) };
}

/** 요청 창에서 고를 사람들 */
export const requestPeople = (members: readonly AssetTeamMemberDto[]): readonly RequestPerson[] =>
  members.map(({ userId, nickname, name, status, confirmedAt }) => ({
    userId,
    nickname,
    name,
    status: toSignStatus(status),
    signedAt: confirmedAt,
  }));

/** 팀원 줄의 둘째 줄: "자산 6건 (공용 2건) · 서명 완료 12월 9일" */
export function memberMeta(member: Member, lapsed = false): string {
  const past = lapsed && !member.listChanged;
  const state = past ? lapsedStateText({ status: toSignStatus(member.status), signedAt: member.confirmedAt }) : memberStateText(member);
  return [countText(member.assetCount, member.sharedCount), state].filter((part) => part !== null).join(' · ');
}

/** 지난 취합에서 서명할 때의 건수. 서명하지 않았으면 null */
export const pastCountText = ({
  assetCount,
  sharedCount,
}: Pick<AssetCollectionMemberSummaryDto, 'assetCount' | 'sharedCount'>): string | null =>
  assetCount === null ? null : countText(assetCount, sharedCount ?? 0);

/** 가장 최근 취합의 카드 */
export function teamCard({ collection, members }: Pick<AssetTeamDto, 'collection' | 'members'>, now: number): CollectCard {
  if (!collection) return { mark: null, lead: '취합 요청 전', notes: [] };
  const unsigned = members.filter(({ status }) => status === 'pending' || status === 'deemed').map(({ nickname }) => nickname);
  const card = collectionCard(collection, { who: unsignedLine(unsigned, collection), signedNote: null, now });
  const changed = members.filter(({ listChanged }) => listChanged).map(({ nickname }) => nickname);
  return changed.length === 0 ? card : { ...card, notes: [...card.notes, `서명 후 내용이 바뀐 사람: ${namesText(changed)}`] };
}

/** 다운로드 뒤에 보여 줄 한 줄 */
export const ledgerResultText = (result: { saved: boolean; fileName: string | null }): string =>
  result.saved ? `${result.fileName ? `${result.fileName}: ` : ''}저장했습니다.` : '저장을 취소했습니다.';
