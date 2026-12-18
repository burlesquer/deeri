import type { WeeklyReportEntryDto } from '@deeri/shared';

/** 서명할 때의 업무. 취합마다 그때의 내용을 다시 볼 수 있게 서명과 함께 남긴다. */
export const writeSnapshot = (entries: readonly WeeklyReportEntryDto[]): string => JSON.stringify(entries);

/** 서버가 만든 값을 그대로 읽는다. 남긴 것이 없으면 null */
export const readSnapshot = (content: string | null): WeeklyReportEntryDto[] | null =>
  content === null ? null : (JSON.parse(content) as WeeklyReportEntryDto[]);
