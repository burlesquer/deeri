import type { Db } from '../../db/connection.js';
import { integer, nullableText, text, type Row } from '../../db/row.js';

/** 인증된 우리카드 계정. 아이디는 PC가 가려서 보낸 값뿐이고, 비밀번호는 서버에 없다. */
export interface WelfareAccountRecord {
  userId: string;
  teamId: string;
  loginIdMasked: string;
  cardSuffix: string;
  /** 카드번호 전체의 암호문(사용자 아이디에 묶인다). 전체 번호를 받기 전에 인증한 계정은 null */
  cardNumberEnc: string | null;
  verifiedAt: number;
  /** 이 카드로 처음 인증한 때 */
  firstVerifiedAt: number;
}

function toAccount(row: Row): WelfareAccountRecord {
  return {
    userId: text(row, 'user_id'),
    teamId: text(row, 'team_id'),
    loginIdMasked: text(row, 'login_id_masked'),
    cardSuffix: text(row, 'card_suffix'),
    cardNumberEnc: nullableText(row, 'card_number_enc'),
    verifiedAt: integer(row, 'verified_at'),
    firstVerifiedAt: integer(row, 'first_verified_at'),
  };
}

/** 인증을 해제한 사람이 마지막으로 인증했던 카드. 남겨 둔 내역·캡처가 이 카드의 것이다. */
export type ReleasedCardRecord = Pick<WelfareAccountRecord, 'userId' | 'cardSuffix' | 'cardNumberEnc'>;

export interface WelfareAccountRepository {
  find(userId: string): WelfareAccountRecord | null;
  /** 인증된 순 */
  listByTeam(teamId: string): WelfareAccountRecord[];
  listAll(): WelfareAccountRecord[];
  save(account: WelfareAccountRecord): void;
  /** 인증 해제: 계정 행을 지우고, 어느 카드였는지만 따로 남긴다. 로그인 실패 횟수는 건드리지 않는다. */
  release(userId: string, at: number): void;
  /** 해제하며 남긴 카드. 해제한 적이 없거나 그 뒤 다시 인증했으면 null */
  released(userId: string): ReleasedCardRecord | null;
  forgetReleased(userId: string): void;
  /** 연속 로그인 실패 횟수 (팀과 무관하게 사람에 걸려 있다) */
  loginFailures(userId: string): number;
  /** 하나 올리고 올린 뒤의 횟수를 돌려준다. */
  addLoginFailure(userId: string, at: number): number;
  clearLoginFailures(userId: string): void;
}

export function createWelfareAccountRepository(db: Db): WelfareAccountRepository {
  const loginFailures = (userId: string): number => {
    const row = db.prepare('SELECT count FROM welfare_login_failures WHERE user_id = ?').get(userId);
    return row ? integer(row, 'count') : 0;
  };

  return {
    find: (userId) => {
      const row = db.prepare('SELECT * FROM welfare_accounts WHERE user_id = ?').get(userId);
      return row ? toAccount(row) : null;
    },

    listByTeam: (teamId) =>
      db
        .prepare('SELECT * FROM welfare_accounts WHERE team_id = ? ORDER BY verified_at, user_id')
        .all(teamId)
        .map(toAccount),

    listAll: () =>
      db
        .prepare('SELECT * FROM welfare_accounts ORDER BY team_id, verified_at, user_id')
        .all()
        .map(toAccount),

    save: (account) => {
      db.prepare(
        `INSERT INTO welfare_accounts
           (user_id, team_id, login_id_masked, card_suffix, card_number_enc, verified_at, first_verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           team_id = excluded.team_id, login_id_masked = excluded.login_id_masked,
           card_suffix = excluded.card_suffix, card_number_enc = excluded.card_number_enc,
           verified_at = excluded.verified_at,
           first_verified_at = excluded.first_verified_at`,
      ).run(
        account.userId,
        account.teamId,
        account.loginIdMasked,
        account.cardSuffix,
        account.cardNumberEnc,
        account.verifiedAt,
        account.firstVerifiedAt,
      );
    },

    release: (userId, at) => {
      db.prepare(
        `INSERT INTO welfare_released_cards (user_id, team_id, card_suffix, card_number_enc, released_at)
           SELECT user_id, team_id, card_suffix, card_number_enc, ? FROM welfare_accounts WHERE user_id = ?
         ON CONFLICT (user_id) DO UPDATE SET
           team_id = excluded.team_id, card_suffix = excluded.card_suffix,
           card_number_enc = excluded.card_number_enc, released_at = excluded.released_at`,
      ).run(at, userId);
      db.prepare('DELETE FROM welfare_accounts WHERE user_id = ?').run(userId);
    },

    released: (userId) => {
      const row = db
        .prepare('SELECT user_id, card_suffix, card_number_enc FROM welfare_released_cards WHERE user_id = ?')
        .get(userId);
      if (!row) return null;
      return {
        userId: text(row, 'user_id'),
        cardSuffix: text(row, 'card_suffix'),
        cardNumberEnc: nullableText(row, 'card_number_enc'),
      };
    },

    forgetReleased: (userId) => {
      db.prepare('DELETE FROM welfare_released_cards WHERE user_id = ?').run(userId);
    },

    loginFailures,

    addLoginFailure: (userId, at) => {
      db.prepare(
        `INSERT INTO welfare_login_failures (user_id, count, updated_at) VALUES (?, 1, ?)
         ON CONFLICT (user_id) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`,
      ).run(userId, at);
      return loginFailures(userId);
    },

    clearLoginFailures: (userId) => {
      db.prepare('DELETE FROM welfare_login_failures WHERE user_id = ?').run(userId);
    },
  };
}
