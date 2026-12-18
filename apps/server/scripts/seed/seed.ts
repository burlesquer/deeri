import { randomUUID } from 'node:crypto';
import { LIMITS, TEAM_CODE_ALPHABET } from '@deeri/shared';
import { inTransaction, type Db } from '../../src/db/connection.js';
import { randomFromAlphabet } from '../../src/lib/crypto.js';
import { buildPlan, type PlanTeam, type PlanUser } from './plan.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** 가장 오래된 팀이 만들어진 때. 팀마다 조금씩 늦어진다. */
const OLDEST_TEAM_DAYS_AGO = 60;
const DAYS_BETWEEN_TEAMS = 4;
const ACCOUNT_AGE_DAYS = 70;
const VISIBLE_CODE_CHARACTERS = 2;
const CODE_ATTEMPTS = 200;

export class SeedCollisionError extends Error {}

export interface Tally {
  created: number;
  skipped: number;
}

export interface SeedCounts {
  users: Tally;
  teams: Tally;
  memberships: Tally;
  joinRequests: Tally;
}

export interface SeedOptions {
  now: number;
  /** 모든 시드 계정이 함께 쓰는 비밀번호의 해시 (앱의 hashPassword로 만든 것) */
  passwordHash: string;
}

interface UserState {
  id: string;
  teamId: string | null;
}

const tally = (): Tally => ({ created: 0, skipped: 0 });
const add = (target: Tally, created: boolean): void => {
  if (created) target.created += 1;
  else target.skipped += 1;
};

/** 시드가 쓰려는 로그인 ID·Slack ID를 시드가 아닌 계정이 이미 쓰고 있으면 아무것도 하지 않고 멈춘다. */
function assertNoCollisions(db: Db, users: PlanUser[]): void {
  const find = db.prepare(
    'SELECT login_id, slack_id FROM users WHERE login_id_lower = ? OR slack_id = ?',
  );
  for (const user of users) {
    for (const row of find.all(user.loginId.toLowerCase(), user.slackId)) {
      const sameAccount =
        String(row['login_id']).toLowerCase() === user.loginId.toLowerCase() &&
        row['slack_id'] === user.slackId;
      if (!sameAccount) {
        throw new SeedCollisionError(
          `A non-seed account already uses "${String(row['login_id'])}" / ${String(row['slack_id'])}, which the seed needs for ${user.loginId} / ${user.slackId}. Nothing was changed.`,
        );
      }
    }
  }
}

function userState(db: Db, loginId: string): UserState | null {
  const row = db
    .prepare('SELECT id, team_id FROM users WHERE login_id_lower = ?')
    .get(loginId.toLowerCase());
  if (!row) return null;
  return { id: String(row['id']), teamId: row['team_id'] === null ? null : String(row['team_id']) };
}

/** 새 코드. 이름이 같은 팀끼리는 가려진 코드(앞 두 글자)로도 구분되게 한다. */
function newTeamCode(db: Db, teamName: string): string {
  const sameNamePrefixes = db
    .prepare('SELECT code FROM teams WHERE name = ?')
    .all(teamName)
    .map((row) => String(row['code']).slice(0, VISIBLE_CODE_CHARACTERS));
  const taken = db.prepare('SELECT 1 AS taken FROM teams WHERE code = ?');
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const code = randomFromAlphabet(TEAM_CODE_ALPHABET, LIMITS.teamCodeLength);
    const prefixClash = sameNamePrefixes.includes(code.slice(0, VISIBLE_CODE_CHARACTERS));
    if (!prefixClash && !taken.get(code)) return code;
  }
  throw new Error('Could not generate a team code');
}

export function seedDatabase(db: Db, { now, passwordHash }: SeedOptions): SeedCounts {
  const plan = buildPlan();
  const counts: SeedCounts = {
    users: tally(),
    teams: tally(),
    memberships: tally(),
    joinRequests: tally(),
  };

  const ensureUser = (user: PlanUser): void => {
    const exists = userState(db, user.loginId) !== null;
    if (exists) {
      // 닉네임이 생기기 전에 넣은 시드 계정은 마이그레이션이 로그인 ID(앞 12자)를 닉네임으로 채웠다.
      // 그 모양 그대로일 때만 계획의 닉네임으로 바꾼다(사람이 바꾼 닉네임은 건드리지 않는다).
      db.prepare(
        `UPDATE users SET nickname = ?
         WHERE login_id_lower = ? AND nickname = substr(login_id, 1, 12)`,
      ).run(user.nickname, user.loginId.toLowerCase());
      // 이름(실명)이 생기기 전에 넣은 시드 계정은 비어 있다. 비어 있을 때만 채운다.
      db.prepare('UPDATE users SET name = ? WHERE login_id_lower = ? AND name IS NULL').run(
        user.name,
        user.loginId.toLowerCase(),
      );
    } else {
      db.prepare(
        `INSERT INTO users (id, login_id, login_id_lower, nickname, name, slack_id, password_hash, character, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        randomUUID(),
        user.loginId,
        user.loginId.toLowerCase(),
        user.nickname,
        user.name,
        user.slackId,
        passwordHash,
        JSON.stringify(user.character),
        now - ACCOUNT_AGE_DAYS * DAY_MS,
      );
    }
    add(counts.users, !exists);
  };

  const joinTeam = (userId: string, teamId: string, joinedAt: number): void => {
    db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?').run(
      teamId,
      joinedAt,
      userId,
    );
  };

  /** 팀 id를 돌려준다. 관리자가 이미 다른 팀에 있으면 이 팀은 만들지 않고 null. */
  const ensureTeam = (team: PlanTeam, createdAt: number): string | null => {
    const admin = userState(db, team.adminLoginId);
    if (!admin) return null;
    const existing = db.prepare('SELECT id FROM teams WHERE admin_user_id = ?').get(admin.id);
    if (existing || admin.teamId !== null) {
      // 부서명이 생기기 전에 넣은 시드 팀은 비어 있다. 비어 있을 때만 채운다.
      if (existing) {
        db.prepare(`UPDATE teams SET department = ? WHERE id = ? AND department = ''`).run(
          team.department,
          String(existing['id']),
        );
      }
      add(counts.teams, false);
      return existing ? String(existing['id']) : null;
    }
    const teamId = randomUUID();
    db.prepare(
      `INSERT INTO teams (id, department, name, code, admin_user_id, welfare_manager_user_id,
                          asset_manager_user_id, parking_manager_user_id, weekly_report_manager_user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      teamId,
      team.department,
      team.name,
      newTeamCode(db, team.name),
      admin.id,
      admin.id,
      admin.id,
      admin.id,
      admin.id,
      createdAt,
    );
    joinTeam(admin.id, teamId, createdAt);
    add(counts.teams, true);
    return teamId;
  };

  const hasRequest = (userId: string): boolean =>
    db.prepare('SELECT 1 AS found FROM team_join_requests WHERE user_id = ?').get(userId) !==
    undefined;

  const ensureMember = (loginId: string, teamId: string | null, joinedAt: number): void => {
    const user = userState(db, loginId);
    const canJoin = user !== null && teamId !== null && user.teamId === null && !hasRequest(user.id);
    if (canJoin) joinTeam(user.id, teamId, joinedAt);
    add(counts.memberships, canJoin);
  };

  const ensureRequest = (loginId: string, teamId: string | null, requestedAt: number): void => {
    const user = userState(db, loginId);
    const canRequest =
      user !== null && teamId !== null && user.teamId === null && !hasRequest(user.id);
    if (canRequest) {
      db.prepare(
        'INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)',
      ).run(user.id, teamId, requestedAt);
    }
    add(counts.joinRequests, canRequest);
  };

  const seedTeam = (team: PlanTeam, index: number): void => {
    const createdAt = now - (OLDEST_TEAM_DAYS_AGO - index * DAYS_BETWEEN_TEAMS) * DAY_MS;
    const teamId = ensureTeam(team, createdAt);
    // 멤버는 팀이 생긴 뒤부터 어제까지 고르게, 요청은 최근 2주에 걸쳐 흩어 놓는다.
    const step = (now - DAY_MS - createdAt) / (team.memberLoginIds.length + 1);
    team.memberLoginIds.forEach((loginId, i) =>
      ensureMember(loginId, teamId, Math.round(createdAt + (i + 1) * step)),
    );
    team.requesterLoginIds.forEach((loginId, i) =>
      ensureRequest(loginId, teamId, now - (i + 1) * 2 * DAY_MS - i * HOUR_MS),
    );
  };

  return inTransaction(db, () => {
    assertNoCollisions(db, plan.users);
    plan.users.forEach(ensureUser);
    plan.teams.forEach(seedTeam);
    return counts;
  });
}
