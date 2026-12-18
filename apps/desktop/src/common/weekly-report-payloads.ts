import { weeklyReportEntrySchema, weeklyReportImportSchema, weeklyReportSignSchema, weeklyReportWeekSchema } from '@deeri/shared';
import { z } from 'zod';

/** 주간보고서: 렌더러가 보내는 요청 모양. (서버에는 id가 경로로, week가 쿼리로 간다.) */
const entryIdSchema = z.string().min(1).max(100);

/** 업무 한 건을 가리킨다(삭제). */
export const weeklyReportEntryRefSchema = z.object({ id: entryIdSchema });
export type WeeklyReportEntryRefInput = z.infer<typeof weeklyReportEntryRefSchema>;

/** 업무 고치기: 어느 업무인지와 새 값 */
export const weeklyReportEntryUpdateSchema = z.object({ id: entryIdSchema, entry: weeklyReportEntrySchema });
export type WeeklyReportEntryUpdateInput = z.input<typeof weeklyReportEntryUpdateSchema>;

/** 어느 주인지. 생략하면 이번 주 */
export const weeklyReportWeekInputSchema = z.object({ week: weeklyReportWeekSchema.optional() });
export type WeeklyReportWeekInput = z.infer<typeof weeklyReportWeekInputSchema>;

/** 어느 주에 업무를 더하고, 불러오고, 서명할지. 지난주도 취합이 열려 있으면 할 수 있다. */
export const weeklyReportEntryCreateSchema = weeklyReportWeekInputSchema.extend({ entry: weeklyReportEntrySchema });
export type WeeklyReportEntryCreateInput = z.input<typeof weeklyReportEntryCreateSchema>;
export const weeklyReportImportInputSchema = weeklyReportImportSchema.merge(weeklyReportWeekInputSchema);
export type WeeklyReportImportInput = z.infer<typeof weeklyReportImportInputSchema>;
export const weeklyReportSignInputSchema = weeklyReportSignSchema.merge(weeklyReportWeekInputSchema);
export type WeeklyReportSignInput = z.infer<typeof weeklyReportSignInputSchema>;

/** detail: 개인별 엑셀 / final: 최종 엑셀 */
export const weeklyReportLedgerInputSchema = weeklyReportWeekInputSchema.extend({ kind: z.enum(['detail', 'final']) });
export type WeeklyReportLedgerInput = z.infer<typeof weeklyReportLedgerInputSchema>;

/** 엑셀 저장 결과. 저장 창에서 취소하면 saved가 false다. 파일은 메인 프로세스만 쓴다. */
export interface WeeklyReportLedgerSaveResult {
  saved: boolean;
  /** 저장한 파일 이름(경로 없이). 취소했으면 null */
  fileName: string | null;
}
