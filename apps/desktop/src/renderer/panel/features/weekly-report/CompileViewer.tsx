import type { WeeklyReportCompileDto, WeeklyReportCompilePersonDto, WeeklyReportCompileProjectDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePanelHidden } from '../../../shared/hooks/usePanelVisibility';
import type { LoadState } from '../../../shared/hooks/useLoad';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { shouldFormTakeEscape } from '../../../shared/ui/discard-guard';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import { useViewerEscape } from '../assets/useViewerEscape';
import { LoadGuard } from '../welfare/parts';
import {
  navOf,
  nextTarget,
  previousTarget,
  projectQuotes,
  projectsIn,
  resolveTarget,
  summaryQuotes,
  tabProgress,
  UNDECIDED,
  UNDECIDED_LABEL,
  type CompileTab,
  type CompileTarget,
} from './compile-model';
import { CompileEditorPane } from './CompileEditorPane';
import { QuotePane } from './QuotePane';
import type { TextBox } from './text-pages';
import { useCompileEdit, type CompileEdit } from './useCompileEdit';
import { useWidePanel } from './useWidePanel';
import { weekLabel } from './week';
import { useWeeklyLoad } from './weekly-context';
import '../welfare/welfare.css';
import './weekly-report.css';

const COMPILE_HEIGHT = 760;
const TABS: readonly TabItem<CompileTab>[] = [
  { id: 'project', label: '1. 프로젝트별 정리' },
  { id: 'kind', label: '2. 통합 정리' },
];
const PROJECT_ROWS = { now: 14, next: 7 };
const KIND_ROWS = { now: 15, next: 9 };
const DONE_LABEL = '정리 완료';
const NO_PROJECTS_NOTE = '이 구분에 들어온 프로젝트가 없습니다.\n내용이 없는 구분은 통합 시트에서 빠집니다.';
const NO_KINDS_NOTE = '아직 업무 구분이 없습니다.\n관리자 설정의 「업무 구분」에서 추가하면 여기서 고를 수 있습니다. 모두 정해야 최종 엑셀을 받을 수 있습니다.';
const UNDECIDED_NOTE = '업무 구분을 정하지 않은 프로젝트입니다.\n가운데 글의 오른쪽 위에서 구분을 골라 주세요. 모두 정해야 최종 엑셀을 받을 수 있습니다.';

/** 처음 열 때 고르는 것: 아직 정리하지 않은 첫 항목(프로젝트, 구분 미정, 통합 요약 순). 모두 정리했으면 첫 프로젝트. 사람은 resolveTarget이 고른다. */
function firstTarget(data: WeeklyReportCompileDto): CompileTarget {
  const project = data.projects.find((item) => item.state !== 'done');
  if (project) return { tab: 'project', id: project.key, person: null };
  if (data.projects.some((item) => item.kindId === null)) return { tab: 'kind', id: UNDECIDED, person: null };
  const summary = data.summaries.find((item) => item.projectKeys.length > 0 && item.state !== 'done');
  return summary ? { tab: 'kind', id: summary.kindId, person: null } : { tab: 'project', id: data.projects[0]?.key ?? '', person: null };
}

interface PaneProps {
  data: WeeklyReportCompileDto;
  edit: CompileEdit;
  onPrevious: (() => void) | null;
  /** 저장하지 않고 다음으로 (요약을 쓸 것이 없는 구분) */
  onSkip: (() => void) | null;
  onComplete: () => void;
}

interface ProjectPanesProps extends PaneProps {
  project: WeeklyReportCompileProjectDto;
  /** 지금 글을 고치고 있는 사람 */
  person: WeeklyReportCompilePersonDto | undefined;
  onPerson: (userId: string) => void;
}

/**
 * 1. 프로젝트별 정리: 가운데에서 팀원을 고르면, 그 사람이 쓴 글을 오른쪽에서 고친다. 고친 글이 프로젝트 시트에 그 사람의 줄로 들어간다.
 * 직접 입력한 프로젝트도 똑같이 따로 정리한다.
 */
function ProjectPanes({ project, person, edit, onPrevious, onComplete, onPerson }: ProjectPanesProps) {
  const pagesFor = useCallback((box: TextBox) => projectQuotes(project, box), [project]);
  return (
    <>
      <QuotePane
        pagesFor={pagesFor}
        emptyText="팀원이 쓴 글이 없습니다."
        pickLabel="글쓴이"
        group={person?.userId ?? null}
        onGroup={onPerson}
        disabled={edit.busy}
      />
      <CompileEditorPane
        edit={edit}
        sheet={`「${project.name}」 시트 · ${person?.nickname ?? ''}`}
        rows={PROJECT_ROWS}
        hasIssue
        note={null}
        onPrevious={onPrevious}
        onNext={onComplete}
        nextLabel={DONE_LABEL}
      />
    </>
  );
}

/** 2. 통합 정리: 팀원이 쓴 글(프로젝트를 하나씩 골라서)을 보고 업무 구분마다 요약을 빈칸에서 쓴다. 프로젝트의 구분은 여기 글 상자에서만 정한다. */
function KindPanes({ data, edit, kindId, onPrevious, onSkip, onComplete }: PaneProps & { kindId: string }) {
  const pagesFor = useCallback((box: TextBox) => summaryQuotes(data, kindId, box), [data, kindId]);
  const undecided = kindId === UNDECIDED;
  const empty = projectsIn(data, kindId).length === 0;
  const noKinds = data.kinds.length === 0;
  const note = noKinds ? NO_KINDS_NOTE : undecided ? UNDECIDED_NOTE : empty ? NO_PROJECTS_NOTE : null;
  const name = undecided ? UNDECIDED_LABEL : (data.kinds.find((kind) => kind.id === kindId)?.name ?? '');
  return (
    <>
      <QuotePane
        pagesFor={pagesFor}
        emptyText="이 구분에 들어온 프로젝트가 없습니다."
        pickLabel="프로젝트"
        headSide={({ projectKey }) => (
          <select
            className="field-input field-select weekly-kind-select"
            aria-label="업무 구분"
            value={undecided ? '' : kindId}
            disabled={edit.busy || noKinds}
            onChange={(event) => {
              const next = event.target.value;
              if (projectKey === null) return;
              void edit.send((week) => window.deeri.weeklyReport.setKind({ week, key: projectKey, kindId: next }));
            }}
          >
            {undecided && (
              <option value="" disabled>
                {UNDECIDED_LABEL}
              </option>
            )}
            {data.kinds.map((kind) => (
              <option key={kind.id} value={kind.id}>
                {kind.name}
              </option>
            ))}
          </select>
        )}
      />
      <CompileEditorPane
        edit={edit}
        sheet={`통합 시트 「${name}」`}
        rows={KIND_ROWS}
        hasIssue={false}
        note={note}
        onPrevious={onPrevious}
        onNext={note === null ? onComplete : onSkip}
        nextLabel={note !== null ? '다음' : DONE_LABEL}
      />
    </>
  );
}

/** 화면만 닫는 Esc. 한글을 조합하는 중이거나 확인 창이 떠 있으면 그쪽이 받는다. */
function useEscape(onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const { key, defaultPrevented, isComposing } = event;
      const modalOpen = document.querySelector('dialog[open]') !== null;
      if (!shouldFormTakeEscape({ key, defaultPrevented, isComposing, modalOpen })) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

interface WorkbenchProps {
  data: WeeklyReportCompileDto;
  setData: LoadState<WeeklyReportCompileDto>['setData'];
  onClose: () => void;
}

function Workbench({ data, setData, onClose }: WorkbenchProps) {
  const [wanted, setWanted] = useState<CompileTarget>(() => firstTarget(data));
  const [giveUp, setGiveUp] = useState(false);
  // 고른 항목이 사라졌으면(구분 미정이 모두 정해졌다) 그 탭의 첫 항목으로 돌아간다.
  const target = resolveTarget(data, wanted);
  const edit = useCompileEdit(data, target, setData);
  const items = navOf(data, target.tab);
  const project = target.tab === 'project' ? data.projects.find((item) => item.key === target.id) : undefined;
  const person = project?.people.find((item) => item.userId === target.person);

  // 패널을 닫아도 쓰던 글은 화면에 남지만, 앱이 꺼질 수도 있으니 저장해 둔다.
  usePanelHidden(() => void edit.flush());

  const go = async (next: CompileTarget | null): Promise<void> => {
    if (next && (await edit.flush())) setWanted(next);
  };
  const requestClose = async (): Promise<void> => {
    if (edit.busy) return;
    if (await edit.flush()) onClose();
    else setGiveUp(true);
  };
  useEscape(() => void requestClose());

  const complete = async (): Promise<void> => {
    const updated = await edit.complete();
    if (!updated) return;
    const next = nextTarget(updated, target);
    if (!next) onClose();
    // 다음 프로젝트로 넘어가면 그 프로젝트의 아직 정리하지 않은 사람부터 본다.
    else setWanted(next.id === target.id ? next : { ...next, person: null });
  };

  const previous = previousTarget(data, target);
  const next = nextTarget(data, target);
  const pane: PaneProps = {
    data,
    edit,
    onPrevious: previous && (() => void go(previous)),
    onSkip: next && (() => void go(next)),
    onComplete: () => void complete(),
  };

  return (
    <>
      <div className="viewer-bar">
        <p className="viewer-state weekly-prewrap" role="status">
          {`${weekLabel(data.week.weekStart)}\n${tabProgress(data, target.tab)}`}
        </p>
        <div className="weekly-compile-tabs">
          <Tabs
            label="정리 순서"
            tabs={TABS}
            value={target.tab}
            onChange={(tab) => void go({ tab, id: navOf(data, tab)[0]?.id ?? '', person: null })}
          />
        </div>
        <CloseButton onClick={() => void requestClose()} disabled={edit.busy} autoFocus />
      </div>
      <div className="weekly-compile" role="tabpanel" id={tabPanelId(target.tab)} aria-labelledby={tabId(target.tab)}>
        <nav className="weekly-compile-nav" aria-label={target.tab === 'project' ? '프로젝트' : '업무 구분'}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="weekly-compile-item"
              aria-current={item.id === target.id || undefined}
              disabled={edit.busy}
              onClick={() => void go({ tab: target.tab, id: item.id, person: null })}
            >
              <span className="weekly-row-name">{item.name}</span>
              <span className="weekly-row-meta">{item.meta}</span>
            </button>
          ))}
        </nav>
        {project && (
          <ProjectPanes
            key={`project:${project.key}`}
            {...pane}
            project={project}
            person={person}
            onPerson={(userId) => void go({ tab: 'project', id: project.key, person: userId })}
          />
        )}
        {target.tab === 'kind' && <KindPanes key={`kind:${target.id}`} {...pane} kindId={target.id} />}
      </div>
      <ConfirmDialog
        open={giveUp}
        title="저장하지 못했습니다"
        message="마지막으로 고친 글을 저장하지 못했습니다. 버리고 닫을까요?"
        confirmLabel="버리고 닫기"
        cancelLabel="계속 쓰기"
        error={edit.error?.message}
        onConfirm={onClose}
        onCancel={() => setGiveUp(false)}
      />
    </>
  );
}

export interface CompileViewerProps {
  weekStart: string;
  /** 서버에 보낼 주. 이번 주면 undefined */
  week: string | undefined;
  onClose: () => void;
}

/** 최종 엑셀 정리 (주간보고서 관리자): 프로젝트마다 팀원의 글을 한 사람씩 고친 뒤, 업무 구분별로 요약을 쓴다. */
export function CompileViewer({ weekStart, week, onClose }: CompileViewerProps) {
  useWidePanel(COMPILE_HEIGHT);
  const { data, loading, error, reload, setData } = useWeeklyLoad(() => window.deeri.weeklyReport.compile({ week }), weekStart);
  // 불러오는 동안과 불러오지 못했을 때의 Esc. 정리를 시작하면 쓰던 글을 저장하고 닫는 Workbench의 것이 받는다.
  useViewerEscape(onClose, data !== null);

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="최종 엑셀 정리">
      {data === null && (
        <div className="viewer-bar">
          <p className="viewer-state">{weekLabel(weekStart)}</p>
          <CloseButton onClick={onClose} autoFocus />
        </div>
      )}
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && <Workbench data={data} setData={setData} onClose={onClose} />}
      </LoadGuard>
    </div>
  );
}
