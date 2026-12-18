import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { paginate } from '../../../shared/paginate';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { quoteGroups, type QuoteGroup, type QuotePage } from './compile-model';
import type { TextBox } from './text-pages';

/** 글 상자의 좌우 테두리(3×2)와 안쪽 여백(12×2). weekly-report.css의 .weekly-quote와 맞춘다. */
const QUOTE_FRAME_WIDTH = 30;
/** 처음 재기 전에 쓰는 값 */
const INITIAL_BOX: TextBox = { width: 350, height: 560 };

export interface QuotePaneProps {
  /** 이 상자 크기에 맞춘 쪽들 */
  pagesFor: (box: TextBox) => readonly QuotePage[];
  /** 보여 줄 글이 없을 때의 한 줄 */
  emptyText: string;
  /** 고르는 칸이 무엇을 고르는지 (글쓴이, 프로젝트) */
  pickLabel: string;
  /** 글 상자 머리의 오른쪽에 놓는 것. 없으면 진행 상태를 적는다. */
  headSide?: (page: QuotePage) => ReactNode;
  /** 고른 묶음을 바깥에서 정할 때(프로젝트별 정리: 고른 사람의 글을 오른쪽에서 고친다). 없으면 이 칸이 기억한다. */
  group?: string | null;
  onGroup?: (id: string) => void;
  disabled?: boolean;
}

const PART_LABELS = { now: '이번 주', next: '다음 주' } as const;

interface GroupPickProps {
  label: string;
  groups: readonly QuoteGroup[];
  value: string;
  onPick: (id: string) => void;
  disabled: boolean;
}

/** 누구의(어느 프로젝트의) 글을 볼지 고르는 칸 */
function GroupPick({ label, groups, value, onPick, disabled }: GroupPickProps) {
  return (
    <select
      className="field-input field-select weekly-kind-select weekly-quote-pick"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onPick(event.target.value)}
    >
      {groups.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

/**
 * 가운데 칸: 정리의 바탕이 되는 글. 스크롤하지 않고 쪽으로 넘긴다. 칸의 실제 크기를 재서 그만큼씩 나눈다.
 * 위의 고르는 칸에서 사람(프로젝트)을 고르고, 화살표는 고른 글이 한 쪽보다 길 때 그 안에서만 넘긴다.
 */
export function QuotePane({ pagesFor, emptyText, pickLabel, headSide, group, onGroup, disabled = false }: QuotePaneProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState(INITIAL_BOX);
  // 고른 묶음과 그 안의 쪽을 함께 둔다: 쪽 번호는 그 묶음을 보는 동안에만 쓰고, 다른 묶음은 첫 쪽부터 보인다.
  const [at, setAt] = useState<{ group: string | null; page: number }>({ group: null, page: 1 });

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return undefined;
    const measure = (): void => setBox({ width: area.clientWidth - QUOTE_FRAME_WIDTH, height: area.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    measure();
    return () => observer.disconnect();
  }, []);

  const pages = useMemo(() => pagesFor(box), [pagesFor, box]);
  const groups = useMemo(() => quoteGroups(pages), [pages]);
  const wanted = group === undefined ? at.group : group;
  const picked = groups.find(({ id }) => id === wanted) ?? groups[0];
  const paged = paginate(picked?.pages ?? [], picked?.id === at.group ? at.page : 1, 1);
  const pick = (id: string): void => {
    setAt({ group: id, page: 1 });
    onGroup?.(id);
  };
  const current = paged.items[0];

  return (
    <section className="weekly-quotes" aria-label="바탕이 되는 글">
      <ListHead title={current?.title ?? '바탕이 되는 글'}>
        <div className="weekly-quote-moves">
          {picked && (
            <GroupPick label={pickLabel} groups={groups} value={picked.id} onPick={pick} disabled={disabled} />
          )}
          <Pager
            page={paged.page}
            pageCount={paged.pageCount}
            onChange={(page) => setAt({ group: picked?.id ?? null, page })}
            label="바탕이 되는 글"
          />
        </div>
      </ListHead>
      <div className="weekly-quotes-area" ref={areaRef}>
        {!current || current.quotes.length === 0 ? (
          <p className="welfare-small">{emptyText}</p>
        ) : (
          current.quotes.map((quote) => (
            <article className="weekly-quote" key={quote.id}>
              <header className="weekly-quote-head" data-tall={headSide ? true : undefined}>
                <span className="weekly-quote-title" title={quote.title}>
                  {quote.title}
                </span>
                {headSide ? headSide(current) : <span className="weekly-quote-info">{quote.info}</span>}
              </header>
              <div className="weekly-quote-body">
                {quote.byline !== '' && <p className="weekly-quote-byline">{quote.byline}</p>}
                {quote.parts.map((part) => (
                  <div key={part.kind} className="weekly-quote-part" data-kind={part.kind}>
                    <span className="weekly-quote-label">{PART_LABELS[part.kind]}</span>
                    <p className="weekly-text">{part.text}</p>
                  </div>
                ))}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
