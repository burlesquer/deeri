import type { WeeklyReportEntryDto, WeeklyReportMemberDto, WeeklyReportWeekDto } from '@deeri/shared';
import type { UserRecord } from '../auth/userRepository.js';
import { toCollectionDto } from '../collections/book.js';
import type { WeekState } from './state.js';
import { weekEndOf } from './week.js';

export const iso = (epochMs: number): string => new Date(epochMs).toISOString();

export function toWeekDto(state: WeekState): WeeklyReportWeekDto {
  return {
    weekStart: state.week,
    weekEnd: weekEndOf(state.week),
    isCurrent: state.isCurrent,
    collection: state.collection === null ? null : toCollectionDto(state.collection),
    defaultDeadline: iso(state.defaultDeadline),
  };
}

export function toEntryDto(entry: WeeklyReportEntryDto): WeeklyReportEntryDto {
  const { id, projectId, projectName, now, next, status, progress, issue } = entry;
  return { id, projectId, projectName, now, next, status, progress, issue };
}

export function toMemberDto(state: WeekState, member: UserRecord, entryCount: number): WeeklyReportMemberDto {
  const { status, signedAt, askedAgain } = state.signOf(member.id);
  return {
    userId: member.id,
    nickname: member.nickname,
    name: member.name,
    character: member.character,
    status,
    signedAt: signedAt === null ? null : iso(signedAt),
    askedAgain,
    entryCount,
    left: state.isLeft(member.id),
  };
}

/** 엑셀의 이름·담당자 칸: 실명, 없으면 닉네임 */
export const personNameOf = (user: Pick<UserRecord, 'name' | 'nickname'>): string => user.name ?? user.nickname;
