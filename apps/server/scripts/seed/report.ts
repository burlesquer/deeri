import type { ClearCounts } from './clear.js';
import { DEMO_ACCOUNTS, SEED_PASSWORD } from './plan.js';
import type { SeedCounts, Tally } from './seed.js';

const line = (label: string, { created, skipped }: Tally): string =>
  `  ${label.padEnd(14)} created ${String(created).padStart(3)}   already there ${String(skipped).padStart(3)}`;

export function seedReport(databasePath: string, counts: SeedCounts): string {
  const width = Math.max(...DEMO_ACCOUNTS.map((account) => account.loginId.length));
  return [
    `Seeded development data into ${databasePath} (development only; no Slack calls were made).`,
    '',
    line('users', counts.users),
    line('teams', counts.teams),
    line('memberships', counts.memberships),
    line('join requests', counts.joinRequests),
    '',
    `Log in with any of these, password: ${SEED_PASSWORD}`,
    ...DEMO_ACCOUNTS.map(
      (account) =>
        `  ${account.loginId.padEnd(width)}  ${account.nickname}  ${account.role.padEnd(5)}  ${account.shows}`,
    ),
    '',
    'Remove it all again with: npm run seed:clear -w @deeri/server',
  ].join('\n');
}

export function clearReport(databasePath: string, counts: ClearCounts): string {
  return [
    `Cleared seed data from ${databasePath}: ${counts.users} users, ${counts.teams} teams removed.`,
    ...counts.handedOver.map(
      (handover) =>
        `  kept team "${handover.teamName}" because it has real members; admin is now ${handover.newAdminLoginId}.`,
    ),
    ...(counts.realRequestsRemoved > 0
      ? [`  ${counts.realRequestsRemoved} join request(s) from real users to deleted seed teams were removed.`]
      : []),
  ].join('\n');
}
