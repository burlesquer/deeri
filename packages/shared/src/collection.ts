import { z } from 'zod';
import type { Character } from './character.js';

/**
 * 취합: 관리자가 팀원에게 서명을 받는 일 하나. 주간보고서·자산·복후비가 같은 규칙을 쓴다.
 *
 * - 요청: 사람을 골라 보낸다. 고른 사람만 대상이 되고 DM을 받는다. 복후비는 그 달의 캡처가 있는 사람만 고를 수 있다.
 * - 열려 있는 동안(open: 기한 전이고 회수하지 않았다. 모두 서명했어도)의 요청은 같은 취합에 더해진다: 서명한 사람은 서명을 지우고
 *   다시 서명하고, 대상이 아니던 사람은 대상이 된다. 고르지 않은 사람은 그대로다. 기한은 취합에 하나뿐이라 모두에게 바뀐다.
 *   이때 화면은 그 취합의 id를 replaces로 보내야 한다(아니면 COLLECTION_ACTIVE).
 * - 기한이 지나면 닫힌다. 서명하지 않은 사람은 자동 서명(deemed)으로 치고, 그 뒤의 요청은 새 취합이 된다.
 * - 진행 중(active) = 열려 있고 서명하지 않은 사람이 있다. 모두 서명하거나 기한이 지나면 끝난다(ended).
 * - 복후비는 한 번에 한 달, 주간보고서는 한 번에 한 주만 취합한다: 다른 달(주)의 취합이 진행 중이면 새 취합을 시작할 수 없다(COLLECTION_ACTIVE).
 *   열려 있는 취합에 더하는 요청은 된다.
 * - 열려 있는 동안에는 서명한 내용을 고칠 수 있고, 고친 사람의 서명만 풀린다. 닫힌 취합은 아무것도 바뀌지 않는다.
 * - 기한 변경: 열려 있는 취합만(아니면 COLLECTION_CLOSED). 받은 서명은 그대로이고 서명하지 않은 사람에게만 DM이 간다.
 * - 엑셀은 가장 최근 취합이 끝난(ended) 뒤에만 받는다. 요청하기 전이나 진행 중에는 받을 수 없다.
 * - 취합이 끝나면 그때의 엑셀 내용을 남긴다. 지난 취합의 엑셀(GET .../collections/:id/ledger/:kind)은 그것으로 만든다.
 *   남은 것이 없으면 COLLECTION_LEDGER_MISSING. 끝난 뒤 같은 취합에서 다시 서명을 받으면 버리고, 다시 끝날 때 새로 남긴다.
 * - 회수(recalled): 진행 중인 취합만. 그 취합의 서명은 지워진다. 지난 취합의 서명은 남는다.
 * - 팀을 나간 사람의 서명은 남는다(left). 서명하지 않고 나간 사람은 진행 중인 취합의 대상에서 빠진다.
 * - 범위(scope): 주간보고서는 주(월요일 날짜), 복후비는 달('YYYY-MM'), 자산은 빈 문자열. 취합은 범위마다 따로 이어진다.
 */
export const COLLECTION_LIMITS = {
  /** 기한을 정하지 않고 요청했을 때(자산·복후비) 서명할 수 있는 시간 */
  defaultWindowHours: 60,
  /** 기한은 지금부터 이 날 수 안이어야 한다 */
  deadlineDaysMax: 31,
} as const;

const reference = z.string().min(1).max(200);
const deadlineSchema = z.string().datetime({ offset: true, message: '서명 기한을 다시 골라 주세요.' });

/**
 * 취합 요청. userIds: 서명을 요청할 사람(생략하면 모두). deadline(ISO)을 생략하면 열려 있는 취합은 그 기한 그대로,
 * 새 취합은 기능마다 정한 기본 기한. replaces: 화면이 보고 있던 열려 있는 취합. 없으면 null
 * resign: 고른 사람 가운데 화면에 이미 서명한 것으로 보인 사람. 이 사람의 서명만 지운다: 창을 열어 둔 사이 막 서명한 사람은
 * 그대로 둔다. 생략하면 고른 사람 모두 다시 서명한다.
 */
export const collectionRequestSchema = z.object({
  userIds: z.array(reference).min(1, '서명을 요청할 사람을 골라 주세요.').max(500).optional(),
  deadline: deadlineSchema.optional(),
  replaces: reference.nullable().default(null),
  resign: z.array(reference).max(500).optional(),
});
export type CollectionRequest = z.infer<typeof collectionRequestSchema>;

export const collectionDeadlineSchema = z.object({ deadline: deadlineSchema });
export type CollectionDeadlineRequest = z.infer<typeof collectionDeadlineSchema>;

/**
 * 자동 취합 요청: 정한 때마다 서버가 취합을 요청한다. 켜져 있는 동안 관리자는 직접 요청할 수 없다.
 *
 * - cycle: weekly(매주 weekday), monthly(매월 monthDay), once(date 하루. 보내고 나면 꺼진다)
 * - 요청하는 범위는 직접 요청할 때와 같다: 주간보고서는 보내는 때의 주, 복후비는 보내는 때의 지난달, 자산은 그때의 목록.
 * - userIds가 null이면 모두(그때의 팀원. 새로 들어온 사람도). 복후비는 그때 캡처가 있는 사람에게만 보낸다.
 * - 서명 기한은 보낸 날에서 deadlineDays일 뒤의 deadlineTime. 열려 있는 취합이 있으면 그 취합에 더한다(받은 서명은 그대로).
 * - 시각은 모두 한국 시간('HH:MM'), 날짜는 'YYYY-MM-DD'.
 */
export const AUTO_COLLECTION_LIMITS = {
  /** 서명 기한은 보낸 날에서 이 날 수 안 */
  deadlineDaysMax: 3,
  /** 매월 보내는 날은 모든 달에 있는 날까지만 */
  monthDayMax: 28,
} as const;

export const AUTO_COLLECTION_CYCLES = ['weekly', 'monthly', 'once'] as const;
export type AutoCollectionCycle = (typeof AUTO_COLLECTION_CYCLES)[number];

const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '시간을 다시 골라 주세요.');
const calendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜를 다시 골라 주세요.');

export const autoCollectionSchema = z
  .object({
    enabled: z.boolean(),
    cycle: z.enum(AUTO_COLLECTION_CYCLES),
    /** 0(일) ~ 6(토) */
    weekday: z.number().int().min(0).max(6),
    monthDay: z.number().int().min(1).max(AUTO_COLLECTION_LIMITS.monthDayMax),
    date: calendarDateSchema.nullable(),
    time: clockTimeSchema,
    deadlineDays: z.number().int().min(0).max(AUTO_COLLECTION_LIMITS.deadlineDaysMax),
    deadlineTime: clockTimeSchema,
    userIds: z.array(reference).min(1, '서명을 요청할 사람을 골라 주세요.').max(500).nullable(),
  })
  .superRefine((value, context) => {
    if (!value.enabled) return;
    if (value.cycle === 'once' && value.date === null) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['date'], message: '보내는 날을 골라 주세요.' });
    }
    if (value.deadlineDays === 0 && value.deadlineTime <= value.time) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['deadlineTime'], message: '서명 기한은 보내는 때보다 뒤여야 합니다.' });
    }
  });
export type AutoCollectionSettings = z.infer<typeof autoCollectionSchema>;

/** 고를 수 있는 사람. noCapture: 지금은 캡처가 없다(복후비). 보낼 때 캡처가 있으면 보낸다. */
export interface AutoCollectionPersonDto {
  userId: string;
  nickname: string;
  name: string | null;
  noCapture?: boolean;
}

/** nextAt: 다음에 보내는 때(ISO). 꺼져 있으면 null */
export interface AutoCollectionDto extends AutoCollectionSettings {
  nextAt: string | null;
  people: AutoCollectionPersonDto[];
}

/** 한 번도 정하지 않은 팀의 값 */
export const DEFAULT_AUTO_COLLECTION: AutoCollectionSettings = {
  enabled: false,
  cycle: 'weekly',
  weekday: 5,
  monthDay: 1,
  date: null,
  time: '10:00',
  deadlineDays: 0,
  deadlineTime: '17:00',
  userIds: null,
};

/** active: 진행 중 / ended: 끝남 / recalled: 회수됨 */
export type CollectionState = 'active' | 'ended' | 'recalled';

/** pending: 서명 전(기한 안) / signed: 서명 완료 / deemed: 서명하지 않은 채 기한이 지났다(자동 서명) */
export type CollectionSignStatus = 'pending' | 'signed' | 'deemed';

export interface CollectionDto {
  id: string;
  scope: string;
  requestedAt: string;
  deadline: string;
  state: CollectionState;
  /** 기한 전이고 회수하지 않았다. 모두 서명했어도 참이다. 이때의 요청은 이 취합에 더해진다. */
  open: boolean;
  /** 대상 수 / 서명한 수 */
  total: number;
  signed: number;
}

/** 취합 목록. 최근 것부터. 회수된 것도 있다 */
export interface CollectionListDto {
  collections: CollectionDto[];
}

export interface CollectionMemberDto {
  userId: string;
  nickname: string;
  /** 이름(실명). 없으면 null */
  name: string | null;
  character: Character;
  status: CollectionSignStatus;
  signedAt: string | null;
  /** 지금은 그 팀에 없다 */
  left: boolean;
}

/** main: 장부·관리대장·개인별 엑셀 / final: 주간보고서의 최종 엑셀(마지막으로 정리한 글) */
export const COLLECTION_LEDGER_KINDS = ['main', 'final'] as const;
export const collectionLedgerKindSchema = z.enum(COLLECTION_LEDGER_KINDS);
export type CollectionLedgerKind = z.infer<typeof collectionLedgerKindSchema>;

/** 취합 하나와 그때의 대상. ledgers: 지금 받을 수 있는 그때의 엑셀 */
export interface CollectionDetailDto {
  collection: CollectionDto;
  members: CollectionMemberDto[];
  ledgers: CollectionLedgerKind[];
}

/** 지난 취합의 엑셀 */
export interface CollectionLedgerDto {
  fileName: string;
  base64: string;
}
