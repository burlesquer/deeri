import { DEFAULT_AUTO_COLLECTION, type AutoCollectionDto, type AutoCollectionPersonDto, type AutoCollectionSettings } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { AutoRecord, AutoRepository } from './autoRepository.js';
import { deadlineAt, nextSendAt } from './autoSchedule.js';

/** 자동으로 보내는 요청 하나. userIds가 null이면 그때 보낼 수 있는 모두 */
export interface AutoRequest {
  userIds: readonly string[] | null;
  deadline: number;
}

export interface AutoLogger {
  warn(fields: object, message: string): void;
}

/** 자동 취합 요청: 설정을 읽고 고치고, 때가 되면 보낸다. 기능마다 하나씩 만든다. */
export interface AutoCollection {
  get(teamId: string, people: AutoCollectionPersonDto[]): AutoCollectionDto;
  save(teamId: string, input: AutoCollectionSettings, people: AutoCollectionPersonDto[]): AutoCollectionDto;
  /** 자동 요청이 켜져 있으면 직접 요청할 수 없다. */
  assertOff(teamId: string): void;
  /** 보낼 때가 된 팀에 요청을 보낸다. 타이머와 테스트가 부른다. */
  runDue(): void;
}

interface Deps {
  autos: AutoRepository;
  /** 그 팀에 지금 취합을 요청한다. 보낼 수 없으면 던진다(그 회차는 건너뛴다). */
  fire(teamId: string, request: AutoRequest): void;
  clock: Clock;
  log: AutoLogger;
  /** 로그에 남길 기능 이름 */
  feature: string;
}

const toDto = ({ teamId: _teamId, nextAt, ...settings }: AutoRecord, people: AutoCollectionPersonDto[]): AutoCollectionDto => ({
  ...settings,
  nextAt: nextAt === null ? null : new Date(nextAt).toISOString(),
  people,
});

/** 보낼 때를 이만큼 넘기도록 못 보냈으면(서버가 꺼져 있었다) 그 회차는 건너뛴다: 며칠 늦은 요청을 보내지 않는다. */
export const AUTO_SEND_GRACE_MS = 60 * 60 * 1000;

const sameSendRule = (a: AutoCollectionSettings, b: AutoCollectionSettings): boolean =>
  a.cycle === b.cycle && a.weekday === b.weekday && a.monthDay === b.monthDay && a.date === b.date && a.time === b.time;

export function createAutoCollection({ autos, fire, clock, log, feature }: Deps): AutoCollection {
  const recordOf = (teamId: string): AutoRecord => autos.find(teamId) ?? { ...DEFAULT_AUTO_COLLECTION, teamId, nextAt: null };

  const skipped = (record: AutoRecord, reason: string): void => log.warn({ feature, teamId: record.teamId, reason }, 'auto collection skipped');

  /** sentAt: 보내기로 한 때. 조금 늦게 보내도 기한은 정한 때부터 센다. */
  const send = (record: AutoRecord, sentAt: number): void => {
    try {
      fire(record.teamId, { userIds: record.userIds, deadline: deadlineAt(record, sentAt) });
    } catch (error: unknown) {
      // 보낼 사람이 없거나(복후비: 캡처) 다른 취합이 진행 중이면 그 회차만 건너뛴다.
      skipped(record, error instanceof Error ? error.message : String(error));
    }
  };

  return {
    get: (teamId, people) => toDto(recordOf(teamId), people),

    save(teamId, input, people) {
      const before = recordOf(teamId);
      // 보내는 때를 그대로 둔 저장(사람·기한만 고쳤다)은 잡혀 있던 때를 지킨다: 막 보내려던 회차를 다음으로 미루지 않는다.
      const kept = before.enabled && before.nextAt !== null && sameSendRule(before, input) ? before.nextAt : null;
      const nextAt = input.enabled ? (kept ?? nextSendAt(input, clock())) : null;
      if (input.enabled && nextAt === null) throw new AppError('VALIDATION', '보내는 날은 지금보다 뒤여야 합니다.');
      const record = { ...input, teamId, nextAt };
      autos.save(record);
      return toDto(record, people);
    },

    assertOff(teamId) {
      if (!recordOf(teamId).enabled) return;
      throw new AppError('VALIDATION', '자동 요청이 켜져 있습니다. 관리자 설정에서 끈 뒤에 요청해 주세요.');
    },

    runDue() {
      const now = clock();
      for (const record of autos.due(now)) {
        // 보내다 실패해도 다음 때로 넘긴다: 같은 요청을 20초마다 되풀이하지 않는다.
        autos.advance(record.teamId, record.cycle === 'once' ? null : nextSendAt(record, now));
        const sentAt = record.nextAt ?? now;
        if (now - sentAt > AUTO_SEND_GRACE_MS) skipped(record, 'missed');
        else send(record, sentAt);
      }
    },
  };
}
