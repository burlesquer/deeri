import type { AssetCollectionDto, AssetOverviewDto } from '@deeri/shared';
import { dashedKstDateTime, DEEMED_LABEL, remainingAmount, remainingText } from '../welfare/sign-deadline';
import { signedStateText } from './sheet';

/**
 * 내 자산 맨 위 취합 카드의 문구. (순수 계산) 복후비의 캡처 카드(sign-deadline.ts의 captureCard)와 같은 말을 쓴다.
 * 카드는 가장 최근 취합의 것이고, 취합이 끝난 뒤에도 남는다. 취합이 없거나 내가 대상이 아니면 카드가 없다.
 * 진행 중인지와 내 상태는 서버가 말한 대로 따른다. 이 PC의 시계는 남은 시간 글에만 쓴다:
 * 시계가 앞서 가는 PC에서도 서버가 받아 주는 동안에는 서명할 수 있어야 한다.
 */
export const SIGN_BUTTON_LABEL = '열어서 서명하기';
export const VIEW_BUTTON_LABEL = '크게 보기';
export const CONFIRMED_ACTIVE_NOTE = '취합이 끝나기 전에 자산을 고치면 서명이 풀리고, 다시 서명하면 됩니다.';
export const CONFIRMED_ENDED_NOTE = '취합이 끝났습니다.';
/** 취합이 진행 중인 동안 요약을 서버에 다시 묻는 간격: 시계가 앞서 가는 PC에서도 카드와 느낌표가 서버를 따라간다. */
export const OVERVIEW_REFRESH_MS = 60_000;

export const ENDING_SOON_TEXT = '기한이 곧 끝납니다';

type Overview = Pick<AssetOverviewDto, 'collection' | 'myStatus' | 'confirmedAt' | 'managerNickname'>;

/** "41시간 남음". 이 PC의 시계로 기한이 지났으면 숫자 없이 곧 끝난다고만 적는다(서버는 아직 진행 중이라 했다). */
export const remainingLabel = (deadlineIso: string, now: number): string =>
  remainingText(deadlineIso, now) ?? ENDING_SOON_TEXT;

/** 화면이 서버보다 먼저 기한을 넘겼는지: 이때는 요약을 새로 받아 서버에 다시 묻는다. 화면은 그 답이 올 때까지 그대로다. */
export const deadlinePassedLocally = (collection: AssetCollectionDto | null, now: number): boolean =>
  collection !== null && collection.active && remainingAmount(collection.deadline, now) === null;

export interface StatusCard {
  /** pending: 느낌표와 서명 버튼 / confirmed: OK 표시와 크게 보기 / deemed: 서명 기한 지남(버튼 없음) */
  status: 'pending' | 'confirmed' | 'deemed';
  lead: string;
  /** 작은 글씨 줄들 */
  notes: readonly string[];
  /** 뷰어를 여는 버튼의 글. 열 것이 없으면 null */
  button: string | null;
}

const requestNote = (managerNickname: string): string =>
  `자산 관리자(${managerNickname})가 취합을 요청했습니다. 아래 목록을 지금 상태로 맞춘 뒤 서명해 주세요.`;

/** 취합 카드. 취합이 없거나 내가 대상이 아니면(그 뒤에 들어온 팀원) 카드가 없다. */
export function statusCard(overview: Overview, now: number): StatusCard | null {
  const { collection, myStatus } = overview;
  if (!collection || myStatus === null) return null;
  const deadline = dashedKstDateTime(collection.deadline);
  if (myStatus === 'confirmed') {
    return {
      status: 'confirmed',
      lead: signedStateText(overview.confirmedAt),
      notes: [collection.active ? CONFIRMED_ACTIVE_NOTE : CONFIRMED_ENDED_NOTE],
      button: VIEW_BUTTON_LABEL,
    };
  }
  // 서버가 취합이 끝났다고 했으면 더는 서명을 받지 않는다: 내 상태가 아직 pending으로 왔더라도 기한이 지난 것이다.
  if (myStatus === 'deemed' || !collection.active) {
    return { status: 'deemed', lead: DEEMED_LABEL, notes: [`기한(${deadline})까지 서명하지 않았습니다.`], button: null };
  }
  return {
    status: 'pending',
    lead: `서명 필요 · ${remainingLabel(collection.deadline, now)}`,
    notes: [
      requestNote(overview.managerNickname),
      `기한 ${deadline} · 기한이 지나면 ${DEEMED_LABEL}으로 처리됩니다.`,
    ],
    button: SIGN_BUTTON_LABEL,
  };
}
