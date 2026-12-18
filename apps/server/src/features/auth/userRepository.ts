import { characterSchema, type Character, type TeamRole } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

export interface TeamMembership {
  teamId: string;
  /** 저장하지 않는다. teams.admin_user_id가 이 사용자면 admin이다. */
  role: TeamRole;
  /** 저장하지 않는다. teams.welfare_manager_user_id가 이 사용자면 복후비 관리자다. */
  welfareManager: boolean;
  /** 저장하지 않는다. teams.asset_manager_user_id가 이 사용자면 자산 관리자다. */
  assetManager: boolean;
  /** 저장하지 않는다. teams.parking_manager_user_id가 이 사용자면 주차 관리자다. */
  parkingManager: boolean;
  /** 저장하지 않는다. teams.weekly_report_manager_user_id가 이 사용자면 주간보고서 관리자다. */
  weeklyReportManager: boolean;
  joinedAt: number;
}

export interface UserRecord {
  id: string;
  loginId: string;
  /** 팀원에게 보이는 이름. 중복될 수 있다. */
  nickname: string;
  /** 이름(실명). 예전에 가입해 아직 입력하지 않은 사람은 null */
  name: string | null;
  slackId: string;
  passwordHash: string;
  character: Character;
  membership: TeamMembership | null;
  createdAt: number;
}

/** 가입할 때 넣는 값. 팀은 가입 뒤에 만들거나 들어간다. */
export type NewUser = Omit<UserRecord, 'membership'>;

const SELECT_USER = `
  SELECT u.*, (t.admin_user_id = u.id) AS is_admin,
         (t.welfare_manager_user_id = u.id) AS is_welfare_manager,
         (t.asset_manager_user_id = u.id) AS is_asset_manager,
         (t.parking_manager_user_id = u.id) AS is_parking_manager,
         (t.weekly_report_manager_user_id = u.id) AS is_weekly_report_manager
  FROM users u LEFT JOIN teams t ON t.id = u.team_id`;

function toMembership(row: Row): TeamMembership | null {
  const teamId = nullableText(row, 'team_id');
  const joinedAt = nullableInteger(row, 'joined_at');
  if (teamId === null || joinedAt === null) return null;
  return {
    teamId,
    role: integer(row, 'is_admin') === 1 ? 'admin' : 'member',
    welfareManager: integer(row, 'is_welfare_manager') === 1,
    assetManager: integer(row, 'is_asset_manager') === 1,
    parkingManager: integer(row, 'is_parking_manager') === 1,
    weeklyReportManager: integer(row, 'is_weekly_report_manager') === 1,
    joinedAt,
  };
}

function toUser(row: Row): UserRecord {
  return {
    id: text(row, 'id'),
    loginId: text(row, 'login_id'),
    nickname: text(row, 'nickname'),
    name: nullableText(row, 'name'),
    slackId: text(row, 'slack_id'),
    passwordHash: text(row, 'password_hash'),
    character: characterSchema.parse(JSON.parse(text(row, 'character'))),
    membership: toMembership(row),
    createdAt: integer(row, 'created_at'),
  };
}

export interface UserRepository {
  findById(id: string): UserRecord | null;
  findByLoginId(loginId: string): UserRecord | null;
  findBySlackId(slackId: string): UserRecord | null;
  /** 관리자 먼저, 그다음 가입 순 */
  listByTeam(teamId: string): UserRecord[];
  insert(user: NewUser): void;
  updatePasswordHash(id: string, passwordHash: string): void;
  updateCharacter(id: string, character: Character): void;
  updateProfile(id: string, profile: { nickname: string; name: string }): void;
  /** 세션·가입 요청·팀 코드 실패 기록은 ON DELETE CASCADE로 함께 지워진다. 팀 관리자면 실패한다. */
  delete(id: string): void;
  joinTeam(id: string, teamId: string, joinedAt: number): void;
  leaveTeam(id: string): void;
}

export function createUserRepository(db: Db): UserRepository {
  const findOne = (column: string, value: string): UserRecord | null => {
    const row = db.prepare(`${SELECT_USER} WHERE u.${column} = ?`).get(value);
    return row ? toUser(row) : null;
  };

  return {
    findById: (id) => findOne('id', id),
    findByLoginId: (loginId) => findOne('login_id_lower', loginId.toLowerCase()),
    findBySlackId: (slackId) => findOne('slack_id', slackId),

    listByTeam: (teamId) =>
      db
        .prepare(
          `${SELECT_USER} WHERE u.team_id = ?
           ORDER BY is_admin DESC, u.joined_at ASC, u.rowid ASC`,
        )
        .all(teamId)
        .map(toUser),

    insert: (user) => {
      db.prepare(
        `INSERT INTO users (id, login_id, login_id_lower, nickname, name, slack_id, password_hash, character, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        user.id,
        user.loginId,
        user.loginId.toLowerCase(),
        user.nickname,
        user.name,
        user.slackId,
        user.passwordHash,
        JSON.stringify(user.character),
        user.createdAt,
      );
    },

    updatePasswordHash: (id, passwordHash) => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
    },

    updateCharacter: (id, character) => {
      db.prepare('UPDATE users SET character = ? WHERE id = ?').run(JSON.stringify(character), id);
    },

    updateProfile: (id, { nickname, name }) => {
      db.prepare('UPDATE users SET nickname = ?, name = ? WHERE id = ?').run(nickname, name, id);
    },

    delete: (id) => {
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
    },

    leaveTeam: (id) => {
      db.prepare('UPDATE users SET team_id = NULL, joined_at = NULL WHERE id = ?').run(id);
    },

    joinTeam: (id, teamId, joinedAt) => {
      db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?').run(
        teamId,
        joinedAt,
        id,
      );
    },
  };
}
