import { ASSET_LIMITS, type AssetTeamDto, type AssetTeamMemberDto } from '@deeri/shared';
import { countText } from './asset-rows';
import { DEEMED_LABEL } from '../welfare/sign-deadline';
import { collectionName } from './format';
import { signedStateText } from './sheet';
import { remainingLabel } from './status-card';

/** 취합 화면(자산 관리자)의 문구: 취합 카드와 팀원 줄. (순수 계산) 상태는 서버가 말한 대로 따르고, 이 PC의 시계는 남은 시간 글에만 쓴다. */

/** 취합이 진행 중인 동안 다시 묻는 간격: 모두 서명하면 엑셀 버튼이 저절로 열린다. */
export const TEAM_REFRESH_MS = 30_000;

type Member = Pick<AssetTeamMemberDto, 'status' | 'confirmedAt' | 'assetCount' | 'sharedCount'>;
type Team = Pick<AssetTeamDto, 'collection' | 'members'>;

/** 팀원 한 사람의 취합 상태. 취합이 없거나 대상이 아니면(그 뒤에 들어온 팀원) null */
export function memberStateText(member: Pick<Member, 'status' | 'confirmedAt'>): string | null {
  if (member.status === null) return null;
  if (member.status === 'confirmed') return signedStateText(member.confirmedAt);
  return member.status === 'deemed' ? DEEMED_LABEL : '서명 전';
}

/** 팀원 줄의 둘째 줄 조각들: "자산 6건 (공용 2건)", "서명 완료 12월 9일" */
export function memberMeta(member: Member): readonly string[] {
  const state = memberStateText(member);
  return [countText(member.assetCount, member.sharedCount), ...(state === null ? [] : [state])];
}

export interface TeamCard {
  /** 취합이 진행 중인지 (진행 중이면 느낌표) */
  active: boolean;
  lead: string;
  note: string;
}

export const NO_COLLECTION_LEAD = '취합 알림을 보낸 적이 없습니다.';
export const NO_COLLECTION_NOTE = '엑셀은 지금 적혀 있는 그대로 받습니다.';
export const ACTIVE_NOTE = '모두 서명하거나 기한이 지나면 엑셀을 받을 수 있습니다.';
export const ENDED_NOTE = '엑셀을 받거나 새 취합 알림을 보낼 수 있습니다.';

/** 취합 카드: "12월 9일 취합 · 4명 중 3명 서명 · 41시간 남음". 취합이 없거나 끝났으면 평범한 한 문장이다. */
export function teamCard(team: Team, now: number): TeamCard {
  const { collection, members } = team;
  if (!collection) return { active: false, lead: NO_COLLECTION_LEAD, note: NO_COLLECTION_NOTE };
  if (!collection.active) {
    return { active: false, lead: `${collectionName(collection)}이 끝났습니다.`, note: ENDED_NOTE };
  }
  // 취합 뒤에 들어온 팀원은 대상이 아니다.
  const targets = members.filter((member) => member.status !== null);
  const confirmed = targets.filter((member) => member.status === 'confirmed').length;
  return {
    active: true,
    lead: `${collectionName(collection)} · ${targets.length}명 중 ${confirmed}명 서명 · ${remainingLabel(collection.deadline, now)}`,
    note: ACTIVE_NOTE,
  };
}

export const SEND_CONFIRM_MESSAGE = `팀원 모두(나 포함)에게 슬랙 DM으로 취합 알림을 보낼까요?\n모두 자산 확인서에 서명해야 합니다. 기한은 보낸 때부터 ${ASSET_LIMITS.submitWindowHours}시간이고, 지나면 ${DEEMED_LABEL}으로 처리됩니다.`;
export const SENT_NOTICE = '취합 알림을 보냈습니다.';

/** 다운로드 뒤에 보여 줄 한 줄 */
export const ledgerResultText = (result: { saved: boolean; fileName: string | null }): string =>
  result.saved ? `${result.fileName ? `${result.fileName}: ` : ''}저장했습니다.` : '저장을 취소했습니다.';
