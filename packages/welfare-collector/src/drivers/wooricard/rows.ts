/** 승인내역 한 줄. 업종은 나중에 따로 채운다. */
export interface ParsedRow {
  approvalNo: string;
  /** YYYY-MM-DD */
  date: string;
  merchant: string;
  /** 승인금액 - 취소금액. 항상 0보다 크다. */
  amount: number;
}

export interface ParsedRows {
  items: ParsedRow[];
  /** 금액은 있는데 승인번호가 비어 있어 보낼 수 없었던 줄 수 */
  droppedWithoutApprovalNo: number;
}

const APPROVAL_DAY = /^\d{8}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function intOf(value: unknown): number {
  const parsed = Number.parseInt(textOf(value) || '0', 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * SBGrid 데이터 모델의 줄들을 내역으로 바꾼다.
 * - 승인일(APV_DY_8)이 대상 달(monthPrefix = YYYYMM)인 줄만 남긴다.
 * - 금액은 승인금액(APV_AM_10) - 취소금액(CAN_AM_10)이고, 0 이하(전액 취소)는 버린다.
 */
export function parseGridRows(rows: readonly unknown[], monthPrefix: string): ParsedRows {
  const candidates = rows
    .filter(isRecord)
    .map((row) => ({
      day: textOf(row.APV_DY_8),
      approvalNo: textOf(row.APV_NO_8).trim(),
      merchant: textOf(row.APV_MCH_NM_40).trim(),
      amount: intOf(row.APV_AM_10) - intOf(row.CAN_AM_10),
    }))
    .filter((row) => APPROVAL_DAY.test(row.day) && row.day.startsWith(monthPrefix))
    .filter((row) => row.amount > 0);

  const items = candidates
    .filter((row) => row.approvalNo !== '')
    .map((row) => ({
      approvalNo: row.approvalNo,
      date: `${row.day.slice(0, 4)}-${row.day.slice(4, 6)}-${row.day.slice(6, 8)}`,
      merchant: row.merchant,
      amount: row.amount,
    }));

  return { items, droppedWithoutApprovalNo: candidates.length - items.length };
}

/**
 * 업종 이름을 다듬는다: 앞의 업종 코드(`5811/`)와 공백을 모두 없앤다.
 * 남는 글자가 없으면 null.
 */
export function cleanCategory(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = raw.replace(/^\d+\s*\/\s*/, '').replace(/\s+/g, '');
  return cleaned === '' ? null : cleaned;
}
