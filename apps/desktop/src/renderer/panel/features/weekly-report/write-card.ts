import type { WeeklyReportMineDto, WeeklyReportSignStatus } from '@deeri/shared';
import { WHY } from '../../why';
import { signedText } from '../collections/collection-text';
import { ASKED_AGAIN_NOTE, dashedKstDateTime, deadlineNote, DEEMED_LABEL, remainingAmount, signLead } from '../welfare/sign-deadline';

/** 작성 화면 맨 위 카드의 버튼 글 */
export const SIGN_BUTTON_LABEL = '제출하기';
export const VIEW_BUTTON_LABEL = '크게 보기';

/** 작성 화면 맨 위 카드의 문구. (순수 계산) 상태는 서버가 말한 대로 따른다. */
export interface WriteCard {
  /** pending: 느낌표 / signed: OK 표시 / deemed·null(서명할 일이 없다): 표시 없음 */
  status: WeeklyReportSignStatus | null;
  lead: string;
  notes: readonly string[];
  /** 보고서를 여는 버튼의 글. 버튼은 늘 보인다: 서명한 뒤에는 「크게 보기」, 그 전에는 「제출하기」 */
  button: string;
  /** 버튼이 꺼져 있는 까닭(말풍선). 누를 수 있으면 null */
  buttonWhy: string | null;
}

type Mine = Pick<WeeklyReportMineDto, 'week' | 'managerNickname' | 'status' | 'signedAt' | 'editable' | 'askedAgain'> & { entryCount: number };

const PAST_NOTE = '지난 업무는 보기만 할 수 있습니다.';
/** 기한이 지나 잠긴 주. 관리자가 새로 취합을 요청하면 다시 열린다. */
const lockedNote = (managerNickname: string): string =>
  `마감되어 업무를 고칠 수 없습니다. 고치려면 보고 관리자(${managerNickname})가 취합을 새로 요청해야 합니다.`;

function unaskedCard({ week, managerNickname, editable }: Mine): WriteCard {
  const card = { status: null, button: SIGN_BUTTON_LABEL } as const;
  if (week.collection) {
    const viewOnly = week.isCurrent ? lockedNote(managerNickname) : PAST_NOTE;
    const note = editable ? '이번 취합의 대상이 아닙니다. 업무는 기한까지 자유롭게 쓰고 고칠 수 있습니다.' : viewOnly;
    return { ...card, buttonWhy: WHY.weeklyNotTarget, lead: '이번 취합에서는 서명하지 않습니다', notes: [note] };
  }
  if (!week.isCurrent) {
    return { ...card, buttonWhy: WHY.weeklyNeverAsked, lead: '서명 없음', notes: ['취합을 요청하지 않은 주입니다.', PAST_NOTE] };
  }
  return {
    ...card,
    buttonWhy: WHY.weeklyNotAsked,
    lead: '취합 요청 전',
    notes: ['자유롭게 쓰고 고칠 수 있습니다.', `보고 관리자(${managerNickname})가 취합을 요청하면 서명할 수 있습니다.`],
  };
}

/** 「업무 추가」「지난주 불러오기」가 꺼져 있는 까닭(말풍선). 고칠 수 있는 주면 null */
export function editWhy({ week, status, editable }: Pick<Mine, 'week' | 'status' | 'editable'>): string | null {
  if (editable) return null;
  const unasked = status === null || week.collection === null;
  return unasked && !week.isCurrent ? WHY.weeklyPast : WHY.weeklyLocked;
}

/** 이 PC의 시계로 기한이 지났는데 화면은 아직 고칠 수 있다고 안다: 서버에 다시 묻는다. */
export const isPastLocally = ({ week, editable }: Pick<Mine, 'week' | 'editable'>, now: number): boolean =>
  editable && week.collection !== null && remainingAmount(week.collection.deadline, now) === null;

/** 보고 있는 주 말고 내 서명을 기다리는 주. 화면을 열 때 그 주부터 보인다. */
export const awaitedElsewhere = ({ week, awaitedWeek }: Pick<WeeklyReportMineDto, 'week' | 'awaitedWeek'>): string | null =>
  awaitedWeek !== null && awaitedWeek !== week.weekStart ? awaitedWeek : null;

export function writeCard(mine: Mine, now: number): WriteCard {
  const { week, status, entryCount } = mine;
  if (status === null || week.collection === null) return unaskedCard(mine);
  const deadline = dashedKstDateTime(week.collection.deadline);
  const locked = lockedNote(mine.managerNickname);
  if (status === 'signed') {
    const signedNotes = mine.editable ? ['업무를 고치면 서명이 풀리고, 다시 서명하면 됩니다.', `기한 ${deadline}`] : [locked];
    return { status, lead: signedText(mine.signedAt), notes: signedNotes, button: VIEW_BUTTON_LABEL, buttonWhy: null };
  }
  if (status === 'deemed') {
    const kept = entryCount > 0 ? '직접 서명하지 않았지만 적어 둔 업무가 그대로 엑셀에 들어갑니다.' : '적어 둔 업무가 없습니다.';
    return { status, lead: DEEMED_LABEL, notes: [kept, locked], button: SIGN_BUTTON_LABEL, buttonWhy: WHY.weeklyDeemed };
  }
  return {
    status,
    lead: signLead(week.collection.deadline, now, mine.askedAgain),
    notes: [
      mine.askedAgain ? ASKED_AGAIN_NOTE : `보고 관리자(${mine.managerNickname})가 취합을 요청했습니다.`,
      deadlineNote(week.collection.deadline),
    ],
    button: SIGN_BUTTON_LABEL,
    // 적은 업무가 없으면 서명할 것이 없다.
    buttonWhy: entryCount === 0 ? WHY.weeklyNoEntry : null,
  };
}
