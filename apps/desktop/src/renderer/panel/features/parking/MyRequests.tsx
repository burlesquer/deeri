import type { ParkingRequestDto } from '@deeri/shared';
import { useEffect, useId, useState } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Notice } from '../../../shared/ui/Notice';
import { LoadGuard } from '../welfare/parts';
import { APPLYING_CANCEL_NOTE, canReapply, isApplying, requestTitle, REVOKED_NOTE } from './parking-view';
import { RequestDetail, RequestRow, RequestRows } from './RequestRows';
import { useParkingLoad, useParkingRequest, type ParkingScope } from './useParking';

const LIST_NAME = '내 신청';
const UNSEEN_LABEL = '확인하지 않은 처리 결과';
const EMPTY_TEXT = '신청한 주차 할인권이 없습니다.';
const CANCELED_NOTICE = '신청을 취소했습니다.';
const CANCEL_LABEL = '신청 취소';
const TOOLBAR_NOTE = '주차 관리자가 승인하면 할인권이 적용됩니다.';
const CANCEL_EFFECT = '취소한 신청은 지워지고 되돌릴 수 없습니다.';

interface ActionsProps {
  request: ParkingRequestDto;
  onReapply: (request: ParkingRequestDto) => void;
  onCancel: (request: ParkingRequestDto) => void;
}

/** 내 신청 한 건에 할 수 있는 일: 반려됐거나 적용이 취소됐으면 「다시 신청」, 대기 중이면 「신청 취소」(주차 관리자가 적용을 시작했으면 꺼진다) */
function MineActions({ request, onReapply, onCancel }: ActionsProps) {
  const noteId = useId();
  const applying = isApplying(request);
  if (request.state === 'approved') return null;
  return (
    <>
      {request.state === 'revoked' && (
        <p className="notice notice-info">
          <span>{REVOKED_NOTE}</span>
        </p>
      )}
      <div className="row row-end">
        {canReapply(request) && (
          <Button size="small" variant="primary" onClick={() => onReapply(request)}>
            다시 신청
          </Button>
        )}
        {request.state === 'pending' && (
          <Button size="small" disabled={applying} aria-describedby={applying ? noteId : undefined} onClick={() => onCancel(request)}>
            {CANCEL_LABEL}
          </Button>
        )}
      </div>
      {applying && (
        <p className="notice notice-info" id={noteId}>
          <span>{APPLYING_CANCEL_NOTE}</span>
        </p>
      )}
    </>
  );
}

/** 이 화면에서 처음 받았을 때 아직 보지 않았던 신청들. 받는 순간 서버에서는 본 것이 되므로, 느낌표는 화면이 기억해 둔다. */
function useUnseen(items: readonly ParkingRequestDto[] | undefined): ReadonlySet<string> {
  const [unseen, setUnseen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const fresh = (items ?? []).filter((item) => !item.seen).map((item) => item.id);
    if (fresh.length > 0) setUnseen((known) => new Set([...known, ...fresh]));
  }, [items]);
  return unseen;
}

export interface MyRequestsProps {
  scope: ParkingScope;
  /** 지금 보는 쪽. 새 신청을 열었다 닫아도 남도록 화면이 갖고 있다. */
  page: number;
  onPage: (page: number) => void;
  /** 방금 한 일의 안내 (예: 신청했다) */
  notice: string | null;
  /** 할인권 현황을 받아 새 신청을 열 수 있는지 */
  canWrite: boolean;
  onWrite: () => void;
  /** 반려된 신청의 내용을 폼으로 되돌려 다시 낸다. */
  onReapply: (request: ParkingRequestDto) => void;
}

/** 내 신청: 대기 · 승인 · 반려를 새것부터 쪽으로 넘겨 본다. 「보기」로 한 건을 펼쳐 보고, 「+ 새 신청」으로 폼을 연다. */
export function MyRequests({ scope, page, onPage, notice, canWrite, onWrite, onReapply }: MyRequestsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [target, setTarget] = useState<ParkingRequestDto | null>(null);
  const [done, setDone] = useState<string | null>(notice);
  const { data, loading, error, reload } = useParkingLoad(scope, () => window.deeri.parking.myRequests({ page }), `mine:${page}`);
  const canceling = useParkingRequest(scope);
  const unseen = useUnseen(data?.items);

  const cancel = async (): Promise<void> => {
    if (!target) return;
    const result = await canceling.run(() => window.deeri.parking.cancelRequest({ id: target.id }));
    // 그사이 처리됐거나(PARKING_REQUEST_NOT_FOUND) 주차 관리자가 적용을 시작했을 수 있다(PARKING_REQUEST_APPLYING):
    // 이유는 확인 창에 남기고 목록은 새로 받는다.
    if (!result) return reload();
    setTarget(null);
    setOpenId(null);
    setDone(CANCELED_NOTICE);
    reload();
  };

  const items = data?.items ?? [];
  const opened = items.find((item) => item.id === openId) ?? null;
  // 확인 창을 띄운 사이 적용이 시작됐으면 더는 취소할 수 없다.
  const targetNow = items.find((item) => item.id === target?.id) ?? target;
  const open = (id: string): void => {
    setDone(null);
    setOpenId(id);
  };

  return (
    <div className="stack stack-tight">
      {!opened && (
        <div className="mp-toolbar">
          <p className="mp-small">{TOOLBAR_NOTE}</p>
          <Button size="small" variant="primary" disabled={!canWrite} onClick={onWrite}>
            + 새 신청
          </Button>
        </div>
      )}
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {opened ? (
          <RequestDetail request={opened} viewer="mine" onClose={() => setOpenId(null)}>
            <MineActions request={opened} onReapply={onReapply} onCancel={setTarget} />
          </RequestDetail>
        ) : (
          <>
            {done && <Notice>{done}</Notice>}
            <RequestRows
              name={LIST_NAME}
              data={data}
              loading={loading}
              onPage={onPage}
              emptyText={EMPTY_TEXT}
              renderRow={(item) => (
                <RequestRow key={item.id} request={item} viewer="mine" alert={unseen.has(item.id) ? UNSEEN_LABEL : null}>
                  <Button size="small" onClick={() => open(item.id)}>
                    보기
                  </Button>
                </RequestRow>
              )}
            />
          </>
        )}
      </LoadGuard>
      <ConfirmDialog
        open={target !== null}
        title="신청을 취소할까요?"
        confirmLabel={CANCEL_LABEL}
        busy={canceling.busy}
        confirmDisabled={targetNow !== null && isApplying(targetNow)}
        error={canceling.error?.message ?? null}
        onConfirm={() => void cancel()}
        onCancel={() => {
          setTarget(null);
          canceling.clearError();
        }}
      >
        {target && (
          <ul className="verify-details-list welfare-small">
            <li>
              <span>{requestTitle(target)}</span>
            </li>
            <li>
              <span>{CANCEL_EFFECT}</span>
            </li>
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
