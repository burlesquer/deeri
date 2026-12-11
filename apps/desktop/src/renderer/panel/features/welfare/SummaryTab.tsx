import { dottedDate, monthNumber } from './dates';
import { filledCells, formatWon } from './money';
import { InfoRows, LoadGuard } from './parts';
import { useWelfareLoad } from './welfare-context';

/** 진행 막대의 칸 수 */
const BAR_CELLS = 20;

/** 이번달 요약 (읽기 전용). 아침 브리핑과 같은 내용이다. */
export function SummaryTab() {
  const { data, loading, error, reload } = useWelfareLoad(() => window.deeri.welfare.summary());
  const filled = data ? filledCells(data.usedPercent, BAR_CELLS) : 0;

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <div className="stack stack-tight">
          <section className="summary-hero" aria-label="남은잔액">
            <p className="welfare-small">남은잔액</p>
            <p className="summary-hero-amount">{formatWon(data.remainingAmount)}</p>
            <div
              className="summary-bar"
              role="progressbar"
              aria-label="사용 비율"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(Math.max(data.usedPercent, 0), 100)}
              aria-valuetext={`${data.usedPercent}% 사용`}
            >
              {Array.from({ length: BAR_CELLS }, (_, index) => (
                <span key={index} className="summary-bar-cell" data-filled={index < filled || undefined} />
              ))}
            </div>
            <p className="welfare-small welfare-right">{data.usedPercent}% 사용</p>
          </section>
          <InfoRows
            rows={[
              { label: '기간', value: `${dottedDate(data.from)} ~ ${dottedDate(data.to)}` },
              {
                label: '사용가능금액',
                value: (
                  <>
                    {formatWon(data.availableAmount)}
                    <span className="info-note">
                      전월잔액 {formatWon(data.prevBalance)} + 이번달 크레딧 {formatWon(data.monthlyCredit)}
                    </span>
                  </>
                ),
              },
              { label: '현재사용금액', value: `${formatWon(data.usedAmount)} (${data.usedPercent}%)` },
              { label: `${monthNumber(data.month)}월 남은 일수`, value: `${data.daysLeft}일` },
              { label: '일평균 사용 가능 금액', value: formatWon(data.dailyBudget) },
            ]}
          />
        </div>
      )}
    </LoadGuard>
  );
}
