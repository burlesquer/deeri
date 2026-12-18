import type { WeeklyReportMemberDto, WeeklyReportTeamDto } from '@deeri/shared';
import type { WeeklyReportLedgerSaveResult } from '../../../../common/weekly-report-payloads';
import {
  collectionCard,
  lapsedStateText,
  LEFT_TEXT,
  signCountText,
  signStateText,
  unsignedLine,
  type CollectCard,
} from '../collections/collection-text';
import type { RequestPerson } from '../collections/request-people';
import { WHY } from '../../why';
import { deadlineLabel, kstParts, weekRangeText } from './week';

/** 취합 화면(보고 관리자)의 문구. (순수 계산) 상태는 서버가 말한 대로 따른다. */

/** 취합이 진행 중인 동안 다시 묻는 간격: 누가 서명했는지 따라간다. */
export const TEAM_REFRESH_MS = 30_000;

type Team = Pick<WeeklyReportTeamDto, 'week' | 'members' | 'activeWeek'>;

/** 이 주에 새 취합을 시작하지 못하게 막는 다른 주(한 번에 한 주만 취합한다). 이 주의 취합이 열려 있으면 거기에 더할 수 있으므로 null */
export const blockingWeek = ({ week, activeWeek }: Pick<Team, 'week' | 'activeWeek'>): string | null =>
  activeWeek === null || activeWeek === week.weekStart || week.collection?.open ? null : activeWeek;

/** 요청 창에서 고를 사람들: 지금 팀에 있는 사람 */
export const requestPeople = (members: readonly WeeklyReportMemberDto[]): readonly RequestPerson[] =>
  members
    .filter(({ left }) => !left)
    .map(({ userId, nickname, name, status, signedAt }) => ({ userId, nickname, name, status, signedAt }));

function idleCard({ week, members }: Team, now: number): CollectCard {
  const written = `${members.length}명 중 ${members.filter((member) => member.entryCount > 0).length}명 작성`;
  if (!week.isCurrent) {
    return { mark: null, lead: written, notes: ['취합을 요청하지 않은 주입니다.', '요청하면 기한까지 이 주의 업무를 고치고 서명할 수 있습니다.'] };
  }
  const label = deadlineLabel(week.defaultDeadline);
  const deadline =
    new Date(week.defaultDeadline).getTime() > now
      ? `서명 기한 ${label}`
      : `이번 주 서명 기한(${label})이 지나, 요청할 때 새로 정합니다.`;
  return { mark: null, lead: `취합 요청 전 · ${written}`, notes: [deadline] };
}

export function collectCard(team: Team, now: number): CollectCard {
  const { collection } = team.week;
  const blocking = blockingWeek(team);
  if (blocking !== null) {
    const notes = collection === null ? [] : [`최근 취합: ${signCountText(collection)}`];
    return { mark: null, lead: `${weekRangeText(blocking)} 취합이 진행 중입니다`, notes };
  }
  if (collection === null) return idleCard(team, now);
  const unsigned = team.members.filter(({ status }) => status === 'pending' || status === 'deemed').map(({ nickname }) => nickname);
  return collectionCard(collection, {
    who: unsignedLine(unsigned, collection),
    signedNote: collection.open ? '기한 전에 업무를 고친 사람은 서명이 풀리고, 다시 서명해야 합니다.' : null,
    now,
  });
}

export interface CompileCard {
  /** 정리가 얼마나 됐는지. 적은 업무가 없으면 비어 있다 */
  notes: readonly string[];
  /** 정리할 수 있는지: 적은 업무가 있고 취합이 끝났다. 기한 전에는 업무가 바뀔 수 있다. */
  openable: boolean;
  /** 꺼진 「정리하기」「최종 엑셀」을 눌렀을 때 캐릭터가 하는 말 */
  openWhy: string;
  finalWhy: string;
}

const isAllDone = ({ projects, kinds }: WeeklyReportTeamDto['compile']): boolean =>
  projects.done === projects.total && kinds.done === kinds.total;

export function compileCard(team: Pick<WeeklyReportTeamDto, 'compile' | 'detailReady' | 'finalReady' | 'members'>): CompileCard {
  const { projects, kinds, undecided } = team.compile;
  // 프로젝트를 모두 뺀 주에도 되돌릴 수 있어야 한다: 남은 프로젝트 수가 아니라 업무가 있는지로 정한다.
  const written = team.members.some((member) => member.entryCount > 0);
  if (!written) return { notes: [], openable: false, openWhy: WHY.compileEmpty, finalWhy: WHY.compileEmpty };
  const progress = isAllDone(team.compile)
    ? `프로젝트별 ${projects.total}개, 통합 ${kinds.total}개 모두 정리함`
    : `프로젝트별 ${projects.total}개 중 ${projects.done}개, 통합 ${kinds.total}개 중 ${kinds.done}개 정리함`;
  const notes = team.detailReady && !team.finalReady && undecided > 0 ? [progress, `업무 구분을 정하지 않은 프로젝트가 ${undecided}개 있습니다.`] : [progress];
  return {
    notes,
    openable: team.detailReady,
    openWhy: WHY.compileNotReady,
    finalWhy: team.detailReady ? WHY.finalNotReady : WHY.finalNotCollected,
  };
}

type Member = Pick<WeeklyReportMemberDto, 'status' | 'signedAt' | 'askedAgain' | 'entryCount' | 'left'>;

/** "서명 완료 12월 17일 15:40" / "서명 전" / "자동 서명". 서명할 일이 없으면 null */
export function memberStateText({ status, signedAt, askedAgain }: Pick<Member, 'status' | 'signedAt' | 'askedAgain'>): string | null {
  if (status === null) return null;
  const time = status === 'signed' && signedAt !== null ? kstParts(signedAt)?.time : undefined;
  return [signStateText({ status, signedAt, askedAgain }), time].filter(Boolean).join(' ');
}

/** "업무 3건 · 서명 전 · 팀을 나감". lapsed: 새로 취합할 차례라 지난 서명을 짧게 적는다. */
export function memberMeta(member: Member, lapsed = false): string {
  const state = lapsed ? lapsedStateText(member) : memberStateText(member);
  return [`업무 ${member.entryCount}건`, state, member.left ? LEFT_TEXT : null].filter((part) => part !== null).join(' · ');
}

/** 현황의 좁은 칸: 업무가 바로 옆에 늘어서 있으므로, 서명 상태가 있으면 건수를 뺀다. */
export function memberStatusMeta(member: Member): string {
  const state = memberStateText(member);
  return state === null ? memberMeta(member) : [state, member.left ? LEFT_TEXT : null].filter((part) => part !== null).join(' · ');
}

/** 엑셀을 저장한 뒤 카드에 보여 줄 한 줄 */
export const ledgerResultText = (result: WeeklyReportLedgerSaveResult): string =>
  result.saved ? `${result.fileName ? `${result.fileName}: ` : ''}저장했습니다.` : '저장을 취소했습니다.';
