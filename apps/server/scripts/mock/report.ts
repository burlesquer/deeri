import { formatCardNumber } from '@deeri/shared';
import { MOCK_HOST, MOCK_PORT } from './env.js';
import { MOCK_ACCOUNTS, MOCK_PASSWORD, type MockAccount } from './plan.js';
import type { MockSeedCounts, ReadyResult } from './seed.js';

/** 로그인 안내. 카드번호는 모두 지어낸 것이라 찍어도 된다(PC에서 다시 인증할 때 같은 번호를 넣어야 자료가 유지된다). */
export function accountsReport(accounts: readonly MockAccount[] = MOCK_ACCOUNTS): string {
  const width = Math.max(...accounts.map((account) => account.loginId.length));
  return [
    `Mock server: http://${MOCK_HOST}:${MOCK_PORT}   password for every account: ${MOCK_PASSWORD}`,
    ...accounts.map((account) => {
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

export function readyReport({ signed, adminWaiting, month }: ReadyResult): string {
  return [
    `Collection for ${month}: signed on behalf of ${signed} members; ${adminWaiting ? 'only mock_admin is left' : 'mock_admin has already signed'}.`,
    'Sign the capture as mock_admin in the app to finish the collection. The ledger can be downloaded at any time.',
  ].join('\n');
}
