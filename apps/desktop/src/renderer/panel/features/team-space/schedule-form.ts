import { scheduleEntrySchema, type ScheduleEntryDto, type ScheduleEntryRequest } from '@deeri/shared';
import { fieldErrors } from '../../../../common/validation';

/** 내 일정 추가·수정 폼의 값. 입력칸 그대로의 글자이고, 보낼 때 공유 스키마로 바꾼다. (순수 계산) */
export interface ScheduleFormValues {
  title: string;
  startDate: string;
  /** 비우면 하루짜리 */
  endDate: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
}

export type ScheduleFormField = keyof ScheduleFormValues;
export type ScheduleFormErrors = Partial<Record<ScheduleFormField, string>>;

export type ScheduleFormResult =
  | { ok: true; request: ScheduleEntryRequest }
  | { ok: false; errors: ScheduleFormErrors };

/** 새 일정: 고른 날 하루, 종일 */
export const emptyScheduleForm = (date: string): ScheduleFormValues => ({
  title: '',
  startDate: date,
  endDate: '',
  allDay: true,
  startTime: '',
  endTime: '',
});

/** 고칠 일정의 지금 값. 하루짜리면 종료일은 비워 둔다. */
export const scheduleFormFrom = (entry: ScheduleEntryDto): ScheduleFormValues => ({
  title: entry.title,
  startDate: entry.startDate,
  endDate: entry.endDate === entry.startDate ? '' : entry.endDate,
  allDay: entry.allDay,
  startTime: entry.startTime ?? '',
  endTime: entry.endTime ?? '',
});

/** 폼 값을 요청으로. 종일이면 시간은 보내지 않는다. 검사는 서버와 같은 스키마가 한다. */
export function scheduleFormResult(values: ScheduleFormValues): ScheduleFormResult {
  const input = {
    title: values.title,
    startDate: values.startDate,
    endDate: values.endDate.trim() === '' ? null : values.endDate,
    allDay: values.allDay,
    startTime: values.allDay || values.startTime === '' ? null : values.startTime,
    endTime: values.allDay || values.endTime === '' ? null : values.endTime,
  };
  const parsed = scheduleEntrySchema.safeParse(input);
  if (parsed.success) return { ok: true, request: parsed.data };
  return { ok: false, errors: fieldErrors(scheduleEntrySchema, input) };
}
