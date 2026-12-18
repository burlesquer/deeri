import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import '../welfare/welfare.css';
import './collections.css';

export interface PeriodNavProps {
  /** 보고 있는 것 (예: 12월 14일(월) ~ 18일(금) / 12월 9일 취합 / 2026년 11월) */
  title: string;
  /** 두 화살표 사이의 글 (예: 이번 주 / 최근 / 지난달) */
  position: string;
  /** 앞의 것과 뒤의 것. 더 없으면 null */
  prev: { label: string; onMove: (() => void) | null };
  next: { label: string; onMove: (() => void) | null };
  /** 「취합 목록」을 눌렀다. 취합 화면에만 있다 */
  onHistory?: () => void;
}

/**
 * 화면 맨 위 한 줄: 12월 14일(월) ~ 18일(금)   ◀ 이번 주 ▶
 * 취합 화면: ◀ ▶ 12월 14일(월) ~ 18일(금) 이번 주   [취합 목록]. 글의 길이가 달라져도 버튼들은 제자리에 있다.
 */
export function PeriodNav({ title, position, prev, next, onHistory }: PeriodNavProps) {
  const heading = (
    <h3 className="period-nav-title" aria-live="polite">
      {title}
    </h3>
  );
  const prevButton = (
    <button type="button" className="pager-btn" aria-label={prev.label} disabled={!prev.onMove} onClick={() => prev.onMove?.()}>
      <PixelIcon name="prev" scale={1} />
    </button>
  );
  const nextButton = (
    <button type="button" className="pager-btn" aria-label={next.label} disabled={!next.onMove} onClick={() => next.onMove?.()}>
      <PixelIcon name="next" scale={1} />
    </button>
  );

  if (onHistory) {
    return (
      <div className="period-nav period-nav-collect">
        <div className="pager">
          {prevButton}
          {nextButton}
        </div>
        <div className="period-nav-text">
          {heading}
          <span className="welfare-small">{position}</span>
        </div>
        <Button size="small" onClick={onHistory}>
          취합 목록
        </Button>
      </div>
    );
  }
  return (
    <div className="period-nav">
      {heading}
      <div className="pager">
        {prevButton}
        <span className="pager-status period-nav-position">{position}</span>
        {nextButton}
      </div>
    </div>
  );
}
