import { PARKING_LIMITS, type ParkingRequestDto, type ParkingRequestPage } from '@deeri/shared';
import type { ReactNode } from 'react';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { InfoRows } from '../welfare/parts';
import './parking.css';
import {
  countSuffix,
  countTitle,
  listMinHeight,
  requestDetailRows,
  requestTitle,
  rowSummary,
  stateLabel,
  stateMark,
  type Viewer,
} from './parking-view';

/**
 * 주차의 세 목록(내 신청, 승인 대기, 처리 내역)이 함께 쓰는 줄 · 목록 · 상세.
 * 모양은 메일플러그 연차의 신청 목록(.mp-rows, .mp-doc, .mp-state)을 그대로 쓰고, 목록마다 다른 것은 줄 오른쪽의 버튼뿐이다.
 */

const FIRST_PAGE = 1;

export interface RequestRowProps {
  request: ParkingRequestDto;
  viewer: Viewer;
  /** 확인하거나 처리할 것이 있으면 그 뜻(느낌표로 알린다) */
  alert?: string | null;
  /** 줄 오른쪽의 버튼들 */
  children?: ReactNode;
}

/** 신청 한 줄: 상태 칩, 차량 · 할인권, 둘째 줄의 요약(길면 줄이고 상세나 확인 창에서 다 보인다), 버튼 */
export function RequestRow({ request, viewer, alert, children }: RequestRowProps) {
  const summary = rowSummary(request, viewer);
  return (
    <li className="mp-doc">
      {alert && <AlertMark label={alert} />}
      <span className="mp-state" data-state={stateMark(request, viewer)}>
        {stateLabel(request, viewer)}
      </span>
      <div className="mp-doc-text">
        <p className="pk-title" title={requestTitle(request)}>
          <span>{`${request.carNumber} · ${request.couponName}`}</span>
          {request.count > 1 && <span>{countSuffix(request)}</span>}
        </p>
        <p className="mp-small" title={summary}>
          {summary}
        </p>
      </div>
      {children}
    </li>
  );
}

export interface RequestRowsProps {
  /** 목록 이름 (예: 내 신청) */
  name: string;
  /** 받은 쪽. 아직 없으면 null */
  data: ParkingRequestPage | null;
  loading: boolean;
  onPage: (page: number) => void;
  emptyText: string;
  renderRow: (request: ParkingRequestDto) => ReactNode;
}

/** 제목 줄(건수와 쪽 이동)과 한 쪽 분량의 줄들. 줄이 적어도 높이를 지켜 화면이 오르내리지 않는다. */
export function RequestRows({ name, data, loading, onPage, emptyText, renderRow }: RequestRowsProps) {
  const items = data?.items ?? [];
  const minHeight = listMinHeight(data?.pageSize ?? PARKING_LIMITS.pageSize);
  return (
    <>
      <ListHead title={countTitle(name, data?.total ?? 0)} live>
        <Pager page={data?.page ?? FIRST_PAGE} pageCount={data?.pageCount ?? 1} onChange={onPage} label={name} disabled={loading} />
      </ListHead>
      {items.length > 0 ? (
        <ul className="mp-rows" style={{ minHeight }}>
          {items.map(renderRow)}
        </ul>
      ) : (
        <p className="mp-rows mp-rows-empty" style={{ minHeight }}>
          {emptyText}
        </p>
      )}
    </>
  );
}

export interface RequestDetailProps {
  request: ParkingRequestDto;
  viewer: Viewer;
  onClose: () => void;
  /** 이 신청에 할 수 있는 일(버튼들). 없으면 읽기만 한다. */
  children?: ReactNode;
}

/** 신청 한 건을 목록 자리에 펼쳐 본다(메일플러그의 새 신청처럼 제목 줄 오른쪽의 ✕로 닫는다). */
export function RequestDetail({ request, viewer, onClose, children }: RequestDetailProps) {
  return (
    <section className="stack stack-tight" aria-label="신청 내용">
      <FormTitle title={requestTitle(request)} level={2} onClose={onClose} />
      <InfoRows rows={requestDetailRows(request, viewer)} />
      {children}
    </section>
  );
}
