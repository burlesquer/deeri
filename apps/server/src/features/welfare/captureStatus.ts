import type { CollectionSignStatus, WelfareCaptureStatus } from '@deeri/shared';
import { memberOf, type CollectionView } from '../collections/book.js';
import type { CaptureRecord } from './captureRepository.js';
import { addMonths, monthStart } from './dates.js';
import type { CollectionRecord, SignatureRecord } from '../collections/repository.js';
import { iso } from './presenter.js';

const CAPTURE_STATUS: Record<CollectionSignStatus, WelfareCaptureStatus> = {
  pending: 'unsigned',
  signed: 'signed',
  deemed: 'deemed',
};

export interface CaptureSigning {
  signedAt: string | null;
  status: WelfareCaptureStatus;
  signDeadline: string;
}

/**
 * 서명이 그림에 새겨진 예전 캡처인데 새 서명을 기다리는지. 원본이 없으므로 PC가 우리카드에서 다시 받아 올 때까지 서명할 수 없다.
 * view는 그 달의 지금 취합이다.
 */
export const needsOriginal = (capture: CaptureRecord, view: CollectionView | null): boolean =>
  capture.signedAt !== null && memberOf(view, capture.userId)?.status === 'pending';

/** 지금 보여 주고 서명할 수 있는 캡처. 원본을 다시 받아야 하는 캡처는 아직 없는 것으로 친다. */
export const usableCapture = (capture: CaptureRecord | null, view: CollectionView | null): CaptureRecord | null =>
  capture && !needsOriginal(capture, view) ? capture : null;

/**
 * 그 서명을 한 바로 그 캡처. 서명한 뒤에 새로 받은 캡처(카드를 바꿨거나 원본을 다시 받았다)나, 나간 팀에서 획이 지워진 서명이면 null.
 * 예전 서명은 획 없이 그림에 새겨져 있다.
 */
export const signedCapture = (capture: CaptureRecord | null, teamId: string, { signedAt, strokes }: SignatureRecord): CaptureRecord | null => {
  if (!capture || capture.teamId !== teamId || capture.createdAt > signedAt) return null;
  return strokes !== null || capture.signedAt !== null ? capture : null;
};

/** 자동 서명된 사람의 캡처: 기한 전에 받아 둔 것. 그 뒤에 새로 받은 캡처면 그때의 것이 아니므로 null */
export const deemedCapture = (capture: CaptureRecord | null, { teamId, deadline }: Pick<CollectionRecord, 'teamId' | 'deadline'>): CaptureRecord | null =>
  capture && capture.teamId === teamId && capture.createdAt < deadline ? capture : null;

/**
 * 캡처의 서명 상태. view는 그 달의 지금 취합이다.
 * 요청받지 않은 캡처는 지금 서명할 수 없으므로 deemed다(0.1.21까지의 앱이 서명 면을 띄우지 않게 한다. 새 앱은 collection으로 가린다).
 */
export function captureSigning(capture: CaptureRecord, view: CollectionView | null): CaptureSigning {
  const member = memberOf(view, capture.userId);
  const signDeadline = iso(view && member ? view.record.deadline : capture.createdAt);
  // 그림에 새긴 예전 서명은, 그 뒤로 새로 서명을 요청받지 않은 동안에만 친다.
  if (capture.signedAt !== null && (member === null || member.signedAt !== null)) return { signedAt: iso(capture.signedAt), status: 'signed', signDeadline };
  return {
    signedAt: member === null || member.signedAt === null ? null : iso(member.signedAt),
    status: member ? CAPTURE_STATUS[member.status] : 'deemed',
    signDeadline,
  };
}

/** 그 달이 끝나는 시각(다음 달 1일 00:00 KST). 이때부터 취합을 요청하고 장부를 내려받을 수 있다. */
export function monthEndOf(month: string): number {
  return monthStart(addMonths(month, 1));
}
