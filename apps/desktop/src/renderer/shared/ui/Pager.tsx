import { useEffect, useRef } from 'react';
import { PixelIcon } from '../sprite/PixelIcon';
import './ui.css';

export interface PagerProps {
  /** 지금 보는 쪽(1부터) */
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  /** 화면 낭독기에 읽어 줄 목록 이름 (예: 팀원) */
  label: string;
  disabled?: boolean;
}

/** 8×8 화살표를 제 크기(8px)로 그린다. */
const ARROW_SCALE = 1;

/** ◀ "2 / 3" ▶ 한 줄짜리 쪽 이동. 목록 제목 줄 오른쪽에 놓는다. 한 쪽뿐이면 아무것도 그리지 않는다. */
export function Pager({ page, pageCount, onChange, label, disabled = false }: PagerProps) {
  const navRef = useRef<HTMLElement>(null);
  const movedByUser = useRef(false);

  // 끝 쪽에 닿아 방금 누른 버튼이 꺼지면 초점이 사라진다. 남은 버튼으로 옮겨 키보드로 계속 넘길 수 있게 한다.
  useEffect(() => {
    if (!movedByUser.current) return;
    movedByUser.current = false;
    const nav = navRef.current;
    if (!nav) return;
    const active = document.activeElement;
    // 꺼진 버튼은 초점을 쥐고 있어도 키 입력을 받지 못한다.
    const stranded = !nav.contains(active) || (active instanceof HTMLButtonElement && active.disabled);
    if (stranded) nav.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [page]);

  if (pageCount <= 1) return null;

  const go = (next: number): void => {
    movedByUser.current = true;
    onChange(next);
  };

  return (
    <nav className="pager" ref={navRef} aria-label={`${label} 쪽 이동`}>
      <button
        type="button"
        className="pager-btn"
        aria-label="이전 페이지"
        disabled={disabled || page <= 1}
        onClick={() => go(page - 1)}
      >
        <PixelIcon name="prev" scale={ARROW_SCALE} />
      </button>
      <span className="pager-status" aria-hidden="true">
        {page} / {pageCount}
      </span>
      <button
        type="button"
        className="pager-btn"
        aria-label="다음 페이지"
        disabled={disabled || page >= pageCount}
        onClick={() => go(page + 1)}
      >
        <PixelIcon name="next" scale={ARROW_SCALE} />
      </button>
      <span className="visually-hidden" aria-live="polite">
        {label} {pageCount}쪽 중 {page}쪽
      </span>
    </nav>
  );
}
