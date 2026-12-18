import {
  characterSchema,
  type WeeklyReportCollectionMemberDto,
  type WeeklyReportCompileDto,
  type WeeklyReportLedgerDto,
  type WeeklyReportMemberDetailDto,
  type WeeklyReportMineDto,
  type WeeklyReportOptionsDto,
  type WeeklyReportOverviewDto,
  type WeeklyReportPreviousDto,
  type WeeklyReportSignatureDto,
  type WeeklyReportStatusDto,
  type WeeklyReportTeamDto,
} from '@deeri/shared';
import { z } from 'zod';
import { collectionDtoSchema, collectionMemberDtoSchema, collectionSignStatusSchema } from './collection-dto';

/** 주간보고서 응답 검증용 스키마. 모양은 @deeri/shared weekly-report.ts의 DTO 인터페이스와 같아야 한다. */
const count = z.number().int().nonnegative();
const ratio = z.number().min(0).max(1);
/** 획은 그리기 전에 좌표가 0~1 안인지 확인한다. */
const strokesSchema = z.array(z.array(z.object({ x: ratio, y: ratio })));

const weekSchema = z.object({
  weekStart: z.string(),
  weekEnd: z.string(),
  isCurrent: z.boolean(),
  collection: collectionDtoSchema.nullable(),
  defaultDeadline: z.string(),
});

/** 취합 요청 전이거나, 요청한 뒤에 들어온 사람이면 null */
const signStatusSchema = collectionSignStatusSchema.nullable();

const entryFields = {
  id: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string(),
  now: z.string(),
  next: z.string(),
  status: z.enum(['doing', 'done']),
  progress: z.number().nullable(),
  issue: z.string(),
};
const entrySchema = z.object(entryFields);

const memberFields = {
  userId: z.string(),
  nickname: z.string(),
  name: z.string().nullable(),
  character: characterSchema,
  status: signStatusSchema,
  signedAt: z.string().nullable(),
  askedAgain: z.boolean(),
  entryCount: count,
  left: z.boolean(),
};
const memberSchema = z.object(memberFields);

export const weeklyReportOverviewDtoSchema: z.ZodType<WeeklyReportOverviewDto> = z.object({
  isManager: z.boolean(),
  managerNickname: z.string(),
  badge: z.boolean(),
});

export const weeklyReportMineDtoSchema: z.ZodType<WeeklyReportMineDto> = z.object({
  week: weekSchema,
  managerNickname: z.string(),
  projects: z.array(z.object({ id: z.string(), name: z.string() })),
  entries: z.array(entrySchema),
  fingerprint: z.string(),
  status: signStatusSchema,
  signedAt: z.string().nullable(),
  editable: z.boolean(),
  askedAgain: z.boolean(),
  awaitedWeek: z.string().nullable(),
});

export const weeklyReportPreviousDtoSchema: z.ZodType<WeeklyReportPreviousDto> = z.object({
  weekStart: z.string().nullable(),
  weekEnd: z.string().nullable(),
  entries: z.array(entrySchema),
});

export const weeklyReportSignatureDtoSchema: z.ZodType<WeeklyReportSignatureDto> = z.object({
  week: weekSchema,
  signedAt: z.string(),
  strokes: strokesSchema,
  entries: z.array(entrySchema),
});

export const weeklyReportStatusDtoSchema: z.ZodType<WeeklyReportStatusDto> = z.object({
  week: weekSchema,
  members: z.array(z.object({ ...memberFields, entries: z.array(entrySchema) })),
});

const progressSchema = z.object({ total: count, done: count });

export const weeklyReportTeamDtoSchema: z.ZodType<WeeklyReportTeamDto> = z.object({
  week: weekSchema,
  members: z.array(memberSchema),
  compile: z.object({ projects: progressSchema, kinds: progressSchema, undecided: count }),
  detailReady: z.boolean(),
  finalReady: z.boolean(),
  activeWeek: z.string().nullable(),
});

export const weeklyReportMemberDetailDtoSchema: z.ZodType<WeeklyReportMemberDetailDto> = z.object({
  week: weekSchema,
  member: memberSchema,
  entries: z.array(entrySchema),
  strokes: strokesSchema.nullable(),
});

/** 지난 취합에서 한 사람이 서명한 보고서 */
export const weeklyReportCollectionMemberDtoSchema: z.ZodType<WeeklyReportCollectionMemberDto> = z.object({
  collection: collectionDtoSchema,
  member: collectionMemberDtoSchema,
  entries: z.array(entrySchema),
  strokes: strokesSchema.nullable(),
});

const compileStateSchema = z.enum(['todo', 'done', 'stale']);
const kindSchema = z.object({ id: z.string(), name: z.string() });

export const weeklyReportCompileDtoSchema: z.ZodType<WeeklyReportCompileDto> = z.object({
  week: weekSchema,
  kinds: z.array(kindSchema),
  projects: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      direct: z.boolean(),
      kindId: z.string().nullable(),
      people: z.array(
        z.object({
          userId: z.string(),
          nickname: z.string(),
          personName: z.string(),
          entries: z.array(entrySchema),
          draft: z.object({ now: z.string(), next: z.string(), issue: z.string() }).nullable(),
          state: compileStateSchema,
          source: z.string(),
        }),
      ),
      state: compileStateSchema,
    }),
  ),
  summaries: z.array(
    z.object({
      kindId: z.string(),
      projectKeys: z.array(z.string()),
      draft: z.object({ now: z.string(), next: z.string() }).nullable(),
      state: compileStateSchema,
      source: z.string(),
    }),
  ),
});

export const weeklyReportOptionsDtoSchema: z.ZodType<WeeklyReportOptionsDto> = z.object({
  projects: z.array(z.object({ id: z.string(), name: z.string(), kindId: z.string().nullable() })),
  kinds: z.array(kindSchema),
});

export const weeklyReportLedgerDtoSchema: z.ZodType<WeeklyReportLedgerDto> = z.object({
  fileName: z.string(),
  base64: z.string().min(1),
});
