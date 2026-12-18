import type { Db } from '../../src/db/connection.js';
import { createMockActor } from './actor.js';
import { seedAssets } from './assets.js';
import { MOCK_ACCOUNTS } from './plan.js';
import { seedWeeklyReport } from './weeklyReport.js';

const MINUTE = 60 * 1000;

/** 취합을 모두 요청한 뒤에 팀에 들어온 사람: 어느 취합의 대상도 아니다. */
function joinLate(db: Db, now: number): void {
  const teamId = db.prepare('SELECT id FROM teams').get()?.['id'];
  for (const { loginId } of MOCK_ACCOUNTS.filter((account) => account.joinsLate)) {
    db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE login_id_lower = ?').run(
      String(teamId),
      now - MINUTE,
      loginId.toLowerCase(),
    );
  }
}

/** 자산과 주간보고서의 취합. seedMock이 팀과 계정을 만든 다음에 부른다. */
export async function seedCollections(db: Db, now: number, secretKey?: Buffer): Promise<void> {
  const people = MOCK_ACCOUNTS.filter((account) => account.inTeam && !account.joinsLate).map(({ loginId }) => loginId);
  const actor = await createMockActor(db, secretKey);
  try {
    await seedAssets(actor, people, now);
    await seedWeeklyReport(actor, people, now);
  } finally {
    await actor.close();
  }
  joinLate(db, now);
}
