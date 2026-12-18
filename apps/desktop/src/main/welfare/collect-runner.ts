import type {
  CollectorCaptureRequest,
  CollectorCaptureResult,
  CollectorCollectMonthsRequest,
  CollectorCollectMonthsResult,
  CollectorCollectRequest,
  CollectorCollectResult,
  CollectorCredentials,
  CollectorFailure,
  CollectorMonthHandler,
  UserDto,
  WelfareAccountDto,
  WelfareCaptureUpload,
  WelfareCollectFailure,
  WelfareCollectPlanDto,
  WelfareCollectResultDto,
  WelfareCollectUpload,
  WelfareVerifiedReport,
} from '@deeri/shared';
import type { Result } from '../../common/result';
import { maskCardLoginId } from '../../common/welfare-account';
import { blocksUntilReverify, isRunDue, planBackfill, planSteps, type BackfillMonth, type CollectStep } from './collect-steps';
import type { CredentialVault, StoredCredentials } from './credential-vault';

/** 수집 결과를 서버에 올리는 호출들. 모두 세션 가드를 거친 것이어야 한다. */
export interface CollectApi {
  plan(): Promise<Result<WelfareCollectPlanDto>>;
  upload(body: WelfareCollectUpload): Promise<Result<WelfareCollectResultDto>>;
  uploadCapture(body: WelfareCaptureUpload): Promise<Result<unknown>>;
  reportFailure(body: WelfareCollectFailure): Promise<Result<WelfareAccountDto>>;
  reportVerified(body: WelfareVerifiedReport): Promise<Result<WelfareAccountDto>>;
}

export interface CollectRunnerOptions {
  getUser: () => UserDto | null;
  vault: Pick<CredentialVault, 'load' | 'save' | 'remove'>;
  collector: {
    collect(request: CollectorCollectRequest): Promise<CollectorCollectResult>;
    collectMonths(request: CollectorCollectMonthsRequest, onMonth: CollectorMonthHandler): Promise<CollectorCollectMonthsResult>;
    capture(request: CollectorCaptureRequest): Promise<CollectorCaptureResult>;
  };
  api: CollectApi;
  /** 올린 것이 있거나 상태가 바뀌었다: 두 창에 welfare:changed를 알린다. */
  onChanged: () => void;
  now: () => number;
}

export interface CollectRunner {
  /** 지금 한 번 돈다(로그인 직후, 인증 직후). 이미 돌고 있으면 아무것도 하지 않는다. */
  run(): Promise<void>;
  /** 마지막 수집 뒤 한 시간이 지났으면 돈다. 타이머와 절전 복귀가 부른다. */
  runIfDue(): Promise<void>;
  /** 돌고 있는 수집을 지금 하는 한 단계까지만 하고 멈춘다(수동 인증이 먼저다). */
  cancel(): void;
  /** 재인증에 성공했거나 서버가 다시 인증됨이라고 답했다: 정시 수집을 다시 한다. */
  unblock(userId: string): void;
  block(userId: string): void;
}

const FAILURE_DETAIL_MAX = 300;
/** 같은 내용을 다시 올려도 서버가 또 받지 않을 오류 */
const REFUSED_UPLOAD_CODES: readonly string[] = ['WELFARE_UPLOAD_REJECTED', 'VALIDATION'];
const toCredentials = ({ loginId, password, cardSuffix }: StoredCredentials): CollectorCredentials => ({
  loginId,
  password,
  cardSuffix,
});

/**
 * 자동 수집. 서버가 준 계획대로 한 달씩 차례로 수집해 올린다.
 * 실패하면(특히 로그인 실패) 알리고 그 자리에서 멈춘다: 같은 실행에서도, 다음 정시 전에도 다시 시도하지 않는다.
 * 우리카드 아이디와 비밀번호는 보관함에서 꺼내 수집기에만 건넨다. 수집기에는 카드번호 끝 4자리만 간다.
 */
export function createCollectRunner(options: CollectRunnerOptions): CollectRunner {
  const { getUser, vault, collector, api, onChanged, now } = options;
  let running = false;
  let cancelled = false;
  let lastRunAt: number | null = null;
  /** 잠긴 계정: 재인증에 성공할 때까지 서버에 계획도 묻지 않는다. */
  const blocked = new Set<string>();
  /** 서버가 받지 않은 캡처(사용자:달). 앱을 다시 켤 때까지 다시 뜨지 않는다. */
  const refusedCaptures = new Set<string>();

  /** 그사이 로그아웃했거나 다른 사람이 로그인했거나 팀을 나갔으면 남의 세션으로 올리지 않는다. */
  const stillOwner = (userId: string): boolean => {
    const current = getUser();
    return !cancelled && current?.id === userId && current.team !== null;
  };

  const block = (userId: string): void => {
    blocked.add(userId);
  };

  const reportFailure = async (userId: string, failure: CollectorFailure, month?: string): Promise<void> => {
    if (!stillOwner(userId)) return;
    const reported = await api.reportFailure({
      reason: failure.reason,
      detail: failure.detail.slice(0, FAILURE_DETAIL_MAX),
      ...(month === undefined ? {} : { month }),
    });
    if (blocksUntilReverify(reported.ok ? reported.data : null)) block(userId);
    onChanged();
  };

  /** 서버가 이 계정으로는 받지 않겠다고 답했을 때: 잠겼으면 쉬고, 계정이 없어졌으면 이 PC의 계정도 지운다. */
  const handleRefusal = (userId: string, result: Result<unknown>): void => {
    if (result.ok) return;
    if (result.error.code === 'WELFARE_REVERIFY_REQUIRED') block(userId);
    else if (result.error.code === 'WELFARE_NOT_VERIFIED') vault.remove(userId);
    else return;
    onChanged();
  };

  /** 한 단계를 한다. 다음 단계로 가도 되면 true */
  const runStep = async (userId: string, step: CollectStep, credentials: CollectorCredentials, today: string): Promise<boolean> => {
    if (step.kind === 'collect') {
      const collected = await collector.collect({
        credentials,
        month: step.month,
        today,
        knownApprovalNos: step.knownApprovalNos,
      });
      if (!collected.ok) {
        await reportFailure(userId, collected);
        return false;
      }
      if (!stillOwner(userId)) return false;
      const uploaded = await api.upload({ month: step.month, items: collected.items });
      handleRefusal(userId, uploaded);
      if (uploaded.ok) onChanged();
      return uploaded.ok;
    }
    const captured = await collector.capture({ credentials, month: step.month, today });
    if (!captured.ok) {
      await reportFailure(userId, captured);
      return false;
    }
    if (!stillOwner(userId)) return false;
    const uploaded = await api.uploadCapture({
      month: step.month,
      pngBase64: Buffer.from(captured.png).toString('base64'),
    });
    if (uploaded.ok) {
      onChanged();
      return true;
    }
    if (uploaded.error.code === 'WELFARE_UPLOAD_REJECTED') {
      // 같은 캡처를 매시간 다시 떠서 올리지 않는다. 나머지는 계속한다.
      refusedCaptures.add(`${userId}:${step.month}`);
      return true;
    }
    handleRefusal(userId, uploaded);
    return false;
  };

  /**
   * 옛 내역 채우기: 한 번 로그인해서 이어서 가져오고, 한 달을 읽을 때마다 올린다.
   * 중간에 멈춰도 올린 달은 남고, 남은 달은 다음 실행의 계획에 다시 들어온다.
   */
  const runBackfill = async (
    userId: string,
    months: readonly BackfillMonth[],
    credentials: CollectorCredentials,
    today: string,
  ): Promise<void> => {
    let uploadedAny = false;
    const result = await collector.collectMonths({ credentials, months, today }, async (month, items) => {
      if (!stillOwner(userId)) return false;
      const uploaded = await api.upload({ month, items });
      handleRefusal(userId, uploaded);
      uploadedAny ||= uploaded.ok;
      if (!uploaded.ok && REFUSED_UPLOAD_CODES.includes(uploaded.error.code)) {
        // 알려야 서버가 이 달을 뒤로 미루고, 두 번이면 그만둔다. 알리지 않으면 매시간 이 달에서 막힌다.
        const refused: CollectorFailure = { ok: false, reason: 'SITE_ERROR', detail: `upload refused: ${uploaded.error.code}` };
        await reportFailure(userId, refused, month);
        return stillOwner(userId);
      }
      return uploaded.ok && stillOwner(userId);
    });
    // 보던 화면이 달마다 다시 그려지지 않게 끝나고 한 번만 알린다.
    if (uploadedAny) onChanged();
    if (result.ok) return;
    // 어느 달도 시작하기 전의 사이트 오류는 알릴 것이 없다: 이번 달은 방금 수집됐고 다음 정시에 다시 한다.
    if (result.reason === 'SITE_ERROR' && result.month === null) return;
    await reportFailure(userId, result, result.reason === 'SITE_ERROR' ? (result.month ?? undefined) : undefined);
  };

  /** 인증 성공을 서버에 아직 알리지 못했으면 먼저 알린다. 알렸으면(이미 알렸으면) true */
  const ensureReported = async (userId: string, stored: StoredCredentials): Promise<boolean> => {
    if (stored.reported) return true;
    // 알릴 카드번호가 없으면(있을 수 없는 조합) 재인증을 기다린다.
    if (stored.cardNumber === null) return false;
    const reported = await api.reportVerified({
      cardLoginIdMasked: maskCardLoginId(stored.loginId),
      cardNumber: stored.cardNumber,
    });
    if (!reported.ok) return false;
    await vault.save(userId, { ...stored, reported: true });
    onChanged();
    return true;
  };

  const runOnce = async (): Promise<void> => {
    const user = getUser();
    if (!user?.team || blocked.has(user.id)) return;
    const stored = await vault.load(user.id);
    if (!stored || !stillOwner(user.id)) return;
    if (!(await ensureReported(user.id, stored)) || !stillOwner(user.id)) return;

    const plan = await api.plan();
    if (!plan.ok) return handleRefusal(user.id, plan);
    if (plan.data.blocked) {
      block(user.id);
      return onChanged();
    }
    const skipped = new Set(
      plan.data.captureMonths.filter((month) => refusedCaptures.has(`${user.id}:${month}`)),
    );
    const credentials = toCredentials(stored);
    for (const step of planSteps(plan.data, skipped)) {
      if (!stillOwner(user.id)) return;
      if (!(await runStep(user.id, step, credentials, plan.data.today))) return;
    }
    const backfill = planBackfill(plan.data);
    if (backfill.length > 0 && stillOwner(user.id)) await runBackfill(user.id, backfill, credentials, plan.data.today);
  };

  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    cancelled = false;
    lastRunAt = now();
    try {
      await runOnce();
    } finally {
      running = false;
    }
  };

  return {
    run,
    runIfDue: () => (isRunDue(lastRunAt, now()) ? run() : Promise.resolve()),
    cancel() {
      if (running) cancelled = true;
    },
    unblock(userId) {
      blocked.delete(userId);
    },
    block,
  };
}
