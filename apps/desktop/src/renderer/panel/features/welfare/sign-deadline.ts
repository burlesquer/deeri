import type { WelfareCaptureDto } from '@deeri/shared';
import { kstDate, kstDateTime } from './dates';

/**
 * 캡처 서명 기한의 문구. (순수 계산)
 * 서명할 수 있는지는 서버가 말한 대로 따르고, 이 PC의 시계는 남은 시간 글에만 쓴다:
 * 시계가 앞서 가는 PC에서도 서버가 받아 주는 동안에는 서명할 수 있어야 한다.
 */
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** 남은 시간이 보이는 화면이 시계를 다시 읽는 간격 */
export const DEADLINE_TICK_MS = 30_000;

/** 서명하지 않은 채 기한이 지나면 자동으로 서명한 것으로 친다. */
export const DEEMED_LABEL = '자동 서명';
/** 크게 볼 때 서명 대신 얹는 글 */
export const DEEMED_MARK_TEXT = '자동 서명 됨';
/** 서명을 기다리는 카드의 기한 줄: "기한 2026-12-11 21:30 · 지나면 자동 서명됩니다." */
export const deadlineNote = (deadlineIso: string): string => `기한 ${dashedKstDateTime(deadlineIso)} · 지나면 ${DEEMED_LABEL}됩니다.`;
/** 자동 서명된 카드의 기한 줄 */
export const deemedNote = (deadlineIso: string): string => `기한(${dashedKstDateTime(deadlineIso)})까지 서명하지 않아 ${DEEMED_LABEL}됐습니다.`;
export const ENDING_SOON_TEXT = '기한이 곧 끝납니다';

/** 기한까지 남은 시간: 한 시간 이상이면 "41시간", 그보다 적으면 "12분". 지났거나 읽을 수 없으면 null */
export function remainingAmount(deadlineIso: string, now: number): string | null {
  const left = new Date(deadlineIso).getTime() - now;
  if (Number.isNaN(left) || left <= 0) return null;
  return left >= HOUR_MS ? `${Math.floor(left / HOUR_MS)}시간` : `${Math.ceil(left / MINUTE_MS)}분`;
}

/** "41시간 남음". 지났으면 null */
export function remainingText(deadlineIso: string, now: number): string | null {
  const amount = remainingAmount(deadlineIso, now);
  return amount === null ? null : `${amount} 남음`;
}

/** "25시간 남음". 이 PC의 시계로 기한이 지났으면 숫자 없이 곧 끝난다고만 적는다(서버는 아직 진행 중이라 했다). */
export const remainingLabel = (deadlineIso: string, now: number): string => remainingText(deadlineIso, now) ?? ENDING_SOON_TEXT;

/** 서명할 사람의 카드 첫 줄: "서명 필요 · 55시간 남음". 관리자가 다시 요청했으면 그렇게 적는다. */
export const signLead = (deadlineIso: string, now: number, askedAgain: boolean): string =>
  `${askedAgain ? '다시 서명해 주세요' : '서명 필요'} · ${remainingLabel(deadlineIso, now)}`;
export const ASKED_AGAIN_NOTE = '앞 서명은 지워졌습니다. 내용을 확인하고 다시 서명해 주세요.';

/** ISO 시각을 한국 시간 '2026-12-11 21:30'으로. 해석할 수 없으면 '-' */
export const dashedKstDateTime = (iso: string): string => kstDateTime(iso).replaceAll('.', '-');

/** sign: 열어서 서명 / view: 보기만 / account: 캡처가 만들어지지 않으니 계정을 확인 */
export type CaptureAction = 'sign' | 'view' | 'account';

export const CAPTURE_ACTION_LABELS: Readonly<Record<CaptureAction, string>> = {
  sign: '열어서 서명하기',
  view: '크게 보기',
  account: '계정 확인',
};

export interface CaptureCard {
  /** alert: 내가 할 일이 있다 / ok: 서명했다 / null: 표시 없음 */
  mark: 'alert' | 'ok' | null;
  lead: string;
  /** 작은 글씨 줄들 */
  notes: readonly string[];
  action: CaptureAction | null;
}

const deemedCard = (deadline: string, action: CaptureAction | null): CaptureCard => ({
  mark: null,
  lead: DEEMED_LABEL,
  notes: [deemedNote(deadline)],
  action,
});

/** 사용내역 > 캡처의 상태 카드. 캡처도 취합도 없는 달이면 null */
export function captureCard({ capture, collection, managerNickname }: WelfareCaptureDto, now: number): CaptureCard | null {
  const manager = `복후비 관리자(${managerNickname})가`;
  const requested = `${manager} 취합을 요청했습니다.`;
  if (!capture) {
    if (!collection) return null;
    if (collection.signStatus === 'signed') return { mark: 'ok', lead: '서명 완료', notes: ['저장된 캡처가 없습니다.'], action: null };
    if (collection.signStatus !== 'pending') return deemedCard(collection.deadline, null);
    return {
      mark: 'alert',
      lead: `캡처가 아직 없습니다 · ${remainingLabel(collection.deadline, now)}`,
      notes: [requested, 'Deeri를 켜 두면 캡처가 만들어지고, 그때 서명할 수 있습니다.'],
      action: 'account',
    };
  }
  const { status } = capture;
  const created = `캡처한 날 ${kstDate(capture.createdAt)}`;
  if (status === 'signed') {
    return {
      mark: 'ok',
      lead: `서명 완료 ${kstDate(capture.signedAt)}`,
      notes: [created, '서명한 캡처는 보기만 할 수 있습니다.'],
      action: 'view',
    };
  }
  if (!collection) {
    return { mark: null, lead: '취합 요청 전', notes: [created, `${manager} 취합을 요청하면 서명할 수 있습니다.`], action: 'view' };
  }
  if (status === 'deemed') return deemedCard(capture.signDeadline, 'view');
  return {
    mark: 'alert',
    lead: signLead(capture.signDeadline, now, collection.askedAgain),
    notes: [collection.askedAgain ? ASKED_AGAIN_NOTE : requested, deadlineNote(capture.signDeadline)],
    action: 'sign',
  };
}
