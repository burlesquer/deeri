import type { WelfareTransactionDto } from '@deeri/shared';
import type { CSSProperties, ReactNode } from 'react';
import type { ClientError } from '../../../../common/result';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { monthLabel, shortDate } from './dates';
import { formatWon } from './money';
import './welfare.css';

export interface LoadGuardProps {
  /** 아직 받은 자료가 없으면 true: 불러오는 중 안내나 오류와 다시 시도를 보여 준다. */
  empty: boolean;
  loading: boolean;
  error: ClientError | null;
  onRetry: () => void;
  children: ReactNode;
}

/** 자료를 받기 전의 공통 모습. 받은 뒤의 오류는 자료 위에 한 줄로 보인다. */
export function LoadGuard({ empty, loading, error, onRetry, children }: LoadGuardProps) {
  if (!empty) {
    return (
      <>
        <ErrorNotice error={error} />
        {children}
      </>
    );
  }
  return (
    <div className="stack">
      {loading && !error && <Notice>불러오는 중입니다.</Notice>}
      <ErrorNotice error={error} />
      {error && <Button onClick={onRetry}>다시 시도</Button>}
    </div>
  );
}

export interface MonthNavProps {
  month: string;
  canPrev: boolean;
  canNext: boolean;
  onChange: (delta: -1 | 1) => void;
  /** 오른쪽 끝에 놓는 작은 값 (예: 그 달의 합계) */
  children?: ReactNode;
}

/** ◀ 2026년 12월 ▶ 한 줄. 넘길 수 없는 쪽 화살표는 꺼진다. */
export function MonthNav({ month, canPrev, canNext, onChange, children }: MonthNavProps) {
  return (
    <div className="month-nav">
      <button type="button" className="pager-btn" aria-label="이전 달" disabled={!canPrev} onClick={() => onChange(-1)}>
        <PixelIcon name="prev" scale={1} />
      </button>
      <h3 className="month-nav-label" aria-live="polite">
        {monthLabel(month)}
      </h3>
      <button type="button" className="pager-btn" aria-label="다음 달" disabled={!canNext} onClick={() => onChange(1)}>
        <PixelIcon name="next" scale={1} />
      </button>
      {children && <span className="month-nav-extra">{children}</span>}
    </div>
  );
}

export interface TransactionListProps {
  items: readonly WelfareTransactionDto[];
  /** 한 쪽의 줄 수: 마지막 쪽에 줄이 적어도 목록 높이를 지킨다. */
  rows: number;
  /** 여러 쪽이면 true */
  paged: boolean;
  /** 내역이 없을 때의 한 줄 */
  emptyText: string;
}

/** 결제내역 목록: 날짜 · 가맹점 · 금액 */
export function TransactionList({ items, rows, paged, emptyText }: TransactionListProps) {
  return (
    <ul className="tx-list" data-paged={paged || undefined} style={{ '--page-rows': rows } as CSSProperties}>
      {items.length === 0 && <li className="tx tx-empty">{emptyText}</li>}
      {items.map((item) => (
        <li className="tx" key={item.id}>
          <span className="tx-date">{shortDate(item.date)}</span>
          <span className="tx-merchant" title={item.merchant}>
            {item.merchant}
          </span>
          <span className="tx-amount">{formatWon(item.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

export interface InfoRow {
  label: string;
  value: ReactNode;
}

/** 이름 – 값 줄 묶음 (읽기 전용) */
export function InfoRows({ rows }: { rows: readonly InfoRow[] }) {
  return (
    <dl className="info-rows">
      {rows.map((row) => (
        <div className="info-row" key={row.label}>
          <dt className="info-label">{row.label}</dt>
          <dd className="info-value">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
