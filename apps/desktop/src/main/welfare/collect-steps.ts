import type { WelfareAccountDto, WelfareCollectPlanDto } from '@deeri/shared';
import type { StoredCredentials } from './credential-vault';

/** 수집기가 "지금 무엇을 할지" 정하는 규칙. (순수 계산) 타이머와 네트워크는 collect-runner가 맡는다. */

/** 앱이 켜져 있는 동안 이 간격으로 수집한다. */
export const COLLECT_INTERVAL_MS = 60 * 60 * 1000;
/** 수집할 때가 됐는지 확인하는 간격. 절전에서 깨어난 뒤에도 이 확인으로 밀린 수집을 따라잡는다. */
export const COLLECT_CHECK_MS = 5 * 60 * 1000;
/** 컴퓨터를 켤 때 자동으로 실행됐다면 부팅과 겹치지 않게 첫 수집을 이만큼 미룬다. */
export const AUTOSTART_FIRST_RUN_DELAY_MS = 75_000;
/** 서버가 이상한 계획을 내려도 한 번에 우리카드에 로그인하는 횟수가 이 이상 늘지 않게 한다. */
export const MAX_COLLECT_MONTHS_PER_RUN = 3;
export const MAX_CAPTURE_MONTHS_PER_RUN = 3;
/** 옛 달은 한 번 로그인해서 이어서 한다. 조회할 수 있는 가장 긴 기간(작년 1월 ~ 이번 달)이 24달이다. */
export const MAX_BACKFILL_MONTHS_PER_RUN = 24;

export type CollectStep =
  | { kind: 'collect'; month: string; knownApprovalNos: readonly string[] }
  | { kind: 'capture'; month: string };

export interface BackfillMonth {
  month: string;
  knownApprovalNos: readonly string[];
}

const unique = (months: readonly string[]): string[] => [...new Set(months)];

/**
 * 계획을 실행 순서로 편다: 내역(달 순서대로) 먼저, 그다음 캡처. 잠긴 계정이면 아무것도 하지 않는다.
 * skippedCaptures는 이번 실행 중 서버가 받지 않은 캡처의 달이다(같은 캡처를 매시간 다시 뜨지 않는다).
 */
export function planSteps(plan: WelfareCollectPlanDto, skippedCaptures: ReadonlySet<string> = new Set()): CollectStep[] {
  if (plan.blocked) return [];
  // 예전 앱을 위해 collectMonths에도 붙어 온 옛 달은 planBackfill이 맡는다.
  const collects = unique(plan.collectMonths)
    .filter((month) => !plan.backfillMonths.includes(month))
    .slice(0, MAX_COLLECT_MONTHS_PER_RUN)
    .map((month): CollectStep => ({ kind: 'collect', month, knownApprovalNos: plan.knownApprovalNos[month] ?? [] }));
  const captures = unique(plan.captureMonths)
    .filter((month) => !skippedCaptures.has(month))
    .slice(0, MAX_CAPTURE_MONTHS_PER_RUN)
    .map((month): CollectStep => ({ kind: 'capture', month }));
  return [...collects, ...captures];
}

/** 이번 달 수집과 캡처가 모두 끝난 뒤, 한 번 로그인해서 이어서 채울 옛 달들 */
export function planBackfill(plan: WelfareCollectPlanDto): BackfillMonth[] {
  if (plan.blocked) return [];
  return unique(plan.backfillMonths)
    .slice(0, MAX_BACKFILL_MONTHS_PER_RUN)
    .map((month) => ({ month, knownApprovalNos: plan.knownApprovalNos[month] ?? [] }));
}

/** 마지막 수집을 시작한 지 한 시간이 지났는지. 한 번도 안 했으면 바로 한다. 시계가 뒤로 갔어도 한다. */
export function isRunDue(lastRunAt: number | null, now: number): boolean {
  if (lastRunAt === null) return true;
  const elapsed = now - lastRunAt;
  return elapsed >= COLLECT_INTERVAL_MS || elapsed < 0;
}

/** 앱을 켠 뒤 첫 수집까지 기다리는 시간 */
export const firstRunDelayMs = (autostarted: boolean): number => (autostarted ? AUTOSTART_FIRST_RUN_DELAY_MS : 0);

/**
 * 수집이 실패한 뒤: 어떤 이유든 이번 실행은 거기서 끝낸다(남은 달도 하지 않고, 다음 정시까지 다시 시도하지 않는다).
 * 특히 LOGIN_FAILED를 되풀이하면 우리카드 계정이 잠긴다.
 * 서버가 계정이 잠겼다고 답하면(blocked) 재인증에 성공할 때까지 정시 수집도 쉰다.
 */
export function blocksUntilReverify(serverAccount: Pick<WelfareAccountDto, 'status'> | null): boolean {
  return serverAccount?.status === 'blocked';
}

/**
 * 서버의 계정 상태를 보고 이 PC에 저장한 계정을 지워야 하는지.
 * 서버에서 계정이 없어졌거나, 다른 PC에서 다른 카드(끝 4자리)로 다시 인증했으면 지운다.
 * 인증 성공을 아직 서버에 알리지 못한 계정과, 지금 인증하는 중인 계정은 건드리지 않는다.
 */
export function shouldDropCredentials(
  server: Pick<WelfareAccountDto, 'verified'>,
  stored: Pick<StoredCredentials, 'cardSuffix' | 'reported'> | null,
  verifying: boolean,
): boolean {
  if (!stored || verifying || !stored.reported) return false;
  return server.verified === null || server.verified.cardSuffix !== stored.cardSuffix;
}
