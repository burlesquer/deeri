import { randomUUID } from 'node:crypto';
import {
  WEEKLY_REPORT_LIMITS,
  type WeeklyReportEntryDto,
  type WeeklyReportEntryRequest,
  type WeeklyReportImportRequest,
  type WeeklyReportMineDto,
  type WeeklyReportOverviewDto,
  type WeeklyReportPreviousDto,
  type WeeklyReportSignatureDto,
  type WeeklyReportSignRequest,
  type WeeklyReportStatusDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { sha256 } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { TeamRepository } from '../teams/repository.js';
import type { WeeklyReportAccess } from './access.js';
import type { EntryFields, EntryRecord, EntryRepository } from './entryRepository.js';
import type { WeeklyReportOptionsRepository, WeekOptions } from './optionsRepository.js';
import { iso, toEntryDto, toMemberDto, toWeekDto } from './presenter.js';
import { findByName } from './projectName.js';
import { readSnapshot, writeSnapshot } from './snapshot.js';
import type { WeeklyReportState, WeekState } from './state.js';
import { resolveWeek, weekEndOf } from './week.js';

/** 팀원의 주간보고: 업무 적기, 지난주 불러오기, 서명, 현황. 업무를 쓰는 요청은 모두 고친 뒤의 그 주 내 주간보고를 돌려준다. */
export interface WeeklyReportEntryService {
  overview(user: UserRecord): WeeklyReportOverviewDto;
  mine(user: UserRecord, week?: string): WeeklyReportMineDto;
  /** week를 생략하면 이번 주. 잠긴 주를 고치면 WEEKLY_REPORT_LOCKED */
  create(user: UserRecord, input: WeeklyReportEntryRequest, week?: string): WeeklyReportMineDto;
  update(user: UserRecord, id: string, input: WeeklyReportEntryRequest): WeeklyReportMineDto;
  remove(user: UserRecord, id: string): WeeklyReportMineDto;
  previous(user: UserRecord, week?: string): WeeklyReportPreviousDto;
  importPrevious(user: UserRecord, input: WeeklyReportImportRequest, week?: string): WeeklyReportMineDto;
  sign(user: UserRecord, input: WeeklyReportSignRequest, week?: string): WeeklyReportMineDto;
  signature(user: UserRecord, week?: string): WeeklyReportSignatureDto;
  status(user: UserRecord, week?: string): WeeklyReportStatusDto;
}

interface Deps {
  db: Db;
  access: WeeklyReportAccess;
  users: UserRepository;
  teams: TeamRepository;
  entries: EntryRepository;
  collections: CollectionRepository;
  options: WeeklyReportOptionsRepository;
  state: WeeklyReportState;
  clock: Clock;
}

type ProjectRef = Pick<EntryFields, 'projectId' | 'projectName'>;

/** 화면에 본 업무와 서명하는 순간의 업무가 같은지 가리는 지문 */
const fingerprintOf = (entries: readonly WeeklyReportEntryDto[]): string => sha256(JSON.stringify(entries.map(toEntryDto)));

/** 직접 쓴 이름이 목록에 있으면 그 프로젝트로 적는다. */
function byName(options: WeekOptions, name: string): ProjectRef {
  const listed = findByName(options, name);
  return listed ? { projectId: listed.id, projectName: listed.name } : { projectId: null, projectName: name };
}

/** current: 고치고 있는 업무. 그사이 목록에서 빠진 프로젝트라도 그대로 두고 글을 고칠 수 있다. */
function projectRefOf(options: WeekOptions, input: WeeklyReportEntryRequest, current: EntryRecord | null): ProjectRef {
  if (input.projectId === null) return byName(options, input.projectName);
  const listed = options.projects.find((project) => project.id === input.projectId);
  if (listed) return { projectId: listed.id, projectName: listed.name };
  if (current?.projectId === input.projectId) return { projectId: current.projectId, projectName: current.projectName };
  throw new AppError('VALIDATION', '목록에 없는 프로젝트입니다. 프로젝트를 다시 골라 주세요.');
}

const textFieldsOf = ({ now, next, status, progress, issue }: WeeklyReportEntryRequest): Omit<EntryFields, keyof ProjectRef> => ({
  now,
  next,
  status,
  progress,
  issue,
});

export function createWeeklyReportEntryService(deps: Deps): WeeklyReportEntryService {
  const { db, access, users, teams, entries, collections, options, state, clock } = deps;

  const managerNicknameOf = (teamId: string): string => {
    const team = teams.findById(teamId);
    return (team && users.findById(team.weeklyReportManagerUserId)?.nickname) ?? '';
  };

  const stateOf = (teamId: string, week?: string): WeekState => state.at(teamId, resolveWeek(clock(), week));

  const mineOf = (user: UserRecord, current: WeekState): WeeklyReportMineDto => {
    const { teamId, week } = current;
    const own = entries.listOf(teamId, week, user.id).map(toEntryDto);
    const { status, signedAt, askedAgain } = current.signOf(user.id);
    return {
      week: toWeekDto(current),
      managerNickname: managerNicknameOf(teamId),
      projects: options.at(teamId, week).projects.map(({ id, name }) => ({ id, name })),
      entries: own,
      fingerprint: fingerprintOf(own),
      status,
      signedAt: signedAt === null ? null : iso(signedAt),
      editable: current.canEdit(user.id),
      askedAgain,
      awaitedWeek: state.awaitedWeek(teamId, user.id),
    };
  };

  /**
   * 그 주의 업무를 고친다. 취합이 열려 있거나, 취합을 요청하지 않은 이번 주만 된다.
   * 확인하고 쓰는 것을 한 트랜잭션으로 묶고, 그 주 취합에 서명해 두었으면 내 서명만 푼다.
   */
  const change = (
    user: UserRecord,
    week: string | undefined,
    write: (current: WeekState) => void,
  ): WeeklyReportMineDto => {
    const { teamId } = access.member(user);
    const changed = inTransaction(db, () => {
      const current = stateOf(teamId, week);
      if (!current.canEdit(user.id)) throw new AppError('WEEKLY_REPORT_LOCKED');
      write(current);
      if (current.collection) collections.unsign(current.collection.record, user.id);
      return current.week;
    });
    return mineOf(user, state.at(teamId, changed));
  };

  /** 내가 적은 업무. 남의 것은 없는 것으로 답한다. 고칠 수 있는 주인지는 change가 확인한다. */
  const ownEntry = (user: UserRecord, id: string): EntryRecord => {
    const entry = entries.findById(id);
    if (!entry || entry.teamId !== access.member(user).teamId || entry.userId !== user.id) {
      throw new AppError('WEEKLY_REPORT_NOT_FOUND', '업무를 찾을 수 없습니다.');
    }
    return entry;
  };

  const add = (user: UserRecord, { teamId, week }: WeekState, added: readonly EntryFields[]): void => {
    const createdAt = clock();
    for (const fields of added) entries.insert({ ...fields, id: randomUUID(), teamId, userId: user.id, week, createdAt });
  };

  const previousOf = (user: UserRecord, { teamId, week }: WeekState): { week: string; entries: EntryRecord[] } | null => {
    const before = entries.latestWeekBefore(teamId, user.id, week);
    return before === null ? null : { week: before, entries: entries.listOf(teamId, before, user.id) };
  };

  return {
    overview(user) {
      const { teamId, weeklyReportManager } = access.member(user);
      return {
        isManager: weeklyReportManager,
        managerNickname: managerNicknameOf(teamId),
        badge: state.awaitedWeek(teamId, user.id) !== null,
      };
    },

    mine: (user, week) => mineOf(user, stateOf(access.member(user).teamId, week)),

    create: (user, input, week) =>
      change(user, week, (current) => {
        const listed = options.at(current.teamId, current.week);
        add(user, current, [{ ...projectRefOf(listed, input, null), ...textFieldsOf(input) }]);
      }),

    update(user, id, input) {
      const entry = ownEntry(user, id);
      return change(user, entry.week, (current) => {
        const listed = options.at(current.teamId, current.week);
        entries.update(id, { ...projectRefOf(listed, input, entry), ...textFieldsOf(input) });
      });
    },

    remove: (user, id) => change(user, ownEntry(user, id).week, () => entries.delete(id)),

    previous(user, week) {
      const found = previousOf(user, stateOf(access.member(user).teamId, week));
      if (!found) return { weekStart: null, weekEnd: null, entries: [] };
      return { weekStart: found.week, weekEnd: weekEndOf(found.week), entries: found.entries.map(toEntryDto) };
    },

    importPrevious: (user, input, week) =>
      change(user, week, (current) => {
        const before = previousOf(user, current)?.entries ?? [];
        const wanted = new Set(input.entryIds);
        // 고른 순서가 아니라 지난주에 적은 순서로 넣는다.
        const chosen = before.filter((entry) => wanted.has(entry.id));
        if (chosen.length !== wanted.size) throw new AppError('WEEKLY_REPORT_NOT_FOUND', '지난 업무를 찾을 수 없습니다.');
        const filled = chosen.filter((entry) => entry[input.source].trim() !== '');
        if (filled.length === 0) throw new AppError('VALIDATION', '고른 업무에 불러올 내용이 없습니다.');
        const listed = options.at(current.teamId, current.week);
        const refOf = (entry: EntryRecord): ProjectRef => {
          const same = listed.projects.find((project) => project.id === entry.projectId);
          return same ? { projectId: same.id, projectName: same.name } : byName(listed, entry.projectName);
        };
        add(
          user,
          current,
          filled.map((entry) => ({
            ...refOf(entry),
            now: entry[input.source],
            next: '',
            status: 'doing',
            progress: null,
            issue: '',
          })),
        );
      }),

    sign(user, input, week) {
      const { teamId } = access.member(user);
      const signed = inTransaction(db, () => {
        const current = stateOf(teamId, week);
        if (!current.collection || current.signOf(user.id).status !== 'pending') throw new AppError('WEEKLY_REPORT_CLOSED');
        const own = entries.listOf(teamId, current.week, user.id);
        if (fingerprintOf(own) !== input.fingerprint) throw new AppError('WEEKLY_REPORT_CHANGED');
        if (own.length === 0) throw new AppError('VALIDATION', '업무를 먼저 적어 주세요.');
        const content = writeSnapshot(own.map(toEntryDto));
        collections.sign(current.collection.record, user.id, { strokes: input.strokes, content }, clock());
        return current.week;
      });
      return mineOf(user, state.at(teamId, signed));
    },

    signature(user, week) {
      const current = stateOf(access.member(user).teamId, week);
      const signature = current.collection && collections.signature(current.collection.record, user.id);
      if (!signature?.strokes) throw new AppError('WEEKLY_REPORT_NOT_FOUND', '서명을 찾을 수 없습니다.');
      return {
        week: toWeekDto(current),
        signedAt: iso(signature.signedAt),
        strokes: signature.strokes,
        entries: readSnapshot(signature.content) ?? entries.listOf(current.teamId, current.week, user.id).map(toEntryDto),
      };
    },

    status(user, week) {
      const current = stateOf(access.member(user).teamId, week);
      const written = entries.listByWeek(current.teamId, current.week);
      return {
        week: toWeekDto(current),
        members: current.members.map((member) => {
          const own = written.filter((entry) => entry.userId === member.id).map(toEntryDto);
          return { ...toMemberDto(current, member, own.length), entries: own };
        }),
      };
    },
  };
}
