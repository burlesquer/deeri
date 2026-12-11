import type { ParkingListState, ParkingRequestDto } from '@deeri/shared';
import { useState } from 'react';
import type { ClientError } from '../../../../common/result';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { LoadGuard } from '../welfare/parts';
import { ApproveDialog } from './ApproveDialog';
import { ConfirmOutcomeDialog } from './ConfirmOutcomeDialog';
import { CHECK_COPY, needsCheck, pendingCheck, REVOKE_LABEL, REVOKED_NOTICE } from './parking-view';
import { RejectDialog } from './RejectDialog';
import { RevokeDialog } from './RevokeDialog';
import { RequestDetail, RequestRow, RequestRows } from './RequestRows';
import { useParkingLoad, type ParkingScope } from './useParking';

const FIRST_PAGE = 1;
const LIST_NAMES: Readonly<Record<ParkingListState, string>> = { pending: '승인 대기', done: '처리 내역' };
const EMPTY_TEXTS: Readonly<Record<ParkingListState, string>> = {
  pending: '승인을 기다리는 신청이 없습니다.',
  done: '처리한 신청이 없습니다.',
};
const APPROVED_NOTICE = '승인했습니다. 아이파킹에 할인권과 메모를 적용했습니다.';
const REJECTED_NOTICE = '반려했습니다.';

type ActKind = 'approve' | 'reject' | 'revoke' | 'confirm';

/** 지금 다루는 신청과 띄운 창. cause는 방금 실패한 승인 · 반려 · 적용 취소가 남긴 이유다. */
interface Acting {
  request: ParkingRequestDto;
  kind: ActKind;
  cause: string | null;
  /** 요청이 실패했다: 신청의 상태를 다시 받는 동안에는 같은 일을 다시 하지 못하게 막는다. */
  failed: boolean;
}

interface RowActionsProps {
  request: ParkingRequestDto;
  state: ParkingListState;
  onAct: (request: ParkingRequestDto, kind: ActKind) => void;
  onOpen: (request: ParkingRequestDto) => void;
}

/**
 * 줄 오른쪽의 버튼. 적용이나 취소를 시작했지만 결과를 모르는 신청은 다른 일 대신, 아이파킹에서 확인한 대로 정리하게 한다.
 * 승인 대기는 「반려」「승인」(신청 내용은 그 창에서 다 보인다), 처리 내역은 「보기」다.
 */
function RowActions({ request, state, onAct, onOpen }: RowActionsProps) {
  if (pendingCheck(request)) {
    return (
      <Button size="small" variant="primary" onClick={() => onAct(request, 'confirm')}>
        확인
      </Button>
    );
  }
  if (state === 'done') {
    return (
      <Button size="small" onClick={() => onOpen(request)}>
        보기
      </Button>
    );
  }
  return (
    <>
      <Button size="small" onClick={() => onAct(request, 'reject')}>
        반려
      </Button>
      <Button size="small" variant="primary" onClick={() => onAct(request, 'approve')}>
        승인
      </Button>
    </>
  );
}

export interface RequestListProps {
  scope: ParkingScope;
  state: ParkingListState;
  /** 승인 · 반려 · 적용 취소를 한 뒤: 탭의 대기 건수를 새로 받게 한다. */
  onDecided: () => void;
}

/** 주차 관리자의 목록: 승인 대기(오래된 것부터, 승인 · 반려)와 처리 내역(새것부터). 쪽으로 넘겨 본다. */
export function RequestList({ scope, state, onDecided }: RequestListProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  const [acting, setActing] = useState<Acting | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // 처리 내역에서 「보기」로 펼친 신청
  const [openId, setOpenId] = useState<string | null>(null);
  // 펼친 신청에 방금 한 일의 결과(요청이 돌려준 것). 목록을 다시 받기 전에도 상세가 바로 바뀌게 한다.
  const [fresh, setFresh] = useState<ParkingRequestDto | null>(null);
  const { data, loading, error, reload } = useParkingLoad(scope, () => window.deeri.parking.requests({ state, page }), `${state}:${page}`);
  // 승인 창에 남은 수량을 보여 주려고 현황도 받아 둔다. 승인하면 수량이 줄므로 다시 받는다.
  const status = useParkingLoad(scope, () => window.deeri.parking.status({ force: false }), 'status');

  const refresh = (): void => {
    reload();
    status.reload();
    onDecided();
  };

  /** 일이 끝났다. 상세에서 한 일이면(적용 취소) 그 상세에 남아 바뀐 신청을 보여 주고, 목록은 뒤에서 다시 받는다. */
  const decided = (notice: string, result?: ParkingRequestDto): void => {
    setActing(null);
    if (result && result.id === openId) setFresh(result);
    else setOpenId(null);
    setDone(notice);
    refresh();
  };

  /**
   * 승인 · 반려 · 적용 취소가 실패했다. 결과를 모르는 채 남았을 수 있으므로 목록을 새로 받는다.
   * 서버가 처리 중이라고 했으면 바로, 아니면 새로 받은 신청이 적용 중 · 취소 중일 때(아래 current) 확인 창으로 넘어간다.
   */
  const failed = (error: ClientError | null): void => {
    setActing((now) => now && { ...now, failed: true, cause: error?.message ?? null, kind: needsCheck(error?.code ?? null, null) ? 'confirm' : now.kind });
    refresh();
  };

  const items = data?.items ?? [];
  // 띄운 창은 새로 받은 신청을 따른다: 적용 중 · 취소 중이 됐으면 하던 창 대신 확인 창을 보여 준다.
  const current = acting ? (items.find((item) => item.id === acting.request.id) ?? acting.request) : null;
  const kind = acting && current ? (needsCheck(null, current) ? 'confirm' : acting.kind) : null;
  // 무엇을 확인하는 창인지. 표시가 그사이 지워졌어도 신청의 상태로 가린다(승인 전이면 적용, 뒤면 취소).
  const checkKind = current ? (pendingCheck(current) ?? (current.state === 'pending' ? 'apply' : 'revoke')) : 'apply';
  const locked = (acting?.failed ?? false) && loading;
  const open = (request: ParkingRequestDto, next: ActKind): void => {
    setDone(null);
    setActing({ request, kind: next, cause: null, failed: false });
  };
  const close = (): void => setActing(null);
  const opened = openId === null ? null : fresh?.id === openId ? fresh : (items.find((item) => item.id === openId) ?? null);
  const closeDetail = (): void => {
    setOpenId(null);
    setFresh(null);
    setDone(null);
  };

  const renderRow = (item: ParkingRequestDto) => {
    const check = pendingCheck(item);
    return (
      <RequestRow key={item.id} request={item} viewer="manager" alert={check ? CHECK_COPY[check].label : null}>
        <RowActions
          request={item}
          state={state}
          onAct={open}
          onOpen={(request) => {
            setDone(null);
            setFresh(null);
            setOpenId(request.id);
          }}
        />
      </RequestRow>
    );
  };

  return (
    <div className="stack stack-tight">
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {opened ? (
          <>
            {done && <Notice>{done}</Notice>}
            <RequestDetail request={opened} viewer="manager" onClose={closeDetail}>
            {opened.state === 'approved' && (
              <div className="row row-end">
                <Button size="small" onClick={() => open(opened, pendingCheck(opened) ? 'confirm' : 'revoke')}>
                  {REVOKE_LABEL}
                </Button>
              </div>
            )}
            </RequestDetail>
          </>
        ) : (
          <>
            {done && <Notice>{done}</Notice>}
            <ErrorNotice error={status.error} />
            <RequestRows name={LIST_NAMES[state]} data={data} loading={loading} onPage={setPage} emptyText={EMPTY_TEXTS[state]} renderRow={renderRow} />
          </>
        )}
      </LoadGuard>
      <ApproveDialog
        scope={scope}
        request={kind === 'approve' ? current : null}
        coupons={status.data?.coupons ?? []}
        onApproved={() => decided(APPROVED_NOTICE)}
        onFailed={failed}
        locked={locked}
        onClose={close}
      />
      <RejectDialog scope={scope} request={kind === 'reject' ? current : null} onRejected={() => decided(REJECTED_NOTICE)} onFailed={failed} onClose={close} />
      <RevokeDialog scope={scope} request={kind === 'revoke' ? current : null} onRevoked={(result) => decided(REVOKED_NOTICE, result)} onFailed={failed} locked={locked} onClose={close} />
      <ConfirmOutcomeDialog
        scope={scope}
        kind={checkKind}
        request={kind === 'confirm' ? current : null}
        cause={acting?.cause ?? null}
        onDone={decided}
        onClose={close}
      />
    </div>
  );
}
