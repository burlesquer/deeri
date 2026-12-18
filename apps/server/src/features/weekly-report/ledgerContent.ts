import { joinEntryTexts, type WeeklyReportEntryDto, type WeeklyReportLedgerDto } from '@deeri/shared';
import { isEnded, type CollectionView } from '../collections/book.js';
import type { LedgerStore } from '../collections/ledgerStore.js';
import type { TeamRepository } from '../teams/repository.js';
import { compileProgress, isCompiled, isUsed, type CompileModel } from './compileModel.js';
import type { WeeklyReportCompileService } from './compileService.js';
import { buildDetailLedger, detailLedgerFileName, type DetailLedgerInput } from './detailLedger.js';
import type { EntryRepository } from './entryRepository.js';
import { buildFinalLedger, finalLedgerFileName, type FinalLedgerInput } from './finalLedger.js';
import { personNameOf, toEntryDto } from './presenter.js';
import type { WeeklyReportState, WeekState } from './state.js';

export interface DetailContent extends DetailLedgerInput {
  department: string;
  teamName: string;
  people: readonly { userId: string; name: string; entries: readonly WeeklyReportEntryDto[] }[];
}

/** 지금 그 주의 엑셀에 들어갈 내용 */
export interface WeeklyLedgerReader {
  /** 팀원이 쓴 그대로. 적은 업무가 없으면 null */
  detail(current: WeekState): DetailContent | null;
  /** 관리자가 정리한 글. 취합과 정리가 끝나지 않았으면 null */
  final(current: WeekState): FinalLedgerInput | null;
}

interface ReaderDeps {
  teams: Pick<TeamRepository, 'findById'>;
  entries: Pick<EntryRepository, 'listByWeek'>;
  compile: Pick<WeeklyReportCompileService, 'model'>;
}

export function createWeeklyLedgerReader({ teams, entries, compile }: ReaderDeps): WeeklyLedgerReader {
  return {
    detail({ teamId, week, members }) {
      const team = teams.findById(teamId);
      const written = entries.listByWeek(teamId, week);
      const people = members
        .map((member) => ({
          userId: member.id,
          name: personNameOf(member),
          entries: written.filter((entry) => entry.userId === member.id).map(toEntryDto),
        }))
        .filter((person) => person.entries.length > 0);
      return team && people.length > 0 ? { department: team.department, teamName: team.name, week, people } : null;
    },

    final(current) {
      const { teamId, week, collection } = current;
      const team = teams.findById(teamId);
      if (!team || !isEnded(collection) || entries.listByWeek(teamId, week).length === 0) return null;
      const model = compile.model(current);
      if (!isCompiled(compileProgress(model))) return null;
      return { week, title: team.department.trim() || team.name, ...finalContentOf(model) };
    },
  };
}

/** 최종 엑셀에 들어갈 것: 프로젝트가 있는 구분의 요약과, 프로젝트마다 사람별로 고친 글 */
function finalContentOf(model: CompileModel): Pick<FinalLedgerInput, 'kinds' | 'projects'> {
  const kindName = new Map(model.kinds.map((kind) => [kind.id, kind.name]));
  return {
    kinds: model.summaries
      .filter(isUsed)
      .map(({ kindId, draft }) => ({ name: kindName.get(kindId) ?? '', now: draft?.now ?? '', next: draft?.next ?? '' })),
    projects: model.projects.map(({ name, people }) => ({
      name,
      rows: people.map(({ personName, entries: written, draft }) => ({
        name: personName,
        ...(draft ?? joinEntryTexts(written)),
        // 진행상태는 팀원이 적은 그대로다.
        status: written[0]?.status ?? null,
        progress: written[0]?.progress ?? null,
      })),
    })),
  };
}

export async function toDetailLedgerDto(content: DetailContent): Promise<WeeklyReportLedgerDto> {
  const workbook = await buildDetailLedger(content);
  const team = { department: content.department, name: content.teamName };
  return { fileName: detailLedgerFileName(team, content.week), base64: workbook.toString('base64') };
}

export async function toFinalLedgerDto(content: FinalLedgerInput): Promise<WeeklyReportLedgerDto> {
  const workbook = await buildFinalLedger(content);
  return { fileName: finalLedgerFileName(content.week), base64: workbook.toString('base64') };
}

/**
 * 지난 취합의 최종 엑셀. 정리는 취합이 끝난 뒤에도 하므로 그 주의 가장 최근 취합은 지금의 글을 쓰고,
 * 같은 주를 새로 취합하면 그 직전의 글을 앞 취합에 남긴다.
 */
export interface FinalLedgers {
  of(view: CollectionView): FinalLedgerInput | null;
  /** 그 주의 새 취합을 시작하기 직전에 부른다. */
  keep(teamId: string, week: string): void;
}

interface FinalDeps {
  state: Pick<WeeklyReportState, 'at'>;
  reader: Pick<WeeklyLedgerReader, 'final'>;
  store: LedgerStore<FinalLedgerInput>;
  clock: () => number;
}

export function createFinalLedgers({ state, reader, store, clock }: FinalDeps): FinalLedgers {
  return {
    of({ record }) {
      const current = state.at(record.teamId, record.scope);
      return current.collection?.record.id === record.id ? reader.final(current) : store.read(record);
    },

    keep(teamId, week) {
      const current = state.at(teamId, week);
      if (!current.collection || current.collection.open) return;
      const content = reader.final(current);
      if (content) store.save(current.collection.record, content, clock());
    },
  };
}
