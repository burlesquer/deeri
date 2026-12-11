import { z } from 'zod';

/**
 * 메일플러그 연차. 로그인은 이 PC의 Deeri 전용 브라우저 프로필에만 남는다:
 * 비밀번호와 OTP는 메일플러그 로그인 창에 직접 넣고, Deeri는 보지도 저장하지도 않는다.
 * 조회한 자료는 이 PC에 암호화해서 잠깐 보관하고(캐시), Deeri 서버로는 아무것도 가지 않는다.
 */
export const MAILPLUG_LOGIN_URL = 'https://login.mailplug.com/auth/login';
export const MAILPLUG_ATTENDANCE_URL = 'https://gw.mailplug.com/attendance';
export const MAILPLUG_MY_DOCUMENTS_URL = 'https://gw.mailplug.com/attendance/documents/my-proposal/';

export const MAILPLUG_LIMITS = { reasonMax: 50, approversMax: 5, referencesMax: 10 } as const;
/** 달력은 오늘에서 앞뒤로 이만큼의 달까지 넘긴다. */
export const MAILPLUG_MONTH_REACH = 12;

/** 펫 메뉴의 잠금과 느낌표에 쓰는 상태. expired는 로그인이 풀려 다시 로그인해야 한다는 뜻이다. */
export type MailplugStatus = 'none' | 'verified' | 'expired';
/** 로그인 진행: browser 로그인 창이 열려 있다 / checking 창이 닫혀 로그인을 확인하고 있다 */
export type MailplugLoginPhase = 'idle' | 'browser' | 'checking';

export interface MailplugOverview {
  status: MailplugStatus;
}

export interface MailplugVerifiedAccount {
  name: string;
  department: string;
  position: string;
  /** ISO 시각 */
  verifiedAt: string;
  /** 마지막으로 로그인이 살아 있음을 확인한 ISO 시각 */
  checkedAt: string;
}

export interface MailplugAccountView {
  status: MailplugStatus;
  phase: MailplugLoginPhase;
  verified: MailplugVerifiedAccount | null;
  /** 방금 끝난 로그인 시도가 실패한 이유. 없으면 null */
  problem: string | null;
}

/** full 종일 / am 오전 반차 / pm 오후 반차 */
export const LEAVE_KINDS = ['full', 'am', 'pm'] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];
/** wait 미결 / approve 승인 / reject 반려 */
export const LEAVE_STATES = ['wait', 'approve', 'reject'] as const;
export type LeaveState = (typeof LEAVE_STATES)[number];

/** 연차 한 해분. 양은 모두 초(하루 = 8시간) */
export interface MailplugAnnual {
  from: string;
  to: string;
  totalSec: number;
  usedSec: number;
  waitSec: number;
  remainSec: number;
}

/** 달력에 올리는 휴가 하나 */
export interface MailplugLeave {
  id: number;
  name: string;
  position: string;
  mine: boolean;
  /** 휴가 종류의 이름 (연차, 경조휴가 …) */
  form: string;
  /** 'YYYY-MM-DD' */
  from: string;
  to: string;
  kind: LeaveKind;
  state: LeaveState;
}

export interface MailplugStatusView {
  /** 'YYYY-MM' */
  month: string;
  department: string;
  annual: MailplugAnnual | null;
  /** 그 달에 걸친 팀의 승인된 휴가와, 내 결재 대기 휴가 */
  leaves: readonly MailplugLeave[];
  /** 이 자료를 메일플러그에서 받은 ISO 시각 */
  fetchedAt: string;
  /** 보관해 둔 자료를 먼저 보여 주고 뒤에서 새로 받는 중: 끝나면 mailplug:changed가 온다. */
  refreshing: boolean;
  /** 방금 새로 받으려다 실패한 이유. 없으면 null */
  problem: string | null;
}

/** 신청할 수 있는 휴가 종류 하나 (연차, 경조휴가 …). 메일플러그의 종류 목록 순서대로 온다. */
export interface MailplugForm {
  /** 메일플러그의 종류 번호 */
  id: number;
  name: string;
  /** 연차에서 깎이는 종류인지 */
  annual: boolean;
  /** 반차로도 낼 수 있는지 */
  half: boolean;
}

/** 내 신청 문서 하나 */
export interface MailplugDoc {
  id: number;
  /** 메일플러그의 문서번호 (예: 휴가-202611-01433). 철회할 문서를 화면에서 찾는 데 쓴다. */
  serial: string;
  form: string;
  from: string;
  to: string;
  kind: LeaveKind;
  spendSec: number;
  state: LeaveState;
  approvers: readonly string[];
  reason: string;
}

export interface MailplugDocsView {
  docs: readonly MailplugDoc[];
  /** 새 신청에서 고를 수 있는 휴가 종류 */
  forms: readonly MailplugForm[];
  annual: MailplugAnnual | null;
  fetchedAt: string;
  refreshing: boolean;
  problem: string | null;
}

export interface MailplugPerson {
  /** 메일플러그 아이디 */
  userid: string;
  name: string;
  position: string;
  department: string;
}

/** 결재선: 결재는 고른 순서대로 올라간다. */
export interface MailplugLine {
  approvers: readonly MailplugPerson[];
  references: readonly MailplugPerson[];
}

export const EMPTY_LINE: MailplugLine = { approvers: [], references: [] };

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** 아이디는 검색 칸에 그대로 치므로 글자를 좁게 받는다. */
const USERID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const TEXT_MAX = 80;

const daySchema = z.string().regex(DAY_PATTERN);
const useridSchema = z.string().regex(USERID_PATTERN);
const personSchema = z.object({
  userid: useridSchema,
  name: z.string().min(1).max(TEXT_MAX),
  position: z.string().max(TEXT_MAX),
  department: z.string().max(TEXT_MAX),
});

export const APPROVER_REQUIRED_MESSAGE = '결재할 사람을 한 명 이상 골라 주세요.';
export const APPROVERS_TOO_MANY_MESSAGE = `결재는 ${MAILPLUG_LIMITS.approversMax}명까지 고를 수 있습니다.`;
export const REFERENCES_TOO_MANY_MESSAGE = `참조는 ${MAILPLUG_LIMITS.referencesMax}명까지 고를 수 있습니다.`;
export const REASON_TOO_LONG_MESSAGE = `사유는 ${MAILPLUG_LIMITS.reasonMax}자까지 쓸 수 있습니다.`;
export const DATES_INVALID_MESSAGE = '시작일과 마지막일을 다시 골라 주세요.';
export const HALF_ONE_DAY_MESSAGE = '반차는 하루만 고를 수 있습니다.';
export const LINE_REPEAT_MESSAGE = '같은 사람을 결재나 참조에 두 번 넣을 수 없습니다.';

/** 한 자리 안에서는 같은 사람이 한 번만. 결재이면서 참조인 것은 메일플러그도 받는다. */
const noRepeat = (line: { approvers: readonly { userid: string }[]; references: readonly { userid: string }[] }): boolean =>
  [line.approvers, line.references].every((people) => new Set(people.map((person) => person.userid)).size === people.length);

/** 저장해 두는 결재선. 비워서 저장할 수도 있다. */
export const mailplugLineSchema = z
  .object({
    approvers: z.array(personSchema).max(MAILPLUG_LIMITS.approversMax, APPROVERS_TOO_MANY_MESSAGE),
    references: z.array(personSchema).max(MAILPLUG_LIMITS.referencesMax, REFERENCES_TOO_MANY_MESSAGE),
  })
  .refine(noRepeat, { message: LINE_REPEAT_MESSAGE });

export const mailplugApplySchema = z
  .object({
    /** 휴가 종류(MailplugForm.id) */
    formId: z.number().int().positive(),
    kind: z.enum(LEAVE_KINDS),
    from: daySchema,
    to: daySchema,
    reason: z.string().trim().max(MAILPLUG_LIMITS.reasonMax, REASON_TOO_LONG_MESSAGE),
    approvers: z
      .array(personSchema)
      .min(1, APPROVER_REQUIRED_MESSAGE)
      .max(MAILPLUG_LIMITS.approversMax, APPROVERS_TOO_MANY_MESSAGE),
    references: z.array(personSchema).max(MAILPLUG_LIMITS.referencesMax, REFERENCES_TOO_MANY_MESSAGE),
  })
  .refine((value) => value.to >= value.from, { message: DATES_INVALID_MESSAGE })
  .refine((value) => value.kind === 'full' || value.from === value.to, { message: HALF_ONE_DAY_MESSAGE })
  .refine(noRepeat, { message: LINE_REPEAT_MESSAGE });
export type MailplugApplyInput = z.infer<typeof mailplugApplySchema>;

export const mailplugStatusQuerySchema = z.object({
  month: z.string().regex(MONTH_PATTERN),
  /** 보관해 둔 자료가 새것이어도 다시 받는다(새로 고침). */
  force: z.boolean().optional(),
});
export type MailplugStatusQuery = z.infer<typeof mailplugStatusQuerySchema>;

export const mailplugDocsQuerySchema = z.object({ force: z.boolean().optional() });
export type MailplugDocsQuery = z.infer<typeof mailplugDocsQuerySchema>;

export const mailplugDocRefSchema = z.object({ id: z.number().int().positive() });
export type MailplugDocRef = z.infer<typeof mailplugDocRefSchema>;
