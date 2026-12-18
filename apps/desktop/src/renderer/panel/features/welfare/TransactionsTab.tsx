import { useEffect, useState, type FormEvent } from 'react';
import { paginate } from '../../../shared/paginate';
import { DateField } from '../../../shared/picker/DateField';
import { PickerArea, PickerCover } from '../../../shared/picker/PickerGroup';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { kstDateTime, kstToday, minDate, normalizePeriod, type Period } from './dates';
import { transactionPageSizes } from './labels';
import { formatWon } from './money';
import { LoadGuard, TransactionList } from './parts';
import { useWelfare, useWelfareLoad, useWelfareRequest } from './welfare-context';

const FIRST_PAGE = 1;

export interface TransactionsTabProps {
  /** 지금 조회하는 기간. 화면을 떠나거나 패널을 닫았다 열면 부모가 기본값으로 되돌린다. */
  period: Period;
  onPeriod: (period: Period) => void;
}

/** 결제내역: 기간 조회, 확인하지 않은 신규 내역, 기간 안의 전체 내역 */
export function TransactionsTab({ period, onPeriod }: TransactionsTabProps) {
  const { changed } = useWelfare();
  const [draft, setDraft] = useState<Period>(period);
  const [periodError, setPeriodError] = useState<string | null>(null);
  const [newPage, setNewPage] = useState(FIRST_PAGE);
  const [page, setPage] = useState(FIRST_PAGE);
  const today = kstToday();
  const { data, loading, error, reload, setData } = useWelfareLoad(
    () => window.deeri.welfare.transactions(period),
    `${period.from}:${period.to}`,
  );
  const acking = useWelfareRequest();

  // 부모가 기간을 기본값으로 되돌리면 입력칸도 따라간다.
  useEffect(() => {
    setDraft(period);
    setPeriodError(null);
    setPage(FIRST_PAGE);
  }, [period]);

  const search = (event: FormEvent): void => {
    event.preventDefault();
    const result = normalizePeriod(draft, today);
    if (!result.ok) return setPeriodError(result.message);
    setPeriodError(null);
    // 범위를 벗어나 당겨진 날짜가 입력칸에도 보이게 한다.
    setDraft(result.period);
    onPeriod(result.period);
  };

  const ack = async (): Promise<void> => {
    const done = await acking.run(() => window.deeri.welfare.ackTransactions());
    if (!done || !data) return;
    setData({ ...data, newItems: [] });
    setNewPage(FIRST_PAGE);
    // 펫 메뉴와 탭의 느낌표를 지운다.
    changed();
  };

  const sizes = transactionPageSizes((data?.newItems.length ?? 0) > 0);
  const newPaged = paginate(data?.newItems ?? [], newPage, sizes.newItems);
  const paged = paginate(data?.items ?? [], page, sizes.items);

  return (
    <PickerArea>
      <form className="period" onSubmit={search} noValidate>
        <div className="period-field">
          <DateField
            compact
            label="시작일"
            value={draft.from}
            min={minDate(today)}
            max={today}
            onChange={(from) => setDraft({ ...draft, from })}
          />
        </div>
        <span aria-hidden="true">~</span>
        <div className="period-field">
          <DateField
            compact
            label="종료일"
            value={draft.to}
            min={minDate(today)}
            max={today}
            onChange={(to) => setDraft({ ...draft, to })}
          />
        </div>
        <Button type="submit" size="small" busy={loading && data !== null} busyLabel="조회">
          조회
        </Button>
      </form>
      <PickerCover>
        {periodError && <Notice tone="error">{periodError}</Notice>}
        <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
          {data && data.newItems.length > 0 && (
            <section className="welfare-list" aria-label="신규 내역">
              <ListHead title={`신규 내역 ${data.newItems.length}건`}>
                <Pager page={newPaged.page} pageCount={newPaged.pageCount} onChange={setNewPage} label="신규 내역" />
              </ListHead>
              <TransactionList items={newPaged.items} rows={sizes.newItems} paged={newPaged.pageCount > 1} emptyText="" />
              <ErrorNotice error={acking.error} />
              <div className="row row-end">
                <Button size="small" variant="primary" busy={acking.busy} onClick={() => void ack()}>
                  확인
                </Button>
              </div>
            </section>
          )}
          {data && (
            <section className="welfare-list" aria-label="전체 내역">
              <ListHead title={`전체 내역 ${data.items.length}건 · 합계 ${formatWon(data.total)}`} live>
                <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="전체 내역" />
              </ListHead>
              <TransactionList
                items={paged.items}
                rows={sizes.items}
                paged={paged.pageCount > 1}
                emptyText="이 기간에 결제내역이 없습니다."
              />
              <p className="welfare-small welfare-right">마지막 수집 {kstDateTime(data.collectedAt)}</p>
            </section>
          )}
        </LoadGuard>
      </PickerCover>
    </PickerArea>
  );
}
