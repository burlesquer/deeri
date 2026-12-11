import type { AssetDto } from '@deeri/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Notice } from '../../../shared/ui/Notice';
import { canSubmitSignature, type Strokes } from '../welfare/signature';
import { SignaturePad } from '../welfare/SignaturePad';
import { AssetSheet } from './AssetSheet';
import { useAssets, useAssetsRequest } from './assets-context';
import { collectionName } from './format';
import { sheetAssetIds, signedStateText } from './sheet';
import { SheetViewer } from './SheetViewer';

const NO_STROKES: Strokes = [];
const ignore = (): void => undefined;
const SIGN_STATE_TEXT = '서명 필요: 목록 위에 서명을 그려 주세요';
const CLOSED_STATE_TEXT = '서명할 수 없습니다';
const SIGN_CONFIRM_MESSAGE =
  '이 목록에 서명합니다. 취합이 끝나기 전에 자산을 고치면 서명이 풀립니다.\n이대로 완료할까요?';

export interface SignViewerProps {
  /** 서명할 내 자산 (자산 관리자는 공용 포함) */
  assets: readonly AssetDto[];
  /** 확인서 제목 아래 한 줄 */
  byline: string;
  /** 서버의 목록이 화면의 것과 달랐다(ASSET_LIST_CHANGED): 목록을 새로 받아 확인서를 다시 그린다. */
  onListChanged: () => void;
  onClose: () => void;
}

/**
 * 서명: 자산 확인서 위에 직접 그린다. 캡처 서명(CaptureViewer)과 같은 흐름이다:
 * 다시 그리기 / 서명 완료 → 한 번 묻고 → 보낸 뒤에는 서명이 얹힌 확인서를 그대로 보여 준다.
 */
export function SignViewer({ assets, byline, onListChanged, onClose }: SignViewerProps) {
  const { overview, setOverview, changed } = useAssets();
  const [strokes, setStrokes] = useState<Strokes>(NO_STROKES);
  const [confirming, setConfirming] = useState(false);
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  /** 목록이 달라져 서명을 받지 못했다는 서버의 설명. 다시 서명할 수 있다. */
  const [listMessage, setListMessage] = useState<string | null>(null);
  /** 방금 서명을 마친 때. 서명 전이면 null */
  const [signedAt, setSignedAt] = useState<string | null>(null);
  const signing = useAssetsRequest();

  // 서명하는 사이 받을 수 없게 됐다(ASSET_SUBMIT_CLOSED: 기한이 지났거나 이미 서명했다): 서명 면을 내리고 서버의 설명을 보여 준 뒤,
  // 카드와 메뉴의 느낌표를 새로 맞춘다.
  const signError = signing.error;
  const afterClosed = useRef<() => void>(() => undefined);
  afterClosed.current = () => {
    signing.clearError();
    changed();
  };
  useEffect(() => {
    if (signError?.code !== 'ASSET_SUBMIT_CLOSED') return;
    setClosedMessage(signError.message);
    setConfirming(false);
    setStrokes(NO_STROKES);
    afterClosed.current();
  }, [signError]);

  // 그사이 목록이 달라졌다(ASSET_LIST_CHANGED: 다른 곳에서 자산을 고쳤다): 그린 서명은 예전 확인서의 것이므로 지우고,
  // 목록을 새로 받아 확인서를 다시 그린다. 서버의 설명을 보여 주고, 다시 서명할 수 있다.
  const afterListChanged = useRef<() => void>(() => undefined);
  afterListChanged.current = () => {
    signing.clearError();
    onListChanged();
  };
  useEffect(() => {
    if (signError?.code !== 'ASSET_LIST_CHANGED') return;
    setListMessage(signError.message);
    setConfirming(false);
    setStrokes(NO_STROKES);
    afterListChanged.current();
  }, [signError]);

  const sign = async (): Promise<void> => {
    const updated = await signing.run(() =>
      window.deeri.assets.confirm({ strokes: strokes.map((stroke) => [...stroke]), assetIds: sheetAssetIds(assets) }),
    );
    if (!updated) return;
    setConfirming(false);
    setListMessage(null);
    // 서명하면 카드가 바뀌고 느낌표가 사라진다. 펫 메뉴는 메인 프로세스가 새로 맞춘다.
    setOverview(updated);
    setSignedAt(updated.confirmedAt ?? new Date().toISOString());
  };

  const closeConfirm = (): void => {
    signing.clearError();
    setConfirming(false);
  };

  const signed = signedAt !== null;
  const signable = !signed && closedMessage === null;
  const name = overview.collection ? collectionName(overview.collection) : '취합';
  const stateText = signed ? signedStateText(signedAt) : signable ? SIGN_STATE_TEXT : CLOSED_STATE_TEXT;

  return (
    <SheetViewer
      label={`${name} 서명`}
      state={`${name} · ${stateText}`}
      escapePaused={confirming}
      onClose={onClose}
      actions={
        signable && (
          <>
            <Button size="small" disabled={strokes.length === 0} onClick={() => setStrokes(NO_STROKES)}>
              다시 그리기
            </Button>
            <Button size="small" variant="primary" disabled={!canSubmitSignature(strokes)} onClick={() => setConfirming(true)}>
              서명 완료
            </Button>
          </>
        )
      }
      notice={(closedMessage ?? listMessage) && <Notice tone="error">{closedMessage ?? listMessage}</Notice>}
      dialog={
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
      }
    >
      <AssetSheet byline={byline} assets={assets} signing={signable}>
        {signable && <SignaturePad strokes={strokes} onChange={setStrokes} disabled={signing.busy} />}
        {signed && <SignaturePad strokes={strokes} onChange={ignore} disabled label="내 서명" />}
      </AssetSheet>
    </SheetViewer>
  );
}
