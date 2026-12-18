import type { WeeklyReportCompileDto, WeeklyReportCompileState } from '@deeri/shared';
import { useCallback, useState } from 'react';
import type { ClientError, Result } from '../../../../common/result';
import type { LoadState } from '../../../shared/hooks/useLoad';
import { isEdited, projectBase, summaryBase, UNDECIDED, type CompileTarget, type CompileText } from './compile-model';
import { useWeeklyRequest } from './weekly-context';

/** 지금 고르고 있는 항목의 저장된 글 */
interface Saved {
  text: CompileText;
  state: WeeklyReportCompileState;
  /** 이 글의 바탕이 된 글들의 지문 */
  source: string;
}

interface Edit {
  target: CompileTarget;
  text: CompileText;
  /** 고치기 시작할 때의 지문: 그사이 바탕 글이 바뀌었으면 서버가 「글이 바뀜」으로 남긴다. */
  source: string;
}

export const sameTarget = (a: CompileTarget, b: CompileTarget): boolean => a.tab === b.tab && a.id === b.id;

function savedOf(data: WeeklyReportCompileDto, target: CompileTarget): Saved | null {
  if (target.tab === 'project') {
    const project = data.projects.find((item) => item.key === target.id);
    return project ? { text: projectBase(project), state: project.state, source: project.source } : null;
  }
  const summary = target.id === UNDECIDED ? undefined : data.summaries.find((item) => item.kindId === target.id);
  return summary ? { text: summaryBase(data, target.id), state: summary.state, source: summary.source } : null;
}

function saveRequest(
  week: string,
  { target, text, source }: Edit,
  done: boolean,
): Promise<Result<WeeklyReportCompileDto>> {
  const { now, next, issue } = text;
  return target.tab === 'project'
    ? window.deeri.weeklyReport.saveProject({ week, key: target.id, now, next, issue, source, done })
    : window.deeri.weeklyReport.saveSummary({ week, kindId: target.id, now, next, source, done });
}

export interface CompileEdit {
  /** 글칸에 보일 글. 쓸 수 없는 항목이면 null */
  text: CompileText | null;
  dirty: boolean;
  busy: boolean;
  error: ClientError | null;
  change: (patch: Partial<CompileText>) => void;
  /** 고친 글이 있으면 저장한다(정리했던 것은 정리한 채로 둔다). 저장했거나 저장할 것이 없으면 최신 자료, 실패하면 null */
  flush: () => Promise<WeeklyReportCompileDto | null>;
  /** 정리 완료로 저장한다. */
  complete: () => Promise<WeeklyReportCompileDto | null>;
  /** 고친 글을 먼저 저장하고 다른 요청(업무 구분)을 보낸다. */
  send: (call: (week: string) => Promise<Result<WeeklyReportCompileDto>>) => Promise<WeeklyReportCompileDto | null>;
}

/** 정리 화면에서 고치고 있는 글 하나. 자리를 옮길 때마다 저장하므로 고치는 글은 언제나 하나뿐이다. */
export function useCompileEdit(
  data: WeeklyReportCompileDto,
  target: CompileTarget,
  setData: LoadState<WeeklyReportCompileDto>['setData'],
): CompileEdit {
  const [edit, setEdit] = useState<Edit | null>(null);
  const request = useWeeklyRequest();
  const { run } = request;
  const { weekStart } = data.week;

  const saved = savedOf(data, target);
  const own = edit && sameTarget(edit.target, target) ? edit : null;
  const dirty = own !== null && saved !== null && isEdited(saved.text, own.text);

  const change = (patch: Partial<CompileText>): void => {
    if (!saved) return;
    setEdit({ target, source: own?.source ?? saved.source, text: { ...(own?.text ?? saved.text), ...patch } });
  };

  const apply = useCallback(
    async (call: () => Promise<Result<WeeklyReportCompileDto>>): Promise<WeeklyReportCompileDto | null> => {
      const updated = await run(call);
      if (!updated) return null;
      setData(updated);
      return updated;
    },
    [run, setData],
  );

  /** 저장하는 동안 글칸은 잠겨 있다(busy): 저장이 끝나면 고치던 글을 비워도 잃는 것이 없다. */
  const save = async (next: Edit, done: boolean): Promise<WeeklyReportCompileDto | null> => {
    const updated = await apply(() => saveRequest(weekStart, next, done));
    if (updated) setEdit(null);
    return updated;
  };

  const flush = async (): Promise<WeeklyReportCompileDto | null> =>
    own && dirty ? save(own, saved?.state === 'done') : data;

  return {
    text: own?.text ?? saved?.text ?? null,
    dirty,
    busy: request.busy,
    error: request.error,
    change,
    flush,
    complete: async () => (saved ? save({ target, source: own?.source ?? saved.source, text: own?.text ?? saved.text }, true) : data),
    send: async (call) => ((await flush()) ? apply(() => call(weekStart)) : null),
  };
}
