import { WHY } from '../../why';
import type { WeeklyReportMineDto } from '@deeri/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Notice } from '../../../shared/ui/Notice';
import { signedText } from '../collections/collection-text';
import { LoadGuard } from '../welfare/parts';
import { canSubmitSignature, type Strokes } from '../welfare/signature';
import { SignaturePad } from '../welfare/SignaturePad';
import { ReportSheet, ReportViewer } from './ReportSheet';
import { weekLabel } from './week';
import { useWeeklyLoad, useWeeklyRequest } from './weekly-context';

const NO_STROKES: Strokes = [];
const ignore = (): void => undefined;
const SIGN_STATE = '서명 필요: 보고서 위에 서명을 그려 주세요';
const CLOSED_STATE = '서명할 수 없습니다';
const SIGN_CONFIRM_MESSAGE =
  '이 보고서에 서명합니다. 서명한 뒤에 업무를 고치면 서명이 풀립니다.\n이대로 제출할까요?';
const CHANGED_MESSAGE = '업무가 바뀌었습니다. 내용을 확인하고 다시 서명해 주세요.';

const reportName = (weekStart: string): string => `${weekLabel(weekStart)} 주간보고`;

export interface SignViewerProps {
  mine: WeeklyReportMineDto;
  byline: string;
  onSigned: (mine: WeeklyReportMineDto) => void;
  /** 화면의 업무가 서버와 달랐다: 새로 받아 보고서를 다시 그린다. */
  onStale: () => void;
  onClose: () => void;
}

/** 서명하고 제출: 보고서 위에 직접 그린다. 다시 그리기 / 서명하고 제출 → 한 번 묻고 → 보낸 뒤에는 닫는다. 서명한 보고서는 카드에서 다시 본다. */
export function SignViewer({ mine, byline, onSigned, onStale, onClose }: SignViewerProps) {
  const [strokes, setStrokes] = useState<Strokes>(NO_STROKES);
  const [confirming, setConfirming] = useState(false);
  /** 서명을 받지 못한 까닭. closed면 다시 서명할 수도 없다. */
  const [refusal, setRefusal] = useState<{ message: string; closed: boolean } | null>(null);
  const signing = useWeeklyRequest();

  // 그리는 사이 업무가 바뀌었다(다른 창에서 고쳤다): 그린 서명은 예전 보고서의 것이므로 지운다.
  const drawnOn = useRef(mine.fingerprint);
  useEffect(() => {
    if (drawnOn.current === mine.fingerprint) return;
    drawnOn.current = mine.fingerprint;
    setStrokes(NO_STROKES);
    setConfirming(false);
    setRefusal((current) => current ?? { message: CHANGED_MESSAGE, closed: false });
  }, [mine.fingerprint]);

  // 서버가 거절했다: 기한이 지났거나 이미 서명했으면(CLOSED) 서명 면을 내리고, 업무가 달라졌으면(CHANGED) 새로 받아 다시 그린다.
  const latestRefused = useRef<() => void>(ignore);
  latestRefused.current = () => {
    setStrokes(NO_STROKES);
    setConfirming(false);
    signing.clearError();
    onStale();
  };
  const signError = signing.error;
  useEffect(() => {
    const closed = signError?.code === 'WEEKLY_REPORT_CLOSED';
    if (!signError || (!closed && signError.code !== 'WEEKLY_REPORT_CHANGED')) return;
    setRefusal({ message: signError.message, closed });
    latestRefused.current();
  }, [signError]);

  const sign = async (): Promise<void> => {
    const updated = await signing.run(() =>
      window.deeri.weeklyReport.sign({
        week: mine.week.weekStart,
        strokes: strokes.map((stroke) => [...stroke]),
        fingerprint: mine.fingerprint,
      }),
    );
    if (!updated) return;
    onSigned(updated);
    onClose();
  };

  const closeConfirm = (): void => {
    signing.clearError();
    setConfirming(false);
  };

  const signable = refusal?.closed !== true;
  const name = reportName(mine.week.weekStart);
  const state = signable ? SIGN_STATE : CLOSED_STATE;

  return (
    <ReportViewer
      label={`${name} 서명`}
      state={`${name} · ${state}`}
      escapePaused={confirming}
      onClose={onClose}
      actions={
        signable && (
          <>
            <Button size="small" disabled={strokes.length === 0} why={WHY.noStrokes} onClick={() => setStrokes(NO_STROKES)}>
              다시 그리기
            </Button>
            <Button size="small" variant="primary" disabled={!canSubmitSignature(strokes)} why={WHY.signFirst} onClick={() => setConfirming(true)}>
              서명하고 제출
            </Button>
          </>
        )
      }
      notice={refusal && <Notice tone="error">{refusal.message}</Notice>}
      dialog={
        <ConfirmDialog
          open={confirming}
          title="서명하고 제출"
          message={SIGN_CONFIRM_MESSAGE}
          confirmLabel="제출"
          busy={signing.busy}
          error={signing.error?.message}
          onConfirm={() => void sign()}
          onCancel={closeConfirm}
        />
      }
    >
      <ReportSheet byline={byline} weekStart={mine.week.weekStart} entries={mine.entries} signing={signable}>
        {signable && <SignaturePad strokes={strokes} onChange={setStrokes} disabled={signing.busy} />}
      </ReportSheet>
    </ReportViewer>
  );
}

export interface SignedViewerProps {
  weekStart: string;
  /** 서버에 보낼 주. 이번 주면 undefined */
  week: string | undefined;
  byline: string;
  /** 그사이 서명이 풀렸다: 카드를 새로 맞춘다. */
  onGone: () => void;
  onClose: () => void;
}

/** 크게 보기: 내가 서명한 보고서. 서명할 때의 업무 위에 그때 그린 서명을 얹어 보여 준다. */
export function SignedViewer({ weekStart, week, byline, onGone, onClose }: SignedViewerProps) {
  const { data, loading, error, reload } = useWeeklyLoad(() => window.deeri.weeklyReport.signature({ week }), weekStart);
  const gone = error?.code === 'WEEKLY_REPORT_NOT_FOUND';
  const latestGone = useRef(onGone);
  latestGone.current = onGone;
  useEffect(() => {
    if (gone) latestGone.current();
  }, [gone]);

  const name = reportName(weekStart);
  return (
    <ReportViewer label={name} state={`${name} · ${data ? signedText(data.signedAt) : '불러오는 중'}`} onClose={onClose}>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <ReportSheet byline={byline} weekStart={data.week.weekStart} entries={data.entries}>
            <SignaturePad strokes={data.strokes} onChange={ignore} disabled label="내 서명" />
          </ReportSheet>
        )}
      </LoadGuard>
    </ReportViewer>
  );
}
