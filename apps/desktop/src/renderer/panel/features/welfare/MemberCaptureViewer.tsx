import type { CollectionDto, CollectionMemberDto } from '@deeri/shared';
import { useEffect } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { usePanelHidden } from '../../../shared/hooks/usePanelVisibility';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { Notice } from '../../../shared/ui/Notice';
import { useViewerEscape } from '../assets/useViewerEscape';
import { emptyViewText, signStateText } from '../collections/collection-text';
import { monthLabel } from './dates';
import { DeemedMark } from './DeemedMark';
import { LoadGuard } from './parts';
import { SignaturePad } from './SignaturePad';
import { useWelfareLoad } from './welfare-context';

/** 받은 서명은 보기만 한다. */
const ignore = (): void => undefined;
const NO_CAPTURE_NOTICE = '저장된 캡처가 없습니다.';

export interface MemberCaptureViewerProps {
  collection: Pick<CollectionDto, 'id' | 'scope'>;
  /** 이 취합에서 서명했거나 자동 서명된 사람 */
  member: Pick<CollectionMemberDto, 'userId' | 'nickname' | 'name'>;
  onClose: () => void;
}

/** 취합에서 받은 팀원의 캡처 (복후비 관리자). 그때의 서명을 얹고, 자동 서명이면 그렇다고 적은 띠를 얹는다. 보기만 한다. */
export function MemberCaptureViewer({ collection: { id, scope }, member, onClose }: MemberCaptureViewerProps) {
  const { data, loading, error, reload } = useWelfareLoad(
    () => window.deeri.welfare.collectionMember({ id, userId: member.userId }),
    `${id}:${member.userId}`,
    // 이미지가 크므로 창이 앞으로 나올 때마다 다시 받지 않는다.
    { refreshOnShown: false },
  );
  useEffect(() => {
    window.deeri.panel.setViewer(true);
    return () => window.deeri.panel.setViewer(false);
  }, []);
  // 패널을 숨기면 창 크기도 원래대로 돌아가므로 뷰어도 닫는다.
  usePanelHidden(onClose);
  useViewerEscape(onClose, false);

  const label = memberLabel(member);
  const capture = data?.capture ?? null;
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={`${label}님의 ${monthLabel(scope)} 캡처`}>
      <div className="viewer-bar">
        <p className="viewer-state" role="status">
          {[monthLabel(scope), label, data ? signStateText(data.member) : '불러오는 중'].join(' · ')}
        </p>
        <CloseButton onClick={onClose} autoFocus />
      </div>
      <div className="viewer-scroll">
        <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
          {capture && (
            <div className="viewer-sheet">
              <img
                className="viewer-image"
                src={`data:${capture.mime};base64,${capture.base64}`}
                width={capture.width}
                height={capture.height}
                alt={`${label}님의 ${monthLabel(scope)} 우리카드 이용내역 캡처`}
                draggable={false}
              />
              {capture.strokes && <SignaturePad strokes={capture.strokes} onChange={ignore} disabled label={`${label}님의 서명`} />}
              {data?.member.status === 'deemed' && <DeemedMark />}
            </div>
          )}
          {data && !capture && <Notice>{emptyViewText(data.member.status, NO_CAPTURE_NOTICE)}</Notice>}
        </LoadGuard>
      </div>
    </div>
  );
}
