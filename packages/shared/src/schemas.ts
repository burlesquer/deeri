import { z } from 'zod';
import { characterSchema } from './character.js';

export const LIMITS = {
  loginIdMin: 4,
  loginIdMax: 20,
  passwordMin: 8,
  passwordMax: 72,
  teamNameMin: 2,
  teamNameMax: 30,
  departmentNameMin: 2,
  departmentNameMax: 30,
  nicknameMin: 1,
  nicknameMax: 12,
  realNameMin: 2,
  realNameMax: 20,
  teamCodeLength: 6,
  verificationCodeLength: 6,
} as const;

/** 슬랙 멤버 아이디 (프로필 > 멤버 아이디 복사). 예: U012AB3CD */
export const slackIdSchema = z
  .string()
  .trim()
  .regex(/^[UW][A-Z0-9]{6,14}$/, 'Slack 멤버 아이디 형식이 아닙니다. (예: U012AB3CD)');

export const loginIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_]+$/, 'ID는 영문, 숫자, 밑줄(_)만 쓸 수 있습니다.')
  .min(LIMITS.loginIdMin, `ID는 ${LIMITS.loginIdMin}자 이상이어야 합니다.`)
  .max(LIMITS.loginIdMax, `ID는 ${LIMITS.loginIdMax}자 이하여야 합니다.`);

export const passwordSchema = z
  .string()
  .min(LIMITS.passwordMin, `비밀번호는 ${LIMITS.passwordMin}자 이상이어야 합니다.`)
  .max(LIMITS.passwordMax, `비밀번호는 ${LIMITS.passwordMax}자 이하여야 합니다.`);

/** 닉네임: 팀원에게 보이는 이름. 중복을 허용한다(사람을 구분하는 키는 슬랙 ID). */
export const nicknameSchema = z
  .string()
  .trim()
  .min(LIMITS.nicknameMin, '닉네임을 입력해 주세요.')
  .max(LIMITS.nicknameMax, `닉네임은 ${LIMITS.nicknameMax}자 이하여야 합니다.`)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u, '닉네임에 사용할 수 없는 문자가 있습니다.');

/**
 * 이름(실명). 닉네임과 별개이며 복리후생비 장부의 '이름'·'담당자' 칸처럼 문서에 찍히는 자리에 쓴다.
 * 예전에 가입한 사람은 아직 없을 수 있다(UserDto.name === null). 그때는 닉네임으로 대신한다.
 */
export const realNameSchema = z
  .string()
  .trim()
  .min(LIMITS.realNameMin, `이름은 ${LIMITS.realNameMin}자 이상이어야 합니다.`)
  .max(LIMITS.realNameMax, `이름은 ${LIMITS.realNameMax}자 이하여야 합니다.`)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, '이름에 사용할 수 없는 문자가 있습니다.');

/** 팀 코드: 헷갈리는 글자(0, O, 1, I)를 뺀 대문자·숫자 6자리 */
export const TEAM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const teamCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z2-9]{6}$/, '팀 코드는 6자리입니다.');

export const teamNameSchema = z
  .string()
  .trim()
  .min(LIMITS.teamNameMin, `팀 이름은 ${LIMITS.teamNameMin}자 이상이어야 합니다.`)
  .max(LIMITS.teamNameMax, `팀 이름은 ${LIMITS.teamNameMax}자 이하여야 합니다.`);

export const verificationCodeSchema = z.string().trim().regex(/^\d{6}$/, '인증번호는 숫자 6자리입니다.');

export const verificationPurposeSchema = z.enum(['signup', 'reset']);
export type VerificationPurpose = z.infer<typeof verificationPurposeSchema>;

// ---------- 요청 ----------

export const verificationRequestSchema = z.object({
  slackId: slackIdSchema,
  purpose: verificationPurposeSchema,
});
export type VerificationRequest = z.infer<typeof verificationRequestSchema>;

export const verificationConfirmSchema = z.object({
  slackId: slackIdSchema,
  purpose: verificationPurposeSchema,
  code: verificationCodeSchema,
});
export type VerificationConfirm = z.infer<typeof verificationConfirmSchema>;

/** 부서명. 팀은 부서 아래에 있고, 같은 부서에 팀이 여럿일 수 있다. */
export const departmentNameSchema = z
  .string()
  .trim()
  .min(LIMITS.departmentNameMin, `부서명은 ${LIMITS.departmentNameMin}자 이상이어야 합니다.`)
  .max(LIMITS.departmentNameMax, `부서명은 ${LIMITS.departmentNameMax}자 이하여야 합니다.`);

/** 팀 찾기 한 쪽에 나오는 팀 수 */
export const TEAM_SEARCH_PAGE_SIZE = 6;

/** 팀 찾기: 부서명 또는 팀명에 검색어가 들어 있으면 나온다. page는 1부터. */
export const teamSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(LIMITS.teamNameMax),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** 가입에는 팀 정보가 없다. 팀은 로그인한 뒤 팀 관리에서 만들거나 들어간다. */
export const signupSchema = z.object({
  verificationToken: z.string().min(1),
  loginId: loginIdSchema,
  nickname: nicknameSchema,
  name: realNameSchema,
  password: passwordSchema,
  character: characterSchema.optional(),
});
export type SignupRequest = z.infer<typeof signupSchema>;

/**
 * 가입 중 아이디 중복 확인. 슬랙 인증을 마친 사람만 물어볼 수 있다(인증 토큰은 소모되지 않는다).
 * 최종 판정은 가입 요청이 한다: 여기서 사용 가능이어도 그 사이 다른 사람이 가져가면 LOGIN_ID_TAKEN.
 */
export const loginIdCheckSchema = z.object({
  verificationToken: z.string().min(1),
  loginId: loginIdSchema,
});
export type LoginIdCheckRequest = z.infer<typeof loginIdCheckSchema>;

export const loginSchema = z.object({
  loginId: loginIdSchema,
  password: z.string().min(1).max(LIMITS.passwordMax),
});
export type LoginRequest = z.infer<typeof loginSchema>;

export const passwordResetSchema = z.object({
  verificationToken: z.string().min(1),
  newPassword: passwordSchema,
});
export type PasswordResetRequest = z.infer<typeof passwordResetSchema>;

export const characterUpdateSchema = z.object({ character: characterSchema });
export type CharacterUpdateRequest = z.infer<typeof characterUpdateSchema>;

export const adminTransferSchema = z.object({ userId: z.string().min(1) });
export type AdminTransferRequest = z.infer<typeof adminTransferSchema>;

/**
 * 팀 가입 요청 (팀이 없는 사람만). 관리자가 승인해야 팀원이 된다. 새 요청은 이전 대기 요청을 대체한다.
 * 팀을 가리키는 방법은 둘 중 정확히 하나:
 * - teamId: 팀 찾기(이름 검색) 결과에서 고른 팀
 * - teamCode: 팀원에게 직접 전해 들은 팀 코드 (팀 코드는 팀원만 볼 수 있다)
 */
export const teamJoinSchema = z
  .object({
    teamId: z.string().min(1).optional(),
    teamCode: teamCodeSchema.optional(),
  })
  .refine((v) => (v.teamId === undefined) !== (v.teamCode === undefined), {
    message: '팀을 고르거나 팀 코드를 입력해 주세요.',
  });
export type TeamJoinRequest = z.infer<typeof teamJoinSchema>;

/** 새 팀 만들기 (팀이 없는 사람만). 팀 코드가 발급되고 만든 사람이 관리자가 된다. */
export const teamCreateSchema = z.object({ department: departmentNameSchema, name: teamNameSchema });

/** 부서명·팀명 고치기 (관리자만). 부서명이 없던 예전 팀은 여기서 채운다. */
export const teamUpdateSchema = z.object({ department: departmentNameSchema, name: teamNameSchema });
export type TeamUpdateRequest = z.infer<typeof teamUpdateSchema>;
export type TeamCreateRequest = z.infer<typeof teamCreateSchema>;

/** 가입 요청 승인/거절 (관리자만). userId는 요청한 사람 */
export const joinDecisionSchema = z.object({ userId: z.string().min(1) });
export type JoinDecisionRequest = z.infer<typeof joinDecisionSchema>;

/**
 * 팀 나가기.
 * - 팀원: 그냥 나간다.
 * - 관리자이고 다른 팀원이 있으면: successorId(같은 팀의 다른 팀원)가 필수이며, 그 사람에게 양도한 뒤 나간다.
 * - 관리자 혼자면: 팀이 삭제된다(대기 중인 가입 요청도 함께).
 */
export const teamLeaveSchema = z.object({ successorId: z.string().min(1).optional() });
export type TeamLeaveRequest = z.infer<typeof teamLeaveSchema>;

// ---------- 내 정보 ----------

/** 닉네임 변경. 로그인 아이디와 슬랙 아이디는 바꿀 수 없다. */
export const profileUpdateSchema = z.object({ nickname: nicknameSchema, name: realNameSchema });
export type ProfileUpdateRequest = z.infer<typeof profileUpdateSchema>;

/** 비밀번호 변경. 성공하면 지금 세션만 남기고 다른 세션은 모두 끊는다. */
export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(LIMITS.passwordMax),
  newPassword: passwordSchema,
});
export type PasswordChangeRequest = z.infer<typeof passwordChangeSchema>;

/**
 * 회원 탈퇴. 현재 비밀번호 확인이 필요하다. 팀 처리는 팀 나가기와 같다:
 * 팀원은 그냥 빠지고, 팀원이 있는 관리자는 successorId가 필수, 혼자인 관리자는 팀이 삭제된다.
 * 탈퇴하면 계정·세션·가입 요청이 모두 지워지고, 같은 슬랙 아이디로 다시 가입할 수 있다.
 */
export const accountDeleteSchema = z.object({
  currentPassword: z.string().min(1).max(LIMITS.passwordMax),
  successorId: z.string().min(1).optional(),
});
export type AccountDeleteRequest = z.infer<typeof accountDeleteSchema>;
