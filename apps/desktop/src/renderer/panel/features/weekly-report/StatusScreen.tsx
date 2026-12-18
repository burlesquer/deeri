import { useState } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import { LoadGuard } from '../welfare/parts';
import { memberStatusMeta } from './collect-cards';
import { EntryDetailDialog } from './EntryDetailDialog';
import {
  personBlocks,
  projectBlocks,
  statusPages,
  statusTitle,
  type StatusBlock,
  type StatusLine,
  type StatusView,
} from './status-rows';
import { useWidePanel } from './useWidePanel';
import { useReportWeek, WeekNav } from './WeekNav';
import { useWeeklyLoad } from './weekly-context';
import '../welfare/welfare.css';
import './weekly-report.css';

const STATUS_HEIGHT = 590;
const SPRITE_SCALE = 2;
const FIRST_PAGE = 1;
const TABS: readonly TabItem<StatusView>[] = [
  { id: 'people', label: '사람별' },
  { id: 'projects', label: '프로젝트별' },
];

function BlockHead({ block }: { block: StatusBlock }) {
  const { member } = block;
  const title = member ? memberLabel(member) : block.title;
  return (
    <div className="weekly-status-who">
      {member && <CharacterSprite character={member.character} scale={SPRITE_SCALE} blink={false} />}
      <span className="weekly-row-text">
        <span className="weekly-row-name" title={title}>
          {title}
        </span>
        <span className="weekly-row-meta">{member ? memberStatusMeta(member) : block.note}</span>
      </span>
    </div>
  );
}

/** 현황: 팀원 모두가 이번 주(또는 지난 주)에 무엇을 하는지. 사람별·프로젝트별로 보고, 줄을 누르면 전체 내용을 본다. */
export function StatusScreen() {
  useWidePanel(STATUS_HEIGHT);
  const week = useReportWeek();
  const [view, setView] = useState<StatusView>('people');
  const [page, setPage] = useState(FIRST_PAGE);
  const [opened, setOpened] = useState<StatusLine | null>(null);
  const { data, loading, error, reload } = useWeeklyLoad(() => window.deeri.weeklyReport.status({ week: week.query }), week.weekStart);

  const members = data?.members ?? [];
  const pages = statusPages(view === 'people' ? personBlocks(members) : projectBlocks(members));
  const paged = paginate(pages, page, 1);
  const blocks = paged.items[0] ?? [];
  // 주나 보기를 바꾸면 첫 쪽부터 본다.
  const move = (weeks: -1 | 1): void => {
    week.move(weeks);
    setPage(FIRST_PAGE);
  };
  const changeView = (next: StatusView): void => {
    setView(next);
    setPage(FIRST_PAGE);
  };

  return (
    <div className="viewer" role="region" aria-label="현황">
      <div className="viewer-bar weekly-status-bar">
        <WeekNav week={{ ...week, move }} />
        <div className="weekly-status-tabs">
          <Tabs label="보기" tabs={TABS} value={view} onChange={changeView} />
        </div>
      </div>
      <div className="weekly-status" role="tabpanel" id={tabPanelId(view)} aria-labelledby={tabId(view)}>
        <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
          <ListHead title={statusTitle(members, view)}>
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="현황" />
          </ListHead>
          <ul className="weekly-status-list">
            {blocks.length === 0 && <li className="weekly-status-none">아직 적은 업무가 없습니다.</li>}
            {blocks.map((block) => (
              <li key={block.key} className="weekly-status-block">
                <BlockHead block={block} />
                <div className="weekly-status-lines">
                  {block.lines.length === 0 && <p className="weekly-status-none">아직 적은 업무가 없습니다.</p>}
                  {block.lines.map((line) => (
                    <button key={line.key} type="button" className="weekly-status-line" aria-haspopup="dialog" onClick={() => setOpened(line)}>
                      <span title={line.label}>{line.label}</span>
                      <span>{line.summary}</span>
                      <span>{line.status}</span>
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </LoadGuard>
      </div>
      {opened && (
        <EntryDetailDialog
          entry={opened.entry}
          title={`${opened.entry.projectName} · ${memberLabel(opened.member)}`}
          wide
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}
