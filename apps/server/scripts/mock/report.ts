import { formatCardNumber } from '@deeri/shared';
import { kstTime } from '../../src/features/welfare/dates.js';
import { MOCK_HOST, MOCK_PORT } from './env.js';
import { MOCK_ACCOUNTS, MOCK_PASSWORD } from './plan.js';
import type { MockSeedCounts, ReadyResult } from './seed.js';

/** 로그인 안내. 카드번호는 모두 지어낸 것이라 찍어도 된다(PC에서 다시 인증할 때 같은 번호를 넣어야 자료가 유지된다). */
export function accountsReport(mockNow: number): string {
  const width = Math.max(...MOCK_ACCOUNTS.map((account) => account.loginId.length));
  const { date, hour, minute } = kstTime(mockNow);
  const clock = `${date} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} KST`;
  return [
    `Mock server: http://${MOCK_HOST}:${MOCK_PORT}   password for every account: ${MOCK_PASSWORD}`,
    `Mock clock: ${clock} (starts on the 2nd of the month at 10:00 when the data is seeded, then runs at normal speed)`,
    ...MOCK_ACCOUNTS.map((account) => {
      const cardNumber = account.cardNumber === null ? '-'.repeat(19) : formatCardNumber(account.cardNumber);
      return `  ${account.loginId.padEnd(width)}  ${cardNumber}  ${account.nickname} - ${account.shows}`;
    }),
  ].join('\n');
}

/** 예전 자료는 건수만 알린다(값은 찍지 않는다). */
export function seedReport(databasePath: string, counts: MockSeedCounts): string {
  const legacy =
    counts.legacyPeople === 0
      ? 'legacy data: not used (synthetic data only)'
      : `legacy data: imported ${counts.legacyTransactions} transactions and ${counts.legacyCaptures} capture images for ${counts.legacyPeople} members`;
  return [
    `Seeded the mock database ${databasePath}: ${counts.users} accounts, ${counts.transactions} transactions, ${counts.captures} captures.`,
    `  ${legacy}`,
  ].join('\n');
}

export function readyReport(result: ReadyResult): string {
  const blocker = {
    created: 'mock_member3 now has a capture whose signing window has passed (deemed)',
    aged: "mock_member3's unsigned capture was moved past its signing window (deemed)",
    unchanged: "mock_member3's capture was already signed",
  }[result.blocker];
  const admin = result.adminReissued
    ? "mock_admin's capture can be signed again (issued 2 hours ago)"
    : "mock_admin's capture is already signed (or missing)";
  return [
    `Ledger gate for ${result.month}: ${blocker}; ${admin}.`,
    'Sign the capture as mock_admin in the app, then download the ledger.',
  ].join('\n');
}
