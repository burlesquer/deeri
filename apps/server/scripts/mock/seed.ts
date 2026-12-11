import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LIMITS, TEAM_CODE_ALPHABET } from '@deeri/shared';
import { inTransaction, type Db } from '../../src/db/connection.js';
import { randomFromAlphabet } from '../../src/lib/crypto.js';
import { createCaptureStore, type CaptureStore } from '../../src/features/welfare/captureStore.js';
import { addMonths, monthNumberOf, startOfDay, today, yearOf } from '../../src/features/welfare/dates.js';
import { endsLikePng, isAcceptableCaptureSize, readPngSize } from '../../src/features/welfare/pngHeader.js';
import { drawSignature } from '../../src/features/welfare/signature.js';
import {
  lastUsableDay,
  mockMonthsOf,
  newestFirst,
  syntheticItems,
  type MockItem,
  type MockMonths,
} from './items.js';
import { latestLegacyMonth, type LegacyPerson } from './legacy.js';
import {
  MOCK_ACCOUNTS,
  MOCK_ADMIN_LOGIN,
  MOCK_GATE_BLOCKER_LOGIN,
  MOCK_TEAM,
  type MockAccount,
} from './plan.js';
import { statementPng } from './statementPng.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PNG_HEAD_BYTES = 32;

/** 관리자 계정이 이번 달에 가져야 하는 최소 내역 수(목록이 2쪽을 넘게) */
const ADMIN_MIN_CURRENT_ITEMS = 24;
const ADMIN_SYNTHETIC_PER_MONTH = 26;
const MEMBER_SYNTHETIC_PER_MONTH = 12;
/** 오늘 처음 수집된 미확인 내역(신규) / 어제 수집됐지만 확인하지 않은 내역(신규 아님) */
const ADMIN_NEW_ITEMS = 4;
const ADMIN_STALE_ITEMS = 2;

const UNSIGNED_ISSUED_AGO = 2 * HOUR;
const DEEMED_ISSUED_AGO = 70 * HOUR;
/** mock:ready가 만드는 "기한이 막 지난" 캡처 */
const JUST_DEEMED_ISSUED_AGO = 61 * HOUR;
const SIGNED_ISSUED_AGO = 5 * DAY;
const SIGNED_AGO = 4 * DAY;
/** 기한이 지난 뒤에야 도착한 지지난달 캡처 */
const LATE_CAPTURE_ISSUED_AGO = 3 * HOUR;
const OLD_CAPTURE_ISSUED_AGO = 35 * DAY;
const OLD_CAPTURE_SIGNED_AGO = 34 * DAY;

/** 서명한 캡처에 그려 넣는 지어낸 서명 */
const MOCK_SIGNATURE = [
  [
    { x: 0.62, y: 0.9 },
    { x: 0.68, y: 0.86 },
    { x: 0.72, y: 0.92 },
    { x: 0.78, y: 0.85 },
    { x: 0.86, y: 0.9 },
  ],
];

export interface MockSeedOptions {
  now: number;
  /** 모든 목업 계정이 함께 쓰는 비밀번호의 해시 */
  passwordHash: string;
  capturesDir: string;
  /** 카드번호(지어낸 것)를 서버와 같은 방식으로 암호화한다 */
  sealCard(userId: string, cardNumber: string): string;
  /** 예전 프로젝트에서 읽은 자료. 없으면 빈 배열(지어낸 자료만 쓴다) */
  legacy: readonly LegacyPerson[];
  /** 예전 캡처 그림도 쓸지. 끄면 캡처는 모두 지어낸 표 그림이다. */
  useLegacyCaptures: boolean;
}

export interface MockSeedCounts {
  users: number;
  transactions: number;
  captures: number;
  /** 예전 자료에서 가져온 것 (건수만 알린다) */
  legacyPeople: number;
  legacyTransactions: number;
  legacyCaptures: number;
}

interface Seeded {
  account: MockAccount;
  userId: string;
  /** 달(YYYY-MM)별 내역 */
  items: Map<string, MockItem[]>;
  legacy: LegacyPerson | null;
}

export function isEmptyDatabase(db: Db): boolean {
  return Number(db.prepare('SELECT COUNT(*) AS n FROM users').get()?.['n']) === 0;
}

const monthIndex = (month: string): number => yearOf(month) * 12 + monthNumberOf(month);
const pad = (value: number): string => String(value).padStart(2, '0');

/** 예전 내역을, 가장 최근 달이 이번 달에 오도록 옮긴다. 목업이 채우는 세 달 밖의 것은 버린다. */
function shiftedLegacyItems(
  person: LegacyPerson,
  delta: number,
  months: MockMonths,
  todayDate: string,
): Map<string, MockItem[]> {
  const shifted = new Map<string, MockItem[]>();
  for (const [legacyMonth, items] of person.months) {
    const month = addMonths(legacyMonth, delta);
    if (month < months.beforePrevious || month > months.current) continue;
    const lastDay = lastUsableDay(month, todayDate);
    shifted.set(
      month,
      items.map((item) => ({
        date: `${month}-${pad(Math.min(item.day, lastDay))}`,
        merchant: item.merchant,
        amount: item.amount,
        category: item.category,
      })),
    );
  }
  return shifted;
}

function syntheticMonths(index: number, months: MockMonths, todayDate: string, perMonth: number): Map<string, MockItem[]> {
  return new Map(
    [months.beforePrevious, months.previous, months.current].map((month, offset) => [
      month,
      syntheticItems(month, todayDate, perMonth, (index + 1) * 1000 + offset),
    ]),
  );
}

/** PNG로 쓸 수 있는 파일이면 그 내용, 아니면 null */
function usablePng(path: string | undefined): Buffer | null {
  if (path === undefined) return null;
  try {
    const png = readFileSync(path);
    const size = readPngSize(png.subarray(0, PNG_HEAD_BYTES));
    return size && isAcceptableCaptureSize(size) && endsLikePng(png) ? png : null;
  } catch {
    // 읽을 수 없는 그림은 없는 것으로 친다(지어낸 표 그림으로 대신한다).
    return null;
  }
}

function insertCapture(
  db: Db,
  store: CaptureStore,
  row: { teamId: string; userId: string; month: string; png: Buffer; createdAt: number; signedAt: number | null },
): void {
  const size = readPngSize(row.png.subarray(0, PNG_HEAD_BYTES));
  if (!size) throw new Error('mock capture is not a PNG');
  const file = store.write(row.teamId, row.userId, row.month, row.png, size);
  db.prepare(
    `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at, signed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(row.userId, row.teamId, row.month, file.filePath, file.width, file.height, row.createdAt, row.signedAt);
}

/** 빈 목업 DB에 팀 하나와 계정들, 복리후생비 자료를 넣는다. 날짜는 모두 now 기준이다. */
export function seedMock(db: Db, options: MockSeedOptions): MockSeedCounts {
  const { now, legacy } = options;
  const todayDate = today(now);
  const months = mockMonthsOf(todayDate);
  const dayStart = startOfDay(now);
  const store = createCaptureStore(options.capturesDir);
  const latest = latestLegacyMonth(legacy);
  const delta = latest === null ? 0 : monthIndex(months.current) - monthIndex(latest);
  const counts: MockSeedCounts = {
    users: 0,
    transactions: 0,
    captures: 0,
    legacyPeople: 0,
    legacyTransactions: 0,
    legacyCaptures: 0,
  };

  const teamId = randomUUID();
  const verified = MOCK_ACCOUNTS.filter((account) => account.cardNumber !== null);
  const seeded: Seeded[] = MOCK_ACCOUNTS.map((account) => {
    const index = verified.indexOf(account);
    const person = index >= 0 ? (legacy[index] ?? null) : null;
    const isAdmin = account.loginId === MOCK_ADMIN_LOGIN;
    const items =
      index < 0
        ? new Map<string, MockItem[]>()
        : person
          ? shiftedLegacyItems(person, delta, months, todayDate)
          : syntheticMonths(index, months, todayDate, isAdmin ? ADMIN_SYNTHETIC_PER_MONTH : MEMBER_SYNTHETIC_PER_MONTH);
    if (person) {
      counts.legacyPeople += 1;
      counts.legacyTransactions += [...items.values()].reduce((sum, list) => sum + list.length, 0);
    }
    if (isAdmin) {
      // 예전 자료가 적거나 월초여도 이번 달 목록이 2쪽을 넘도록 지어낸 내역으로 채운다.
      const current = items.get(months.current) ?? [];
      const missing = ADMIN_MIN_CURRENT_ITEMS - current.length;
      items.set(months.current, [
        ...current,
        ...(missing > 0 ? syntheticItems(months.current, todayDate, missing, 7) : []),
      ]);
    }
    return { account, userId: randomUUID(), items, legacy: person };
  });

  const insertUsers = (): void => {
    const admin = seeded.find((entry) => entry.account.loginId === MOCK_ADMIN_LOGIN);
    if (!admin) throw new Error('mock plan has no admin');
    const insert = db.prepare(
      `INSERT INTO users (id, login_id, login_id_lower, nickname, name, slack_id, password_hash, character, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const { account, userId } of seeded) {
      insert.run(
        userId,
        account.loginId,
        account.loginId.toLowerCase(),
        account.nickname,
        account.name,
        account.slackId,
        options.passwordHash,
        JSON.stringify(account.character),
        now - 90 * DAY,
      );
      counts.users += 1;
    }
    db.prepare(
      `INSERT INTO teams (id, department, name, code, admin_user_id, welfare_manager_user_id,
                          asset_manager_user_id, parking_manager_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      teamId,
      MOCK_TEAM.department,
      MOCK_TEAM.name,
      randomFromAlphabet(TEAM_CODE_ALPHABET, LIMITS.teamCodeLength),
      admin.userId,
      admin.userId,
      admin.userId,
      admin.userId,
      now - 85 * DAY,
    );
    seeded.forEach(({ account, userId }, index) => {
      if (account.inTeam) {
        db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?').run(
          teamId,
          now - 85 * DAY + index * HOUR,
          userId,
        );
      } else {
        db.prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)').run(
          userId,
          teamId,
          now - 5 * HOUR,
        );
      }
    });
    db.prepare('INSERT INTO welfare_team_credits (team_id, effective_month, amount) VALUES (?, ?, ?)').run(
      teamId,
      addMonths(months.beforePrevious, -1),
      MOCK_TEAM.monthlyCredit,
    );
    for (const { account, userId } of seeded) {
      if (account.prevBalance === null) continue;
      db.prepare(
        `INSERT INTO welfare_prev_balances (user_id, team_id, month, amount, set_by, set_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(userId, teamId, months.beforePrevious, account.prevBalance, admin.userId, now - 70 * DAY);
    }
  };

  const insertAccount = ({ account, userId }: Seeded): void => {
    if (account.cardNumber === null) return;
    const verifiedAt = now - 80 * DAY;
    db.prepare(
      `INSERT INTO welfare_accounts
         (user_id, team_id, login_id_masked, card_suffix, verified_at, first_verified_at, card_number_enc)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      userId,
      teamId,
      'mo******',
      account.cardNumber.slice(-4),
      verifiedAt,
      verifiedAt,
      options.sealCard(userId, account.cardNumber),
    );
    const failed = account.siteError ? 'SITE_ERROR' : account.blocked ? 'LOGIN_FAILED' : null;
    const collectedAt = account.blocked ? now - 3 * DAY : account.siteError ? now - 26 * HOUR : now - 25 * MINUTE;
    db.prepare(
      `INSERT INTO welfare_collect_state (user_id, team_id, last_collected_at, last_error, last_error_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(userId, teamId, collectedAt, failed, failed === null ? null : now - 50 * MINUTE);
    if (account.blocked) {
      db.prepare('INSERT INTO welfare_login_failures (user_id, count, updated_at) VALUES (?, 3, ?)').run(
        userId,
        now - 50 * MINUTE,
      );
    }
    for (const month of [months.beforePrevious, months.previous, months.current]) {
      db.prepare(
        `INSERT INTO welfare_month_state (user_id, team_id, month, collected_at, empty_pending)
         VALUES (?, ?, ?, ?, 0)`,
      ).run(userId, teamId, month, collectedAt);
    }
  };

  const insertTransactions = ({ account, userId, items }: Seeded, accountIndex: number): void => {
    const isAdmin = account.loginId === MOCK_ADMIN_LOGIN;
    const insert = db.prepare(
      `INSERT INTO welfare_transactions
         (user_id, team_id, approval_no, date, merchant, amount, category, first_seen_at, acknowledged_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const currentNewest = newestFirst(items.get(months.current) ?? []);
    const fresh = new Set(isAdmin ? currentNewest.slice(0, ADMIN_NEW_ITEMS) : []);
    const stale = new Set(isAdmin ? currentNewest.slice(ADMIN_NEW_ITEMS, ADMIN_NEW_ITEMS + ADMIN_STALE_ITEMS) : []);
    let sequence = 0;
    for (const list of items.values()) {
      for (const item of list) {
        sequence += 1;
        // 보통 내역: 결제한 날 낮에 수집됐고 확인도 마쳤다(늦어도 그제까지).
        const settledAt = Math.min(Date.parse(`${item.date}T04:00:00Z`), dayStart - 2 * DAY);
        // 신규: 오늘 수집. 자정 직후에 실행해도 오늘 0시보다 앞서지 않게 한다.
        const firstSeenAt = fresh.has(item)
          ? Math.max(dayStart, now - (sequence % ADMIN_NEW_ITEMS + 1) * 20 * MINUTE)
          : stale.has(item)
            ? dayStart - (3 + (sequence % ADMIN_STALE_ITEMS)) * HOUR
            : settledAt;
        insert.run(
          userId,
          teamId,
          String(10_000_000 + (accountIndex + 1) * 1_000_000 + sequence),
          item.date,
          item.merchant,
          item.amount,
          item.category,
          firstSeenAt,
          fresh.has(item) || stale.has(item) ? null : firstSeenAt + HOUR,
        );
        counts.transactions += 1;
      }
    }
  };

  /** 그 사람의 그 달 캡처 그림: 예전 캡처가 있으면 그것, 없으면 내역으로 그린 표 */
  const captureImage = ({ items, legacy: person }: Seeded, month: string): Buffer => {
    const legacyPng =
      options.useLegacyCaptures && person ? usablePng(person.captures.get(addMonths(month, -delta))) : null;
    if (legacyPng) counts.legacyCaptures += 1;
    return legacyPng ?? statementPng(newestFirst(items.get(month) ?? []).reverse());
  };

  const insertCaptures = (entry: Seeded): void => {
    const { account, userId } = entry;
    if (account.cardNumber === null) return;
    const add = (month: string, createdAt: number, signedAt: number | null): void => {
      const png = captureImage(entry, month);
      insertCapture(db, store, {
        teamId,
        userId,
        month,
        png: signedAt === null ? png : drawSignature(png, MOCK_SIGNATURE),
        createdAt,
        signedAt,
      });
      counts.captures += 1;
    };
    // 지지난달은 캡처 없는 사람을 기다리는 기한이 지났다. 누가 없거나 늦게 받았어도 그 달 장부는 바로 내려받을 수 있다.
    if (account.prevBalance !== null && account.olderCapture === 'signed') {
      add(months.beforePrevious, now - OLD_CAPTURE_ISSUED_AGO, now - OLD_CAPTURE_SIGNED_AGO);
    }
    if (account.prevBalance !== null && account.olderCapture === 'late') {
      add(months.beforePrevious, now - LATE_CAPTURE_ISSUED_AGO, null);
    }
    if (account.lastMonthCapture === 'unsigned') add(months.previous, now - UNSIGNED_ISSUED_AGO, null);
    if (account.lastMonthCapture === 'deemed') add(months.previous, now - DEEMED_ISSUED_AGO, null);
    if (account.lastMonthCapture === 'signed') add(months.previous, now - SIGNED_ISSUED_AGO, now - SIGNED_AGO);
  };

  return inTransaction(db, () => {
    insertUsers();
    seeded.forEach((entry, index) => {
      insertAccount(entry);
      if (entry.account.cardNumber !== null) insertTransactions(entry, index);
      insertCaptures(entry);
    });
    return counts;
  });
}

export interface ReadyResult {
  /** 장부를 막던 사람의 지난달 캡처를 어떻게 했는지 */
  blocker: 'created' | 'aged' | 'unchanged';
  /** 관리자의 서명 전 캡처를 "2시간 전 발급"으로 되돌렸는지 */
  adminReissued: boolean;
  month: string;
}

/**
 * 지난달 장부가 관리자의 서명 하나만 남도록 만든다: 캡처가 없던 사람에게 기한이 지난(서명 간주) 캡처를 주고,
 * 관리자의 서명 전 캡처는 다시 서명할 수 있게 발급 시각을 당긴다.
 */
export function makeLedgerReady(db: Db, options: { now: number; capturesDir: string }): ReadyResult {
  const { now } = options;
  const month = mockMonthsOf(today(now)).previous;
  const userOf = (loginId: string): { id: string; teamId: string } => {
    const row = db.prepare('SELECT id, team_id FROM users WHERE login_id_lower = ?').get(loginId);
    if (!row || row['team_id'] === null) throw new Error(`mock account ${loginId} is missing; run mock:reset`);
    return { id: String(row['id']), teamId: String(row['team_id']) };
  };
  const captureOf = (userId: string) =>
    db.prepare('SELECT signed_at FROM welfare_captures WHERE user_id = ? AND month = ?').get(userId, month);
  const reissue = db.prepare(
    'UPDATE welfare_captures SET created_at = ? WHERE user_id = ? AND month = ? AND signed_at IS NULL',
  );

  return inTransaction(db, () => {
    const blocker = userOf(MOCK_GATE_BLOCKER_LOGIN);
    const admin = userOf(MOCK_ADMIN_LOGIN);
    const existing = captureOf(blocker.id);
    let outcome: ReadyResult['blocker'] = 'unchanged';
    if (!existing) {
      const items = db
        .prepare(
          `SELECT date, merchant, amount, category FROM welfare_transactions
           WHERE user_id = ? AND substr(date, 1, 7) = ? ORDER BY date`,
        )
        .all(blocker.id, month)
        .map((row) => ({
          date: String(row['date']),
          merchant: String(row['merchant']),
          amount: Number(row['amount']),
          category: row['category'] === null ? null : String(row['category']),
        }));
      insertCapture(db, createCaptureStore(options.capturesDir), {
        teamId: blocker.teamId,
        userId: blocker.id,
        month,
        png: statementPng(items),
        createdAt: now - JUST_DEEMED_ISSUED_AGO,
        signedAt: null,
      });
      outcome = 'created';
    } else if (existing['signed_at'] === null) {
      reissue.run(now - JUST_DEEMED_ISSUED_AGO, blocker.id, month);
      outcome = 'aged';
    }
    const adminCapture = captureOf(admin.id);
    const adminReissued = adminCapture !== undefined && adminCapture['signed_at'] === null;
    if (adminReissued) reissue.run(now - UNSIGNED_ISSUED_AGO, admin.id, month);
    return { blocker: outcome, adminReissued, month };
  });
}
