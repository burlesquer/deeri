import {
  characterSchema,
  type JoinRequestDto,
  type SessionResult,
  type TeamDto,
  type TeamMemberDto,
  type TeamSearchResult,
  type UserDto,
  type VerificationConfirmResult,
  type VerificationRequestResult,
} from '@deeri/shared';
import { z } from 'zod';

/** 서버 응답 검증용 스키마. 모양은 @deeri/shared의 DTO 인터페이스와 같아야 한다. */
const teamRoleSchema = z.enum(['admin', 'member']);

export const doneSchema: z.ZodType<{ ok: true }> = z.object({ ok: z.literal(true) });

/** 주간보고서 관리자인지. 이 값이 생기기 전의 서버는 내려 주지 않는다: 없으면 false로 읽는다. */
const weeklyReportManagerSchema = z.boolean().default(false);

/** operator는 그 값이 생기기 전의 서버가 내려 주지 않는다: 없으면 false로 읽는다. */
export const userDtoSchema: z.ZodType<UserDto, z.ZodTypeDef, unknown> = z.object({
  id: z.string(),
  loginId: z.string(),
  nickname: z.string(),
  name: z.string().nullable(),
  slackId: z.string(),
  character: characterSchema,
  team: z
    .object({
      id: z.string(),
      department: z.string(),
      name: z.string(),
      code: z.string(),
      role: teamRoleSchema,
      welfareManager: z.boolean(),
      assetManager: z.boolean(),
      parkingManager: z.boolean(),
      weeklyReportManager: weeklyReportManagerSchema,
    })
    .nullable(),
  pendingJoin: z
    .object({ teamId: z.string(), teamDepartment: z.string(), teamName: z.string(), requestedAt: z.string() })
    .nullable(),
  operator: z.boolean().default(false),
});

export const loginIdAvailabilitySchema: z.ZodType<{ available: boolean }> = z.object({ available: z.boolean() });

export const sessionResultSchema: z.ZodType<SessionResult, z.ZodTypeDef, unknown> = z.object({
  token: z.string().min(1),
  user: userDtoSchema,
});

export const verificationRequestResultSchema: z.ZodType<VerificationRequestResult> = z.object({
  expiresInSeconds: z.number().positive(),
  devCode: z.string().optional(),
});

export const verificationConfirmResultSchema: z.ZodType<VerificationConfirmResult> = z.object({
  verificationToken: z.string().min(1),
  expiresInSeconds: z.number().positive(),
});

/** 다른 사람의 로그인 아이디는 오지 않는다. 이름은 아직 넣지 않은 사람이면 null */
/** 팀원에서 계정 번호를 뺀 모양. 운영 화면의 팀원 목록(operator-dto.ts)도 쓴다. */
export const teamMemberFields = {
  nickname: z.string(),
  name: z.string().nullable(),
  slackId: z.string(),
  role: teamRoleSchema,
  welfareManager: z.boolean(),
  assetManager: z.boolean(),
  parkingManager: z.boolean(),
  weeklyReportManager: weeklyReportManagerSchema,
  character: characterSchema,
  joinedAt: z.string(),
};

const teamMemberDtoSchema: z.ZodType<TeamMemberDto, z.ZodTypeDef, unknown> = z.object({ id: z.string(), ...teamMemberFields });

const joinRequestDtoSchema: z.ZodType<JoinRequestDto> = z.object({
  userId: z.string(),
  nickname: z.string(),
  slackId: z.string(),
  character: characterSchema,
  requestedAt: z.string(),
});

export const teamDtoSchema: z.ZodType<TeamDto, z.ZodTypeDef, unknown> = z.object({
  id: z.string(),
  // 부서명을 받기 전에 만든 팀은 빈 문자열이다.
  department: z.string(),
  name: z.string(),
  code: z.string(),
  members: z.array(teamMemberDtoSchema),
  joinRequests: z.array(joinRequestDtoSchema),
});

/** 팀 찾기 한 쪽. 팀 코드는 가려진 값(maskedCode)만 온다. */
export const teamSearchResultSchema: z.ZodType<TeamSearchResult> = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      department: z.string(),
      name: z.string(),
      maskedCode: z.string(),
      memberCount: z.number().int().nonnegative(),
    }),
  ),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  pageCount: z.number().int().nonnegative(),
});
