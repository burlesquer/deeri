import type { Db } from '../../db/connection.js';
import { integer, nullableText, text, type Row } from '../../db/row.js';
import { addMonths, firstDay } from './dates.js';

export interface TransactionRecord {
  approvalNo: string;
  /** YYYY-MM-DD */
  date: string;
  merchant: string;
  amount: number;
  category: string | null;
}

function toTransaction(row: Row): TransactionRecord {
  return {
    approvalNo: text(row, 'approval_no'),
    date: text(row, 'date'),
    merchant: text(row, 'merchant'),
    amount: integer(row, 'amount'),
    category: nullableText(row, 'category'),
  };
}

export interface MonthReplacement {
  userId: string;
  teamId: string;
  month: string;
  items: readonly TransactionRecord[];
  now: number;
  /** 참이면 처음 보는 내역도 이미 확인한 것으로 넣는다 ((재)인증 뒤 그 달의 첫 올리기). */
  silent: boolean;
}

const NEWEST_FIRST = 'ORDER BY date DESC, first_seen_at DESC, approval_no DESC';

export interface WelfareTransactionRepository {
  /** from ~ to (양 끝 포함), 최신순 */
  listRange(userId: string, from: string, to: string): TransactionRecord[];
  /** "신규": 아직 확인하지 않았고 seenFrom(오늘 0시 KST) 이후에 처음 수집된 내역, 최신순 */
  listUnacknowledged(userId: string, seenFrom: number): TransactionRecord[];
  hasUnacknowledged(userId: string, seenFrom: number): boolean;
  acknowledgeAll(userId: string, at: number): void;
  usedInMonth(userId: string, month: string): number;
  /** 달별 사용금액 합계. 내역이 없는 달은 들어 있지 않다. */
  usedByMonth(userId: string): Map<string, number>;
  /** 업종을 이미 아는 승인번호 (PC가 가맹점 상세를 다시 조회하지 않도록 알려 준다) */
  knownApprovalNos(userId: string, month: string): string[];
  /**
   * 그 달의 내역을 수집 결과로 바꾼다. 있던 것은 금액·가맹점만 고치고(처음 본 시각·확인 여부 유지),
   * 결과에 없는 것은 지운다(취소). 이번에 처음 들어온 내역을 돌려준다.
   * 호출하는 쪽 트랜잭션 안에서 부른다.
   */
  replaceMonth(replacement: MonthReplacement): TransactionRecord[];
  deleteBefore(date: string): number;
  /** 카드가 바뀌었을 때: 그 사람의 내역을 모두 지운다. */
  deleteUser(userId: string): void;
}

/** 그 달의 날짜 범위: [1일, 다음 달 1일) */
const monthBounds = (month: string): [string, string] => [
  firstDay(month),
  firstDay(addMonths(month, 1)),
];

export function createWelfareTransactionRepository(db: Db): WelfareTransactionRepository {
  const keyOf = (item: TransactionRecord): string => `${item.date}:${item.approvalNo}`;

  const listMonth = (userId: string, month: string): TransactionRecord[] =>
    db
      .prepare('SELECT * FROM welfare_transactions WHERE user_id = ? AND date >= ? AND date < ?')
      .all(userId, ...monthBounds(month))
      .map(toTransaction);

  return {
    listRange: (userId, from, to) =>
      db
        .prepare(
          `SELECT * FROM welfare_transactions
           WHERE user_id = ? AND date >= ? AND date <= ? ${NEWEST_FIRST}`,
        )
        .all(userId, from, to)
        .map(toTransaction),

    listUnacknowledged: (userId, seenFrom) =>
      db
        .prepare(
          `SELECT * FROM welfare_transactions
           WHERE user_id = ? AND acknowledged_at IS NULL AND first_seen_at >= ? ${NEWEST_FIRST}`,
        )
        .all(userId, seenFrom)
        .map(toTransaction),

    hasUnacknowledged: (userId, seenFrom) =>
      db
        .prepare(
          `SELECT 1 AS found FROM welfare_transactions
           WHERE user_id = ? AND acknowledged_at IS NULL AND first_seen_at >= ? LIMIT 1`,
        )
        .get(userId, seenFrom) !== undefined,

    acknowledgeAll: (userId, at) => {
      db.prepare(
        'UPDATE welfare_transactions SET acknowledged_at = ? WHERE user_id = ? AND acknowledged_at IS NULL',
      ).run(at, userId);
    },

    usedInMonth: (userId, month) => {
      const row = db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total FROM welfare_transactions
           WHERE user_id = ? AND date >= ? AND date < ?`,
        )
        .get(userId, ...monthBounds(month));
      return row ? integer(row, 'total') : 0;
    },

    usedByMonth: (userId) =>
      new Map(
        db
          .prepare(
            `SELECT substr(date, 1, 7) AS month, SUM(amount) AS total
             FROM welfare_transactions WHERE user_id = ? GROUP BY month`,
          )
          .all(userId)
          .map((row) => [text(row, 'month'), integer(row, 'total')]),
      ),

    knownApprovalNos: (userId, month) =>
      listMonth(userId, month)
        .filter((item) => item.category !== null)
        .map((item) => item.approvalNo),

    replaceMonth: ({ userId, teamId, month, items, now, silent }) => {
      const existing = new Set(listMonth(userId, month).map(keyOf));
      const incoming = new Set(items.map(keyOf));
      const upsert = db.prepare(
        `INSERT INTO welfare_transactions
           (user_id, team_id, approval_no, date, merchant, amount, category, first_seen_at, acknowledged_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, approval_no, date) DO UPDATE SET
           merchant = excluded.merchant, amount = excluded.amount,
           category = COALESCE(excluded.category, welfare_transactions.category)`,
      );
      for (const item of items) {
        upsert.run(
          userId,
          teamId,
          item.approvalNo,
          item.date,
          item.merchant,
          item.amount,
          item.category,
          now,
          silent ? now : null,
        );
      }
      const remove = db.prepare(
        'DELETE FROM welfare_transactions WHERE user_id = ? AND approval_no = ? AND date = ?',
      );
      for (const key of existing) {
        if (incoming.has(key)) continue;
        const separator = key.indexOf(':');
        remove.run(userId, key.slice(separator + 1), key.slice(0, separator));
      }
      return items.filter((item) => !existing.has(keyOf(item)));
    },

    deleteBefore: (date) =>
      Number(db.prepare('DELETE FROM welfare_transactions WHERE date < ?').run(date).changes),

    deleteUser: (userId) => {
      db.prepare('DELETE FROM welfare_transactions WHERE user_id = ?').run(userId);
    },
  };
}
