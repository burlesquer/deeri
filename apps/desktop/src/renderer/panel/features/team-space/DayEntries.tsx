import type { ScheduleEntryDto } from '@deeri/shared';
import { useEffect, useState, type CSSProperties } from 'react';
import { dayHeading } from '../../../shared/calendar/month-grid';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { entryMeta, entryWho, isNewEntry } from './schedule-calendar';
import { DAY_ENTRIES_PAGE_SIZE } from './team-space-layout';

const SPRITE_SCALE = 2;
const FIRST_PAGE = 1;

interface EntryRowProps {
  entry: ScheduleEntryDto;
  isNew: boolean;
  busy: boolean;
  onEdit: (entry: ScheduleEntryDto) => void;
  onRemove: (entry: ScheduleEntryDto) => void;
}

function EntryRow({ entry, isNew, busy, onEdit, onRemove }: EntryRowProps) {
  return (
    <li className="member">
      <CharacterSprite character={entry.character} scale={SPRITE_SCALE} blink={false} />
      <div className="member-info">
        <p className="member-name">
          <span className="member-nick">{entryWho(entry)}</span>
          {entry.mine && <span className="member-me">나</span>}
          {isNew && <AlertMark label="새 일정" />}
        </p>
        <p className="member-meta space-entry-meta" title={`${entry.title} · ${entryMeta(entry)}`}>
          <span className="space-entry-title">{entry.title}</span>
          <span className="space-entry-when">{entryMeta(entry)}</span>
        </p>
      </div>
      {entry.mine && (
        <div className="member-actions">
          <Button size="small" disabled={busy} onClick={() => onEdit(entry)}>
            수정
          </Button>
          <Button size="small" disabled={busy} onClick={() => onRemove(entry)}>
            삭제
          </Button>
        </div>
      )}
    </li>
  );
}

export interface DayEntriesProps {
  date: string;
  /** 고른 날이 공휴일이면 그 이름 */
  holiday: string | null;
  entries: readonly ScheduleEntryDto[];
  baseline: string | null;
  busy: boolean;
  onEdit: (entry: ScheduleEntryDto) => void;
  onRemove: (entry: ScheduleEntryDto) => void;
  onAdd: () => void;
}

/** 고른 날의 일정 한 쪽. 내 일정 추가는 제목 줄 오른쪽, 쪽 이동은 목록 아래 가운데. 날을 바꾸면 첫 쪽부터 */
export function DayEntries({ date, holiday, entries, baseline, busy, onEdit, onRemove, onAdd }: DayEntriesProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  const paged = paginate(entries, page, DAY_ENTRIES_PAGE_SIZE);

  useEffect(() => setPage(FIRST_PAGE), [date]);

  return (
    <section className="team-list" aria-label="고른 날의 일정">
      <ListHead title={dayHeading(date, holiday, `${entries.length}건`)} live>
        <span className="space-head-action">
          <Button variant="primary" size="small" onClick={onAdd}>
            내 일정 추가
          </Button>
        </span>
      </ListHead>
      {entries.length === 0 ? (
        <Notice>이날은 일정이 없습니다.</Notice>
      ) : (
        <ul
          className="member-list"
          data-paged={paged.pageCount > 1 || undefined}
          style={{ '--page-rows': DAY_ENTRIES_PAGE_SIZE } as CSSProperties}
        >
          {paged.items.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              isNew={isNewEntry(entry, baseline)}
              busy={busy}
              onEdit={onEdit}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
      <div className="space-pager-row">
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="고른 날의 일정" />
      </div>
    </section>
  );
}
