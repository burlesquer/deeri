import { z } from 'zod';
import type { LeaveKind, MailplugAnnual, MailplugDoc, MailplugForm, MailplugLeave, MailplugPerson } from '../../common/mailplug';
import { DAY_SEC } from '../../common/mailplug-leave';

/**
 * 메일플러그 근태 화면이 스스로 부르는 API의 응답을 우리 모양으로 바꾼다. (순수 계산)
 * 남의 응답이므로 쓰는 필드만 확인하고, 모양이 다른 항목은 버린다.
 */
const text = z
  .string()
  .nullish()
  .transform((value) => value ?? '');

const annualSchema = z.object({
  annual: z.array(
    z.object({ total: z.number(), used: z.number(), wait: z.number(), remain: z.number(), startDate: z.string(), endDate: z.string() }),
  ),
  vacation: z.array(z.unknown()).nullish(),
});
const formSchema = z.object({
  documentFormId: z.number().int().positive(),
  documentFormType: text,
  documentFormName: text,
  documentFormUse: z.boolean().nullish(),
  order: z.number().nullish(),
  unitLegacy: z.array(z.string()).nullish(),
});

const named = z.array(z.object({ name: text })).nullish();

const documentSchema = z.object({
  id: z.number(),
  employeeId: z.number(),
  name: text,
  position: text,
  documentFormType: text,
  documentFormName: text,
  status: z.string(),
  duration: z.number(),
  spendDay: z.number().nullish(),
  approveDateStart: z.string(),
  approveDateEnd: z.string(),
  approveLineList: named,
  formData: z.object({ reason: text }).nullish(),
  serial: z.string().nullish(),
});
type RawDocument = z.infer<typeof documentSchema>;

const documentsSchema = z.object({ value: z.array(z.unknown()), total: z.number().nullish() });

const personSchema = z.object({ userid: z.string().min(1), name: z.string().min(1), position: text, department: text });
const peopleSchema = z.object({ value: z.array(z.unknown()) });

const meSchema = z
  .array(z.object({ id: z.number(), name: z.string(), position: text, department: text }))
  .min(1);

export interface MailplugMe {
  employeeId: number;
  name: string;
  position: string;
  department: string;
}

/** 문서의 duration 코드: 신청 창이 종일/오전/오후를 고를 때 보내는 값 */
const KIND_BY_DURATION: Readonly<Record<number, LeaveKind>> = { 1: 'full', 2: 'am', 3: 'pm' };
const STATES = new Set(['wait', 'approve', 'reject']);
const ANNUAL_FORM = 'annual';
const ANNUAL_LABEL = '연차';
const DATE_LENGTH = 10;

const day = (value: string): string => value.slice(0, DATE_LENGTH);
/** 메일플러그가 화면에서 우리말로 바꿔 보여 주는 기본 종류 이름 */
const DEFAULT_FORM_LABELS: Readonly<Record<string, string>> = { 'health leave': '보건휴가' };
const formLabel = (type: string, name: string): string =>
  type === ANNUAL_FORM ? ANNUAL_LABEL : (DEFAULT_FORM_LABELS[name] ?? (name || type || '휴가'));
const formName = (raw: RawDocument): string => formLabel(raw.documentFormType, raw.documentFormName);

function parseDocuments(json: unknown): RawDocument[] {
  const list = documentsSchema.safeParse(json);
  if (!list.success) return [];
  return list.data.value.flatMap((entry) => {
    const parsed = documentSchema.safeParse(entry);
    return parsed.success && STATES.has(parsed.data.status) && KIND_BY_DURATION[parsed.data.duration] ? [parsed.data] : [];
  });
}

/** 응답이 우리가 아는 목록 모양인지. 아니면 화면이 바뀐 것이다. */
export const isDocumentList = (json: unknown): boolean => documentsSchema.safeParse(json).success;

/** 목록 응답이 알려 준 전체 건수. 모르면 null */
export function documentTotal(json: unknown): number | null {
  const list = documentsSchema.safeParse(json);
  return list.success ? (list.data.total ?? null) : null;
}

export function toAnnuals(json: unknown): MailplugAnnual[] | null {
  const parsed = annualSchema.safeParse(json);
  if (!parsed.success) return null;
  return parsed.data.annual.map((entry) => ({
    from: day(entry.startDate),
    to: day(entry.endDate),
    totalSec: entry.total,
    usedSec: entry.used,
    waitSec: entry.wait,
    // 초과해 썼으면 메일플러그가 남은 양을 0으로만 줄 수 있다: 쓴 양이 총량을 넘은 만큼을 음수로 둔다.
    remainSec: Math.min(entry.remain, entry.total - entry.used),
  }));
}

/**
 * 신청 창의 "종류" 목록과 같은 순서의 휴가 종류. 메일플러그는 손대지 않은 기본 종류의 이름을 화면에서 우리말로 바꿔 보여 준다.
 * 읽지 못한 항목이 하나라도 있으면 순서를 믿을 수 없으므로 null
 */
export function toForms(json: unknown): MailplugForm[] | null {
  const parsed = annualSchema.safeParse(json);
  if (!parsed.success || !parsed.data.vacation) return null;
  const forms = parsed.data.vacation.map((entry) => formSchema.safeParse(entry));
  if (forms.some((form) => !form.success)) return null;
  return forms
    .flatMap((form) => (form.success && form.data.documentFormUse !== false ? [form.data] : []))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((form) => ({
      id: form.documentFormId,
      name: formLabel(form.documentFormType, form.documentFormName),
      annual: form.documentFormType === ANNUAL_FORM,
      half: form.unitLegacy?.includes('half') ?? true,
    }));
}

export function toLeaves(json: unknown, myEmployeeId: number): MailplugLeave[] {
  return parseDocuments(json).map((raw) => ({
    id: raw.id,
    name: raw.name,
    position: raw.position,
    mine: raw.employeeId === myEmployeeId,
    form: formName(raw),
    from: day(raw.approveDateStart),
    to: day(raw.approveDateEnd),
    kind: KIND_BY_DURATION[raw.duration] as LeaveKind,
    state: raw.status as MailplugLeave['state'],
  }));
}

export function toDocs(json: unknown): MailplugDoc[] {
  return parseDocuments(json).map((raw) => ({
    id: raw.id,
    serial: raw.serial?.trim() ?? '',
    form: formName(raw),
    from: day(raw.approveDateStart),
    to: day(raw.approveDateEnd),
    kind: KIND_BY_DURATION[raw.duration] as LeaveKind,
    spendSec: Math.round((raw.spendDay ?? 0) * DAY_SEC),
    state: raw.status as MailplugDoc['state'],
    approvers: (raw.approveLineList ?? []).map((line) => line.name).filter(Boolean),
    reason: raw.formData?.reason ?? '',
  }));
}

export function toPeople(json: unknown): MailplugPerson[] | null {
  const list = peopleSchema.safeParse(json);
  if (!list.success) return null;
  return list.data.value
    .flatMap((entry) => {
      const parsed = personSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export function toMe(json: unknown): MailplugMe | null {
  const parsed = meSchema.safeParse(json);
  const first = parsed.success ? parsed.data[0] : undefined;
  return first ? { employeeId: first.id, name: first.name, position: first.position, department: first.department } : null;
}

/** 내 문서 가운데 달력에 올릴 것: 그 달에 걸친, 아직 결재를 기다리는 휴가 */
export function waitingLeaves(docs: readonly MailplugDoc[], month: string, me: MailplugMe): MailplugLeave[] {
  const [first, last] = [`${month}-01`, `${month}-31`];
  return docs
    .filter((doc) => doc.state === 'wait' && doc.from <= last && doc.to >= first)
    .map((doc) => ({
      id: doc.id,
      name: me.name,
      position: me.position,
      mine: true,
      form: doc.form,
      from: doc.from,
      to: doc.to,
      kind: doc.kind,
      state: doc.state,
    }));
}
