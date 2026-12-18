import type {
  WeeklyReportLedgerDto,
  WeeklyReportMemberDetailDto,
  WeeklyReportTeamDto,
} from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import { isEnded } from '../collections/book.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { WeeklyReportAccess } from './access.js';
import { compileProgress, isCompiled } from './compileModel.js';
import type { WeeklyReportCompileService } from './compileService.js';
import type { EntryRepository } from './entryRepository.js';
import { toDetailLedgerDto, toFinalLedgerDto, type WeeklyLedgerReader } from './ledgerContent.js';
import { toEntryDto, toMemberDto, toWeekDto } from './presenter.js';
import type { WeeklyReportState, WeekState } from './state.js';
import { resolveWeek } from './week.js';

/** 주간보고서 관리자의 취합 화면: 팀 전체 보기와 엑셀. 요청·회수는 collectionService에 있다. */
export interface WeeklyReportCollectService {
  /** 그 주의 취합 화면 */
  teamOf(current: WeekState): WeeklyReportTeamDto;
  team(manager: UserRecord, week?: string): WeeklyReportTeamDto;
  member(manager: UserRecord, query: { week?: string | undefined; userId: string }): WeeklyReportMemberDetailDto;
  /** 팀원이 쓴 그대로의 개인별 엑셀. 취합이 끝나지 않았거나 적은 업무가 없으면 WEEKLY_REPORT_LEDGER_NOT_READY */
  detailLedger(manager: UserRecord, week?: string): Promise<WeeklyReportLedgerDto>;
  /** 관리자가 정리한 최종 엑셀. 정리까지 끝나지 않았으면 WEEKLY_REPORT_LEDGER_NOT_READY */
  finalLedger(manager: UserRecord, week?: string): Promise<WeeklyReportLedgerDto>;
}

interface Deps {
  access: WeeklyReportAccess;
  entries: EntryRepository;
  collections: Pick<CollectionRepository, 'signature'>;
  compile: Pick<WeeklyReportCompileService, 'model'>;
  ledgers: WeeklyLedgerReader;
  state: WeeklyReportState;
  clock: Clock;
}

export function createWeeklyReportCollectService(deps: Deps): WeeklyReportCollectService {
  const { access, entries, collections, compile, ledgers, state, clock } = deps;

  const stateOf = (teamId: string, week?: string): WeekState => state.at(teamId, resolveWeek(clock(), week));

  const teamOf = (current: WeekState): WeeklyReportTeamDto => {
    const { teamId, week, members } = current;
    const written = entries.listByWeek(teamId, week);
    const progress = compileProgress(compile.model(current));
    const detailReady = written.length > 0 && isEnded(current.collection);
    return {
      week: toWeekDto(current),
      members: members.map((member) =>
        toMemberDto(current, member, written.filter((entry) => entry.userId === member.id).length),
      ),
      compile: progress,
      detailReady,
      finalReady: detailReady && isCompiled(progress),
      activeWeek: state.activeWeek(teamId),
    };
  };

  return {
    teamOf,

    team: (manager, week) => teamOf(stateOf(access.manager(manager).teamId, week)),

    member(manager, { week, userId }) {
      const current = stateOf(access.manager(manager).teamId, week);
      const member = current.members.find((item) => item.id === userId);
      if (!member) {
        throw new AppError('WEEKLY_REPORT_NOT_FOUND', '팀원을 찾을 수 없습니다.');
      }
      const own = entries.listOf(current.teamId, current.week, userId).map(toEntryDto);
      return {
        week: toWeekDto(current),
        member: toMemberDto(current, member, own.length),
        entries: own,
        strokes: (current.collection && collections.signature(current.collection.record, userId))?.strokes ?? null,
      };
    },

    async detailLedger(manager, week) {
      const current = stateOf(access.manager(manager).teamId, week);
      const content = isEnded(current.collection) ? ledgers.detail(current) : null;
      if (!content) throw new AppError('WEEKLY_REPORT_LEDGER_NOT_READY');
      return toDetailLedgerDto(content);
    },

    async finalLedger(manager, week) {
      const content = ledgers.final(stateOf(access.manager(manager).teamId, week));
      if (!content) throw new AppError('WEEKLY_REPORT_LEDGER_NOT_READY');
      return toFinalLedgerDto(content);
    },
  };
}
