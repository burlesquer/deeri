import { z } from 'zod';
import type { Character } from './character.js';
import { collectionRequestSchema, type CollectionDto, type CollectionMemberDto, type CollectionSignStatus } from './collection.js';
import { WELFARE_LIMITS, type WelfareSlackDto } from './welfare.js';

/**
 * 주간보고서 계약. 팀이 있어야 쓸 수 있다(없으면 NOT_IN_TEAM). 모든 요청은 Bearer.
 *
 * 역할: 팀마다 주간보고서 관리자가 정확히 한 명 있다(teams.weekly_report_manager_user_id).
 * 규칙은 복후비·자산·주차 관리자와 같다: 팀을 만든 사람이 처음 맡고, 팀 관리자가 POST /teams/mine/weekly-report-manager 로
 * 팀원(자신 포함)에게 지정하며, 맡은 사람이 팀을 떠나면 팀 관리자(관리자가 떠나면 후임)에게 돌아간다.
 *
 * 주: 그 주 월요일의 날짜(KST, 'YYYY-MM-DD')로 가리킨다. 한 주는 월요일 0시부터 일요일 끝까지이고 화면에는 월~금으로 보인다.
 * week를 생략하면 이번 주다. 월요일이 아니거나 이번 주보다 뒤이면 VALIDATION.
 *
 * 업무: 팀원은 프로젝트(팀의 목록에서 고르거나 직접 입력)마다 이번 주 한 일과 다음 주 할 일을 적는다. 한 주에 같은 프로젝트는 한 번만 적는다(또 적으면 VALIDATION).
 * 업무 구분은 팀원에게 보이지 않는다.
 * 고칠 수 있는 때: 그 주의 취합이 열려 있는 동안(기한 전). 취합을 요청하지 않았으면 그 주가 끝날 때까지다.
 *
 * 취합과 서명(공통 규칙은 collection.ts, scope는 주):
 * - 관리자가 취합을 요청해야 서명할 수 있다.
 * - 지난주도 요청할 수 있다. 기한을 정하지 않으면 그 주 금요일 17:00(공휴일이면 그 앞의 공휴일이 아닌 날)이고, 그 주를 넘겨도 된다.
 * - 취합이 열려 있는 동안 서명한 사람이 업무를 고치면 그 사람의 서명만 풀린다. 기한이 지나면 업무도 잠긴다(WEEKLY_REPORT_LOCKED).
 * - 지난주의 취합을 요청하면, 열려 있는 동안 그 취합의 대상은 그 주의 업무를 고칠 수 있다.
 * - 기한이 지나도록 서명하지 않으면 deemed("자동 서명")이고, 적어 둔 업무는 서명 없이도 엑셀에 들어간다.
 * - 팀을 나간 사람의 지난 업무와 서명은 남는다(left). 이번 주에 서명하지 않고 나갔으면 이번 주 업무는 지운다.
 *
 * 정리(관리자): 1) 프로젝트마다 팀원이 쓴 글을 한 사람씩 고친다 2) 팀원이 쓴 글을 업무 구분(개발·운영…, 관리자가 자유롭게 정한다)별로
 * 모아 보고 통합 요약을 쓴다. 취합 중에도 할 수 있다. 정리한 뒤 바탕이 된 글이 바뀌면 stale("글이 바뀜")이 되고, 쓴 글은 그대로 둔다.
 *
 * 엑셀: 개인별(팀원이 쓴 그대로)은 그 주의 취합이 끝났고 적은 업무가 있으면, 최종(통합 시트 + 프로젝트별 시트. 프로젝트 시트는 관리자가 고친 글을 사람마다 한 줄씩)은 거기에 정리까지 모두 끝나면 받는다.
 *
 * 엔드포인트 -> 응답 data
 * GET    /weekly-report/overview                  -> WeeklyReportOverviewDto  (펫 메뉴의 느낌표와 역할)
 * GET    /weekly-report/mine?week=                -> WeeklyReportMineDto
 * POST   /weekly-report/entries?week=             -> WeeklyReportMineDto      (업무 추가. 잠긴 주면 WEEKLY_REPORT_LOCKED 409, 이하 같음)
 * PUT    /weekly-report/entries/:id               -> WeeklyReportMineDto      (그 업무의 주)
 * DELETE /weekly-report/entries/:id               -> WeeklyReportMineDto
 * GET    /weekly-report/previous?week=            -> WeeklyReportPreviousDto  (그 주보다 앞이고 내 업무가 있는 가장 가까운 주)
 * POST   /weekly-report/import?week=              -> WeeklyReportMineDto      (고른 업무를 그 주에 더한다. 그 주에 이미 적은 프로젝트는 건너뛴다)
 * POST   /weekly-report/sign?week=                -> WeeklyReportMineDto      (pending이 아니면 WEEKLY_REPORT_CLOSED,
 *                                                                              화면에 본 업무와 다르면 WEEKLY_REPORT_CHANGED 409, 업무가 없으면 VALIDATION)
 * GET    /weekly-report/signature?week=           -> WeeklyReportSignatureDto (signed가 아니면 WEEKLY_REPORT_NOT_FOUND)
 * GET    /weekly-report/status?week=              -> WeeklyReportStatusDto    (팀원 모두가 본다)
 *
 * 이하 /weekly-report/admin/* 는 주간보고서 관리자만 (아니면 FORBIDDEN)
 * GET    /weekly-report/admin/team?week=          -> WeeklyReportTeamDto
 * GET    /weekly-report/admin/member?week=&userId= -> WeeklyReportMemberDetailDto
 * GET    /weekly-report/admin/collections         -> CollectionListDto        (모든 주의 취합)
 * POST   /weekly-report/admin/collections         -> WeeklyReportTeamDto      (취합 요청, weeklyReportCollectionRequestSchema)
 * PUT    /weekly-report/admin/collections/:id/deadline -> WeeklyReportTeamDto (그 취합의 주)
 * POST   /weekly-report/admin/collections/:id/recall   -> WeeklyReportTeamDto (그 취합의 주)
 * GET    /weekly-report/admin/collections/:id     -> CollectionDetailDto
 * GET    /weekly-report/admin/collections/:id/members/:userId -> WeeklyReportCollectionMemberDto
 * GET    /weekly-report/admin/collections/:id/ledger/:kind -> CollectionLedgerDto (main: 개인별, final: 최종)
 * GET    /weekly-report/admin/compile?week=       -> WeeklyReportCompileDto
 * PUT    /weekly-report/admin/compile/project     -> WeeklyReportCompileDto   (프로젝트에서 한 사람의 글을 고쳐 저장)
 * PUT    /weekly-report/admin/compile/summary     -> WeeklyReportCompileDto   (업무 구분별 통합 요약 저장)
 * PUT    /weekly-report/admin/compile/kind        -> WeeklyReportCompileDto   (그 주에 그 프로젝트가 들어갈 구분 바꾸기)
 * GET    /weekly-report/admin/ledger/detail?week= -> WeeklyReportLedgerDto    (준비되지 않았으면 WEEKLY_REPORT_LEDGER_NOT_READY 409)
 * GET    /weekly-report/admin/ledger/final?week=  -> WeeklyReportLedgerDto    (위와 같음)
 * GET    /weekly-report/admin/options             -> WeeklyReportOptionsDto
 * PUT    /weekly-report/admin/projects            -> WeeklyReportOptionsDto
 * PUT    /weekly-report/admin/kinds               -> WeeklyReportOptionsDto
 * GET    /weekly-report/admin/slack               -> WeeklyReportSlackDto     (복후비·자산 토큰과 별개로 저장한다)
 * PUT    /weekly-report/admin/slack               -> WeeklyReportSlackDto     (실패하면 WELFARE_SLACK_TOKEN_INVALID)
 * DELETE /weekly-report/admin/slack               -> WeeklyReportSlackDto
 */

export const WEEKLY_REPORT_LIMITS = {
  /** 한 번에 불러올 수 있는 업무 수. 한 주에 적는 업무 수에는 제한이 없고, 요청 하나의 크기만 막는다. */
  importMax: 500,
  projectsMax: 30,
  projectNameMax: 20,
  /** 구분 목록 요청 하나의 크기. 구분 수에는 제한이 없고, 요청 하나의 크기만 막는다. */
  kindsRequestMax: 200,
  kindNameMax: 10,
  /** 이번 주 한 일, 다음 주 할 일: 글자 수만 막고 줄 수는 막지 않는다(글칸 안에서 스크롤한다) */
  entryTextMax: 3000,
  issueMax: 60,
  /** 관리자가 쓰는 글. 여러 명의 글이 모여 들어가므로 더 길다 */
  compileTextMax: 20000,
} as const;

// ---------- 요청 ----------

/** 서버가 준 id·키·지문을 그대로 돌려보내는 값. 길이는 터무니없이 긴 것만 막는다. */
const REFERENCE_MAX = 200;
const reference = z.string().min(1).max(REFERENCE_MAX);

const trimmed = (label: string, max: number) => z.string().trim().max(max, `${label}은(는) ${max}자 이하여야 합니다.`);
const required = (label: string, max: number) => trimmed(label, max).min(1, `${label}을(를) 입력해 주세요.`);

/** 앞뒤 빈 줄만 걷어 내고 들여쓰기는 남긴다(" - 항목" 꼴로 많이 쓴다). 줄바꿈은 \n으로 맞춘다. */
const tidyText = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/^\n+|\n+$/g, '');

const entryText = (label: string) =>
  z
    .string()
    .transform(tidyText)
    .refine((text) => text.length <= WEEKLY_REPORT_LIMITS.entryTextMax, `${label}은(는) ${WEEKLY_REPORT_LIMITS.entryTextMax}자 이하여야 합니다.`);

const compileText = z
  .string()
  .transform(tidyText)
  .refine((text) => text.length <= WEEKLY_REPORT_LIMITS.compileTextMax, `${WEEKLY_REPORT_LIMITS.compileTextMax}자 이하여야 합니다.`);

export const weeklyReportWeekSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '주를 다시 골라 주세요.');
export const weeklyReportWeekQuerySchema = z.object({ week: weeklyReportWeekSchema.optional() });

/** 취합 요청 (주간보고서 관리자만). week를 생략하면 이번 주. 지난주는 기한을 함께 정해야 한다 */
export const weeklyReportCollectionRequestSchema = collectionRequestSchema.extend({ week: weeklyReportWeekSchema.optional() });
export type WeeklyReportCollectionRequest = z.infer<typeof weeklyReportCollectionRequestSchema>;

export const weeklyReportEntryStatusSchema = z.enum(['doing', 'done']);
export type WeeklyReportEntryStatus = z.infer<typeof weeklyReportEntryStatusSchema>;

/**
 * 업무 한 건. projectId가 있으면 팀의 목록에 있는 프로젝트여야 하고 projectName은 무시한다.
 * null이면 직접 입력(projectName 필수)이고, 같은 이름이 목록에 있으면 서버가 그 프로젝트로 적는다.
 */
export const weeklyReportEntrySchema = z
  .object({
    projectId: reference.nullable(),
    projectName: trimmed('프로젝트 이름', WEEKLY_REPORT_LIMITS.projectNameMax).default(''),
    now: entryText('이번 주 한 일'),
    next: entryText('다음 주 할 일'),
    status: weeklyReportEntryStatusSchema,
    progress: z.number().int().min(0).max(100).nullable(),
    issue: trimmed('특이사항', WEEKLY_REPORT_LIMITS.issueMax).default(''),
  })
  .refine((entry) => entry.projectId !== null || entry.projectName !== '', { path: ['projectName'], message: '프로젝트 이름을 입력해 주세요.' })
  .refine((entry) => entry.now.trim() !== '' || entry.next.trim() !== '', { path: ['now'], message: '이번 주 한 일이나 다음 주 할 일을 적어 주세요.' });
export type WeeklyReportEntryRequest = z.infer<typeof weeklyReportEntrySchema>;

/**
 * 지난주 불러오기. source가 next이면 지난주의 "다음 주 할 일"을, now이면 "이번 주 한 일"을 이번 주 한 일 칸에 넣는다.
 * 새 업무는 진행 중(doing), 진행률·다음 주·특이사항은 빈 값이다. 고른 쪽 글이 비어 있는 업무와 그 주에 이미 적은 프로젝트는 건너뛰고,
 * 같은 프로젝트를 여럿 골랐으면(예전 주) 글을 이어 하나로 넣는다. 넣을 것이 하나도 없으면 VALIDATION.
 */
export const weeklyReportImportSchema = z.object({
  entryIds: z.array(reference).min(1, '불러올 업무를 골라 주세요.').max(WEEKLY_REPORT_LIMITS.importMax),
  source: z.enum(['next', 'now']),
});
export type WeeklyReportImportRequest = z.infer<typeof weeklyReportImportSchema>;

/** 서명 한 획. 점은 서명 면에 대한 비율 좌표(0~1). 자산 확인서 서명과 같은 모양이다. */
const signaturePointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type WeeklyReportSignaturePoint = z.infer<typeof signaturePointSchema>;
export const weeklyReportSignSchema = z.object({
  strokes: z
    .array(z.array(signaturePointSchema).min(1).max(WELFARE_LIMITS.signaturePointsMax))
    .min(1, '서명을 그려 주세요.')
    .max(WELFARE_LIMITS.signatureStrokesMax),
  /** 서명한 보고서를 그린 WeeklyReportMineDto.fingerprint. 서버의 지금 것과 다르면 WEEKLY_REPORT_CHANGED */
  fingerprint: reference,
});
export type WeeklyReportSignRequest = z.infer<typeof weeklyReportSignSchema>;

export const weeklyReportMemberQuerySchema = z.object({ week: weeklyReportWeekSchema.optional(), userId: reference });

/**
 * 프로젝트에서 한 사람의 글을 고친 것. source는 화면이 받은 WeeklyReportCompilePersonDto.source 그대로(그 글을 보고 썼다는 표시).
 * done이 false이면 쓰던 글만 남긴다(todo로 둔다). 화면을 옮기거나 닫을 때 쓴다.
 */
export const weeklyReportCompileProjectSchema = z.object({
  week: weeklyReportWeekSchema,
  key: reference,
  userId: reference,
  now: compileText,
  next: compileText,
  issue: trimmed('특이사항', WEEKLY_REPORT_LIMITS.issueMax).default(''),
  source: reference,
  done: z.boolean(),
});
export type WeeklyReportCompileProjectRequest = z.infer<typeof weeklyReportCompileProjectSchema>;

export const weeklyReportCompileSummarySchema = z.object({
  week: weeklyReportWeekSchema,
  kindId: reference,
  now: compileText,
  next: compileText,
  source: reference,
  done: z.boolean(),
});
export type WeeklyReportCompileSummaryRequest = z.infer<typeof weeklyReportCompileSummarySchema>;

export const weeklyReportCompileKindSchema = z.object({ week: weeklyReportWeekSchema, key: reference, kindId: reference });
export type WeeklyReportCompileKindRequest = z.infer<typeof weeklyReportCompileKindSchema>;

const uniqueNames = (items: readonly { name: string }[]): boolean => new Set(items.map((item) => item.name.toLowerCase())).size === items.length;

/** 프로젝트 목록 전체를 보낸 순서대로 바꾼다. 새 항목은 id가 null. 빠진 항목은 목록에서 사라지지만 이미 적힌 업무는 그대로 남는다. */
export const weeklyReportProjectsSchema = z.object({
  projects: z
    .array(
      z.object({
        id: reference.nullable(),
        name: required('프로젝트 이름', WEEKLY_REPORT_LIMITS.projectNameMax),
        /** 기본 업무 구분. 정하지 않았으면 null(구분 미정) */
        kindId: reference.nullable(),
      }),
    )
    .max(WEEKLY_REPORT_LIMITS.projectsMax, `프로젝트는 ${WEEKLY_REPORT_LIMITS.projectsMax}개까지 둘 수 있습니다.`)
    .refine(uniqueNames, '같은 이름의 프로젝트가 있습니다.'),
});
export type WeeklyReportProjectsRequest = z.infer<typeof weeklyReportProjectsSchema>;

/** 업무 구분 목록 전체를 바꾼다. 새 팀에는 하나도 없고, 모두 지울 수도 있다. 지운 구분을 기본으로 쓰던 프로젝트와, 이번 주에 그 구분이던 프로젝트는 구분 미정이 된다. 지난주까지의 것은 그대로다. */
export const weeklyReportKindsSchema = z.object({
  kinds: z
    .array(z.object({ id: reference.nullable(), name: required('구분 이름', WEEKLY_REPORT_LIMITS.kindNameMax) }))
    .max(WEEKLY_REPORT_LIMITS.kindsRequestMax)
    .refine(uniqueNames, '같은 이름의 구분이 있습니다.'),
});
export type WeeklyReportKindsRequest = z.infer<typeof weeklyReportKindsSchema>;

/** 주간보고서 관리자 지정 (팀 관리자만). userId는 같은 팀의 팀원(관리자 자신도 가능). */
export const weeklyReportManagerAssignSchema = z.object({ userId: reference });
export type WeeklyReportManagerAssignRequest = z.infer<typeof weeklyReportManagerAssignSchema>;

// ---------- 응답 ----------

export interface WeeklyReportWeekDto {
  /** 월요일 / 금요일 (KST 날짜) */
  weekStart: string;
  weekEnd: string;
  isCurrent: boolean;
  /** 그 주의 회수되지 않은 가장 최근 취합. 요청 전이면 null */
  collection: CollectionDto | null;
  /** 설정대로라면 그 주의 서명 기한 (ISO). 요청할 때 처음에 채운다 */
  defaultDeadline: string;
}

export type WeeklyReportSignStatus = CollectionSignStatus;

export interface WeeklyReportOverviewDto {
  isManager: boolean;
  managerNickname: string;
  /** 메뉴의 느낌표: 진행 중인 취합에서 내가 아직 pending이다 */
  badge: boolean;
}

export interface WeeklyReportProjectDto {
  id: string;
  name: string;
}

export interface WeeklyReportEntryDto {
  id: string;
  /** 팀의 목록에 있는(있던) 프로젝트. 직접 입력이면 null */
  projectId: string | null;
  projectName: string;
  now: string;
  next: string;
  status: WeeklyReportEntryStatus;
  progress: number | null;
  issue: string;
}

export interface WeeklyReportMineDto {
  week: WeeklyReportWeekDto;
  managerNickname: string;
  /** 업무를 고르는 드롭다운 (관리자가 정한 순서) */
  projects: WeeklyReportProjectDto[];
  /** 적은 순서 */
  entries: WeeklyReportEntryDto[];
  /** 지금 업무 내용의 지문. 서명할 때 그대로 돌려보낸다 */
  fingerprint: string;
  /** 취합 요청 전이거나, 요청한 뒤에 들어왔으면 null */
  status: WeeklyReportSignStatus | null;
  signedAt: string | null;
  /** 업무를 고칠 수 있는지: 그 주의 취합이 열려 있거나, 이번 주이고 취합을 요청하기 전이다 */
  editable: boolean;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다(pending일 때만 참) */
  askedAgain: boolean;
  /** 내 서명을 기다리는 주(이 주일 수도 있다). 없으면 null. 작성 화면은 그 주부터 연다 */
  awaitedWeek: string | null;
}

/** 불러올 지난 업무. 없으면 weekStart가 null이고 entries가 비어 있다 */
export interface WeeklyReportPreviousDto {
  weekStart: string | null;
  weekEnd: string | null;
  entries: WeeklyReportEntryDto[];
}

/** 그 주의 지금 취합에 한 서명. entries는 서명할 때의 업무다 */
export interface WeeklyReportSignatureDto {
  week: WeeklyReportWeekDto;
  signedAt: string;
  strokes: WeeklyReportSignaturePoint[][];
  entries: WeeklyReportEntryDto[];
}

export interface WeeklyReportMemberDto {
  userId: string;
  nickname: string;
  /** 이름(실명). 없으면 null */
  name: string | null;
  character: Character;
  /** 취합 요청 전이거나, 요청한 뒤에 들어왔으면 null */
  status: WeeklyReportSignStatus | null;
  signedAt: string | null;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다(pending일 때만 참) */
  askedAgain: boolean;
  entryCount: number;
  /** 지금은 팀에 없다 */
  left: boolean;
}

/** 현황. 팀원 모두가 볼 수 있다 */
export interface WeeklyReportStatusDto {
  week: WeeklyReportWeekDto;
  /** 주간보고서 관리자 먼저, 그다음 가입 순, 끝에 팀을 나간 사람 */
  members: (WeeklyReportMemberDto & { entries: WeeklyReportEntryDto[] })[];
}

/** 취합 화면 */
export interface WeeklyReportTeamDto {
  week: WeeklyReportWeekDto;
  members: WeeklyReportMemberDto[];
  /** 정리한 수. kinds는 프로젝트가 하나라도 있는 구분만 센다. undecided: 구분 미정인 프로젝트 수 */
  compile: { projects: { total: number; done: number }; kinds: { total: number; done: number }; undecided: number };
  /** 개인별 엑셀: 취합이 끝났고 업무가 하나라도 있다 */
  detailReady: boolean;
  /** 최종 엑셀: detailReady이고, 빼지 않은 프로젝트와 구분이 모두 done이고 구분 미정이 없다 */
  finalReady: boolean;
  /** 취합이 진행 중인 주(이 주일 수도 있다). 없으면 null. 다른 주가 진행 중이면 새 취합을 시작할 수 없다(COLLECTION_ACTIVE) */
  activeWeek: string | null;
}

export interface WeeklyReportMemberDetailDto {
  week: WeeklyReportWeekDto;
  member: WeeklyReportMemberDto;
  entries: WeeklyReportEntryDto[];
  strokes: WeeklyReportSignaturePoint[][] | null;
}

/** 지난 취합에서 한 사람. 서명했으면 entries는 그때의 업무다 */
export interface WeeklyReportCollectionMemberDto {
  collection: CollectionDto;
  member: CollectionMemberDto;
  entries: WeeklyReportEntryDto[];
  strokes: WeeklyReportSignaturePoint[][] | null;
}

/** todo: 아직 / done: 정리함 / stale: 정리한 뒤 바탕이 된 글이 바뀌었다 */
export type WeeklyReportCompileState = 'todo' | 'done' | 'stale';

export interface WeeklyReportKindDto {
  id: string;
  name: string;
}

/** 프로젝트 하나에서 한 사람 */
export interface WeeklyReportCompilePersonDto {
  userId: string;
  nickname: string;
  /** 실명, 없으면 닉네임 (엑셀의 이름) */
  personName: string;
  /** 이 사람이 이 프로젝트에 쓴 업무. 하나다(한 프로젝트를 여러 번 적을 수 있던 예전 주에는 여럿일 수 있다) */
  entries: WeeklyReportEntryDto[];
  /** 관리자가 고친 글. 아직 고치지 않았으면 null(화면이 팀원 글에서 시작한다) */
  draft: { now: string; next: string; issue: string } | null;
  state: WeeklyReportCompileState;
  /** 지금 entries의 지문. 저장할 때 그대로 돌려보낸다 */
  source: string;
}

export interface WeeklyReportCompileProjectDto {
  /** 이 주 안에서 프로젝트를 가리키는 값 */
  key: string;
  name: string;
  /** 팀의 목록에 없는, 팀원이 직접 입력한 이름. 그 이름으로 따로 정리하고 시트도 따로 만든다 */
  direct: boolean;
  /** 이 주에 들어갈 업무 구분. null이면 구분 미정 */
  kindId: string | null;
  /** 이 프로젝트에 업무를 적은 사람들, 보이는 순서대로 */
  people: WeeklyReportCompilePersonDto[];
  /** 모든 사람이 done이면 done, 한 사람이라도 stale이면 stale, 아니면 todo */
  state: WeeklyReportCompileState;
}

export interface WeeklyReportCompileSummaryDto {
  kindId: string;
  /** 이 구분에 들어온 프로젝트의 key, 프로젝트 순서대로 */
  projectKeys: string[];
  draft: { now: string; next: string } | null;
  state: WeeklyReportCompileState;
  /** 바탕이 된 글(이 구분의 프로젝트에 팀원이 쓴 글)의 지문 */
  source: string;
}

export interface WeeklyReportCompileDto {
  week: WeeklyReportWeekDto;
  kinds: WeeklyReportKindDto[];
  /** 업무가 있는 프로젝트. 팀의 목록 순서, 그다음 직접 입력한 것 */
  projects: WeeklyReportCompileProjectDto[];
  /** 업무 구분마다 하나 (프로젝트가 없는 구분도 있다) */
  summaries: WeeklyReportCompileSummaryDto[];
}

export interface WeeklyReportOptionsDto {
  projects: { id: string; name: string; kindId: string | null }[];
  kinds: WeeklyReportKindDto[];
}

/**
 * 엑셀. 날짜는 그 주의 금요일이다.
 * 개인별: `{부서명}_{팀명}_주간보고_상세_YYYYMMDD.xlsx` (부서명이 비어 있으면 그 마디를 뺀다), 시트 하나 "주간보고"
 * 최종: `주간보고_YYYYMMDD.xlsx`, 시트 "통합"(구분 | 금주 | 차주) + 프로젝트마다 하나(개인별과 같은 머리글, 사람마다 한 줄)
 */
export interface WeeklyReportLedgerDto {
  fileName: string;
  base64: string;
}

/** 제출 알림을 보내는 봇. 토큰이 없으면 기본 봇 */
export type WeeklyReportSlackDto = WelfareSlackDto;

// ---------- 정리 화면과 테스트가 함께 쓰는 순수 함수 ----------

const joinBlocks = (blocks: readonly string[], gap: string): string => blocks.filter((block) => block.trim() !== '').join(gap);

/** 업무 여럿의 글을 하나로 잇는다: 순서대로 이어 붙인다. 특이사항은 같은 것을 한 번만, 길이 안에서 잇는다. */
export function joinEntryTexts(entries: readonly Pick<WeeklyReportEntryDto, 'now' | 'next' | 'issue'>[]): { now: string; next: string; issue: string } {
  const issues = [...new Set(entries.map((entry) => entry.issue).filter((issue) => issue !== ''))];
  return {
    now: joinBlocks(entries.map((entry) => entry.now), '\n').slice(0, WEEKLY_REPORT_LIMITS.compileTextMax),
    next: joinBlocks(entries.map((entry) => entry.next), '\n').slice(0, WEEKLY_REPORT_LIMITS.compileTextMax),
    issue: issues.join(', ').slice(0, WEEKLY_REPORT_LIMITS.issueMax),
  };
}
