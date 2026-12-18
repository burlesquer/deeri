import { WHY } from '../../why';
import type { WelfareCaptureDto } from '@deeri/shared';
import { useEffect, useRef, useState } from 'react';
import { usePanelHidden } from '../../../shared/hooks/usePanelVisibility';
import { Button } from '../../../shared/ui/Button';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Notice } from '../../../shared/ui/Notice';
import { kstDate, monthLabel } from './dates';
import { DeemedMark } from './DeemedMark';
import { LoadGuard } from './parts';
import { DEEMED_LABEL } from './sign-deadline';
import { canSubmitSignature, type Strokes } from './signature';
import { SignaturePad } from './SignaturePad';
import { useWelfare, useWelfareLoad, useWelfareRequest } from './welfare-context';

const NO_STROKES: Strokes = [];
/** 받은 서명은 보기만 한다. */
const ignore = (): void => undefined;
const SIGN_CONFIRM_MESSAGE = '서명을 완료하면 다시 그리거나 지울 수 없습니다.\n이대로 완료할까요?';

export interface CaptureViewerProps {
  month: string;
  /** 취합을 요청받았는지. 요청 전의 캡처는 보기만 한다. */
  requested: boolean;
  onClose: () => void;
  /** 서명이 끝나 캡처 상태가 바뀌었다. */
  onSigned: (capture: WelfareCaptureDto) => void;
  /** 서명 기한이 지나 서명을 받지 않았다: 캡처 상태를 새로 받아야 한다. */
  onSignClosed: () => void;
}

/**
 * 캡처 크게 보기. 열려 있는 동안 패널 창이 넓고 높아지고(메인 프로세스), 닫으면 원래 크기로 돌아간다.
 * 이미지는 너비에 맞추고, 세로로 긴 부분은 이 뷰어 안에서만 스크롤한다.
 */
export function CaptureViewer({ month, requested, onClose, onSigned, onSignClosed }: CaptureViewerProps) {
  const { changed } = useWelfare();
  const [strokes, setStrokes] = useState<Strokes>(NO_STROKES);
  const [confirming, setConfirming] = useState(false);
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  const { data, loading, error, reload } = useWelfareLoad(
    () => window.deeri.welfare.captureImage({ month }),
    month,
    // 이미지가 크므로 창이 앞으로 나올 때마다 다시 받지 않는다.
    { refreshOnShown: false },
  );
  const signing = useWelfareRequest();

  useEffect(() => {
    window.deeri.panel.setViewer(true);
    return () => window.deeri.panel.setViewer(false);
  }, []);
  // 패널을 숨기면 창 크기도 원래대로 돌아가므로 뷰어도 닫는다. 그리던 서명은 남기지 않는다.
  usePanelHidden(onClose);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // 확인 창이 떠 있을 때의 Esc는 그 창이 받는다.
      if (event.key !== 'Escape' || confirming) return;
      // 뷰어만 닫는다. 패널 전체를 닫는 Esc 처리기가 이어받지 않게 한다.
      event.preventDefault();
      onClose();
    };
    // 캡처 단계에서 받아 패널의 Esc 처리기보다 항상 먼저 돈다.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [confirming, onClose]);

  // 서버가 서명 전이라고 한 캡처에만 서명 면을 올린다. 서명했거나 기한이 지난 캡처는 보기만 한다.
  const status = data?.status ?? null;
  const signed = status === 'signed';
  const signable = status === 'unsigned';
  // 요청받지 않은 캡처도 서버는 deemed로 준다.
  const deemed = status === 'deemed' && requested;

  // 서명하는 사이 기한이 지났다(WELFARE_CAPTURE_SIGN_CLOSED): 서명 면을 내리고 서버의 설명을 보여 준 뒤,
  // 캡처 상태와 메뉴·탭의 느낌표를 새로 맞춘다.
  const signError = signing.error;
  const afterClosed = useRef<() => void>(() => undefined);
  afterClosed.current = () => {
    signing.clearError();
    reload();
    onSignClosed();
    changed();
  };
  useEffect(() => {
    if (signError?.code !== 'WELFARE_CAPTURE_SIGN_CLOSED') return;
    setClosedMessage(signError.message);
    setConfirming(false);
    setStrokes(NO_STROKES);
    afterClosed.current();
  }, [signError]);

  const stateText = signed
    ? `서명 완료 ${kstDate(data?.signedAt ?? null)}`
    : signable
      ? '서명 필요: 캡처 위에 서명을 그려 주세요'
      : requested
        ? DEEMED_LABEL
        : '취합 요청 전';

  const sign = async (): Promise<void> => {
    const capture = await signing.run(() => window.deeri.welfare.signCapture({ month, strokes: strokes.map((stroke) => [...stroke]) }));
    if (!capture) return;
    // 카드를 서명한 상태로 바꾸고, 펫 메뉴와 탭의 느낌표를 지운 뒤 닫는다. 서명한 캡처는 카드에서 다시 본다.
    onSigned(capture);
    changed();
    onClose();
  };

  const closeConfirm = (): void => {
    signing.clearError();
    setConfirming(false);
    // 그사이 다른 곳에서 이미 서명했다면(WELFARE_CAPTURE_SIGNED) 최신 이미지를 보여 준다.
    if (signing.error?.code === 'WELFARE_CAPTURE_SIGNED') {
      setStrokes(NO_STROKES);
      reload();
    }
  };

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={`${monthLabel(month)} 캡처`}>
      <div className="viewer-bar">
        <p className="viewer-state" role="status">
          {monthLabel(month)} · {data ? stateText : '불러오는 중'}
        </p>
        {signable && (
          <>
            <Button size="small" disabled={strokes.length === 0} why={WHY.noStrokes} onClick={() => setStrokes(NO_STROKES)}>
              다시 그리기
            </Button>
            <Button size="small" variant="primary" disabled={!canSubmitSignature(strokes)} why={WHY.signFirst} onClick={() => setConfirming(true)}>
              서명 완료
            </Button>
          </>
        )}
        <CloseButton onClick={onClose} autoFocus />
      </div>
      {closedMessage && (
        <div className="viewer-notice">
          <Notice tone="error">{closedMessage}</Notice>
        </div>
      )}
      <div className="viewer-scroll">
        <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
          {data && (
            <div className="viewer-sheet">
              <img
                className="viewer-image"
                src={`data:${data.mime};base64,${data.base64}`}
                width={data.width}
                height={data.height}
                alt={`${monthLabel(month)} 우리카드 이용내역 캡처`}
                draggable={false}
              />
              {signable && !closedMessage && <SignaturePad strokes={strokes} onChange={setStrokes} disabled={signing.busy} />}
              {signed && data.strokes && <SignaturePad strokes={data.strokes} onChange={ignore} disabled label="내 서명" />}
              {deemed && <DeemedMark />}
            </div>
          )}
        </LoadGuard>
      </div>
      <ConfirmDialog
        open={confirming}
        title="서명 완료"
        message={SIGN_CONFIRM_MESSAGE}
        confirmLabel="서명 완료"
        busy={signing.busy}
        error={signing.error?.message}
        onConfirm={() => void sign()}
        onCancel={closeConfirm}
      />
    </div>
  );
}
