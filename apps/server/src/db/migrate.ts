import { inTransaction, type Db } from './connection.js';

/** 배열 인덱스 + 1 이 스키마 버전(PRAGMA user_version)이다. 기존 항목은 수정하지 말고 뒤에 추가한다. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE teams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    created_by_slack_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX teams_created_by ON teams (created_by_slack_id);

  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    login_id TEXT NOT NULL,
    login_id_lower TEXT NOT NULL UNIQUE,
    slack_id TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('personal', 'team')),
    character TEXT NOT NULL,
    team_id TEXT REFERENCES teams (id),
    team_role TEXT CHECK (team_role IN ('admin', 'member')),
    joined_at INTEGER,
    created_at INTEGER NOT NULL,
    CHECK ((team_id IS NULL) = (team_role IS NULL)),
    CHECK ((account_type = 'team') = (team_id IS NOT NULL))
  );
  CREATE INDEX users_team ON users (team_id);
  -- 팀마다 관리자는 한 명뿐이다.
  CREATE UNIQUE INDEX users_one_admin_per_team ON users (team_id) WHERE team_role = 'admin';

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions (user_id);

  CREATE TABLE verification_codes (
    slack_id TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'reset')),
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (slack_id, purpose)
  );

  CREATE TABLE verification_tokens (
    token_hash TEXT PRIMARY KEY,
    slack_id TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'reset')),
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER
  );
  `,
  `
  -- 코드를 다시 받아도 초기화되지 않는 요청·실패 기록 (시간당 한도 계산용)
  CREATE TABLE verification_events (
    slack_id TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'reset')),
    kind TEXT NOT NULL CHECK (kind IN ('request', 'failed_confirm')),
    occurred_at INTEGER NOT NULL
  );
  CREATE INDEX verification_events_lookup ON verification_events (slack_id, kind, occurred_at);
  `,
  `
  -- 계정 유형(personal/team) 구분을 없앤다. account_type이 CHECK 제약에 쓰여 DROP COLUMN이 안 되므로
  -- 테이블을 다시 만든다. (migrate가 이 동안 foreign_keys를 꺼서 sessions가 CASCADE로 지워지지 않는다.)
  CREATE TABLE users_new (
    id TEXT PRIMARY KEY,
    login_id TEXT NOT NULL,
    login_id_lower TEXT NOT NULL UNIQUE,
    slack_id TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    character TEXT NOT NULL,
    team_id TEXT REFERENCES teams (id),
    team_role TEXT CHECK (team_role IN ('admin', 'member')),
    joined_at INTEGER,
    created_at INTEGER NOT NULL,
    CHECK ((team_id IS NULL) = (team_role IS NULL)),
    CHECK ((team_id IS NULL) = (joined_at IS NULL))
  );
  INSERT INTO users_new (id, login_id, login_id_lower, slack_id, password_hash, character,
                         team_id, team_role, joined_at, created_at)
    SELECT id, login_id, login_id_lower, slack_id, password_hash, character,
           team_id, team_role, CASE WHEN team_id IS NULL THEN NULL ELSE COALESCE(joined_at, created_at) END,
           created_at
    FROM users;
  DROP TABLE users;
  ALTER TABLE users_new RENAME TO users;
  CREATE INDEX users_team ON users (team_id);
  CREATE UNIQUE INDEX users_one_admin_per_team ON users (team_id) WHERE team_role = 'admin';
  `,
  `
  -- 팀은 이제 /teams/create 로만 생기고 만든 사람이 관리자다. "발급만 된 팀" 개념을 없앤다.
  -- 관리자를 teams.admin_user_id(NOT NULL)로 옮겨, 관리자 없는 팀이나 관리자가 둘인 팀이 스키마상 존재할 수 없게 한다.
  -- (users.team_role은 없앤다. 역할은 admin_user_id에서 나온다.)
  UPDATE users SET team_id = NULL, team_role = NULL, joined_at = NULL
    WHERE team_id IN (
      SELECT id FROM teams
      WHERE NOT EXISTS (SELECT 1 FROM users a WHERE a.team_id = teams.id AND a.team_role = 'admin')
    );
  DELETE FROM teams
    WHERE NOT EXISTS (SELECT 1 FROM users a WHERE a.team_id = teams.id AND a.team_role = 'admin');

  CREATE TABLE teams_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    admin_user_id TEXT NOT NULL UNIQUE REFERENCES users (id),
    created_at INTEGER NOT NULL
  );
  INSERT INTO teams_new (id, name, code, admin_user_id, created_at)
    SELECT t.id, t.name, t.code,
           (SELECT a.id FROM users a WHERE a.team_id = t.id AND a.team_role = 'admin'),
           t.created_at
    FROM teams t;

  CREATE TABLE users_new (
    id TEXT PRIMARY KEY,
    login_id TEXT NOT NULL,
    login_id_lower TEXT NOT NULL UNIQUE,
    slack_id TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    character TEXT NOT NULL,
    team_id TEXT REFERENCES teams (id),
    joined_at INTEGER,
    created_at INTEGER NOT NULL,
    CHECK ((team_id IS NULL) = (joined_at IS NULL))
  );
  INSERT INTO users_new (id, login_id, login_id_lower, slack_id, password_hash, character,
                         team_id, joined_at, created_at)
    SELECT id, login_id, login_id_lower, slack_id, password_hash, character,
           team_id, joined_at, created_at
    FROM users;

  DROP TABLE users;
  DROP TABLE teams;
  ALTER TABLE teams_new RENAME TO teams;
  ALTER TABLE users_new RENAME TO users;
  CREATE INDEX users_team ON users (team_id);
  `,
  `
  -- 팀 가입 요청(관리자 승인 대기). user_id가 기본 키라 사용자당 대기 요청은 하나뿐이다.
  CREATE TABLE team_join_requests (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    requested_at INTEGER NOT NULL
  );
  CREATE INDEX team_join_requests_team ON team_join_requests (team_id, requested_at);
  `,
  `
  -- 팀 코드로 가입을 요청했는데 코드가 틀린 기록. 사용자별로 최근 한 시간 횟수를 제한하는 데 쓴다.
  CREATE TABLE team_code_failures (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    occurred_at INTEGER NOT NULL
  );
  CREATE INDEX team_code_failures_user ON team_code_failures (user_id, occurred_at);
  `,
  `
  -- 계정별 로그인 실패 기록. login_key는 소문자로 바꾼 로그인 아이디 문자열이다(없는 아이디도 똑같이 센다).
  CREATE TABLE login_failures (
    id INTEGER PRIMARY KEY,
    login_key TEXT NOT NULL,
    occurred_at INTEGER NOT NULL
  );
  CREATE INDEX login_failures_key ON login_failures (login_key, occurred_at);
  `,
  `
  -- 닉네임: 팀원에게 보이는 이름. 중복을 허용하므로 유일 인덱스가 없다.
  -- 기존 사용자는 로그인 아이디(앞 12자)를 닉네임으로 받는다. 기본값 ''은 ADD COLUMN 때문에만 있고, 서버는 항상 값을 넣는다.
  ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT '';
  UPDATE users SET nickname = substr(login_id, 1, 12);
  `,
  `
  -- 가입 중 아이디 중복 확인을 이 인증 토큰으로 몇 번 했는지. 토큰당 횟수를 제한하는 데 쓴다.
  ALTER TABLE verification_tokens ADD COLUMN login_id_checks INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- 복후비 관리자: 팀 관리자와 별개의 역할. 팀마다 정확히 한 명(NOT NULL)이고, 기존 팀은 관리자가 맡는다.
  -- NOT NULL + REFERENCES 컬럼은 ADD COLUMN으로 넣을 수 없어 테이블을 다시 만든다. (migrate가 이 동안 foreign_keys를 끈다.)
  CREATE TABLE teams_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    admin_user_id TEXT NOT NULL UNIQUE REFERENCES users (id),
    welfare_manager_user_id TEXT NOT NULL REFERENCES users (id),
    created_at INTEGER NOT NULL
  );
  INSERT INTO teams_new (id, name, code, admin_user_id, welfare_manager_user_id, created_at)
    SELECT id, name, code, admin_user_id, admin_user_id, created_at FROM teams;
  DROP TABLE teams;
  ALTER TABLE teams_new RENAME TO teams;
  `,
  `
  -- 복리후생비(복후비). 사용자별 행은 모두 user_id/team_id에 걸려 있어 탈퇴·팀 삭제 때 함께 지워진다.
  -- 우리카드 아이디/비밀번호는 AES-256-GCM으로 암호화한 값(v1:iv:tag:ciphertext)만 저장한다.
  CREATE TABLE welfare_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    login_id_enc TEXT NOT NULL,
    password_enc TEXT NOT NULL,
    card_suffix TEXT NOT NULL,
    verified_at INTEGER NOT NULL
  );
  CREATE INDEX welfare_accounts_team ON welfare_accounts (team_id);

  -- 한 달치 수집 결과가 그 달의 행 집합을 통째로 대신한다. acknowledged_at이 NULL이면 "신규".
  CREATE TABLE welfare_transactions (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    approval_no TEXT NOT NULL,
    date TEXT NOT NULL,
    merchant TEXT NOT NULL,
    amount INTEGER NOT NULL,
    category TEXT,
    first_seen_at INTEGER NOT NULL,
    acknowledged_at INTEGER,
    PRIMARY KEY (user_id, approval_no, date)
  );
  CREATE INDEX welfare_transactions_user_date ON welfare_transactions (user_id, date);
  CREATE INDEX welfare_transactions_team ON welfare_transactions (team_id);

  -- first_pending = 1: (재)인증 뒤 첫 수집. 이때 들어오는 내역은 신규로 치지 않는다.
  CREATE TABLE welfare_collect_state (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    last_collected_at INTEGER,
    last_error TEXT,
    first_pending INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE welfare_captures (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    file_path TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    signed_at INTEGER,
    PRIMARY KEY (user_id, month)
  );
  CREATE INDEX welfare_captures_team ON welfare_captures (team_id);

  -- 행이 없으면 알림은 모두 꺼진 것이다.
  CREATE TABLE welfare_alarms (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    briefing INTEGER NOT NULL DEFAULT 0,
    new_items INTEGER NOT NULL DEFAULT 0,
    capture INTEGER NOT NULL DEFAULT 0
  );

  -- 복후비 관리자가 기입한 전월 잔액. month는 기입한 달이고, amount는 그 달의 전월 잔액이다.
  CREATE TABLE welfare_prev_balances (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    amount INTEGER NOT NULL,
    set_by TEXT NOT NULL,
    set_at INTEGER NOT NULL
  );

  -- 어떤 달의 크레딧 = effective_month가 그 달 이하인 행 중 가장 최근 것. 없으면 기본값.
  CREATE TABLE welfare_team_credits (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    effective_month TEXT NOT NULL,
    amount INTEGER NOT NULL,
    PRIMARY KEY (team_id, effective_month)
  );

  -- 팀 전용 수집 서버(워커)의 포트. 팀 하나에 포트 하나, 포트 하나에 팀 하나.
  CREATE TABLE welfare_workers (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    port INTEGER NOT NULL UNIQUE
  );

  -- 팀 전용 슬랙 봇 토큰(암호화). 확인을 마친 토큰만 들어온다. token_tail은 가려서 보여 줄 끝 4글자.
  CREATE TABLE welfare_team_slack (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    token_enc TEXT NOT NULL,
    token_tail TEXT NOT NULL,
    bot_name TEXT NOT NULL,
    workspace TEXT NOT NULL,
    verified_at INTEGER NOT NULL,
    last_error TEXT
  );

  -- 예약 작업(브리핑·캡처·정리)을 이미 돌렸는지 표시. 서버가 꺼져 있던 동안 놓친 작업을 따라잡는 데 쓴다.
  CREATE TABLE welfare_job_runs (
    job TEXT NOT NULL,
    run_key TEXT NOT NULL,
    ran_at INTEGER NOT NULL,
    PRIMARY KEY (job, run_key)
  );

  -- 우리카드 인증 실패 기록. 사용자별로 최근 한 시간 횟수를 제한한다(비밀번호 오류가 쌓이면 카드 계정이 잠긴다).
  CREATE TABLE welfare_verify_failures (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    occurred_at INTEGER NOT NULL
  );
  CREATE INDEX welfare_verify_failures_user ON welfare_verify_failures (user_id, occurred_at);
  `,
  `
  -- 수집을 서버가 아니라 각자의 PC가 한다. 서버는 우리카드 아이디/비밀번호를 더 이상 갖지 않는다.
  -- 팀 워커도, 서버 쪽 인증 시도 기록도 없어진다.
  DROP TABLE welfare_workers;
  DROP TABLE welfare_verify_failures;

  -- 암호화된 아이디/비밀번호를 버린다. 가린 아이디는 PC가 알려 준 값만 저장하므로,
  -- 이미 있던 계정은 '**'로 남고 그 PC에서 다시 인증하면 채워진다.
  -- first_verified_at: 처음 인증한 때(카드가 바뀌면 새로 잡는다). 어느 달부터 캡처를 요청할지 정한다.
  CREATE TABLE welfare_accounts_new (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    login_id_masked TEXT NOT NULL,
    card_suffix TEXT NOT NULL,
    verified_at INTEGER NOT NULL,
    first_verified_at INTEGER NOT NULL
  );
  INSERT INTO welfare_accounts_new (user_id, team_id, login_id_masked, card_suffix, verified_at, first_verified_at)
    SELECT user_id, team_id, '**', card_suffix, verified_at, verified_at FROM welfare_accounts;
  DROP TABLE welfare_accounts;
  ALTER TABLE welfare_accounts_new RENAME TO welfare_accounts;
  CREATE INDEX welfare_accounts_team ON welfare_accounts (team_id);

  -- 마지막 수집 시각과, PC가 알려 온 마지막 실패(이유·시각). 성공하면 실패는 지워진다.
  CREATE TABLE welfare_collect_state_new (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    last_collected_at INTEGER,
    last_error TEXT,
    last_error_at INTEGER
  );
  INSERT INTO welfare_collect_state_new (user_id, team_id, last_collected_at)
    SELECT user_id, team_id, last_collected_at FROM welfare_collect_state;
  DROP TABLE welfare_collect_state;
  ALTER TABLE welfare_collect_state_new RENAME TO welfare_collect_state;

  -- 달별 수집 표시. collected_at: 그 달을 마지막으로 올린 때((재)인증 뒤 첫 올리기를 조용히 넣는 데 쓴다).
  -- empty_pending = 1: 내역이 있던 달에 빈 결과가 한 번 왔다. 연달아 한 번 더 비어야 지운다.
  CREATE TABLE welfare_month_state (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    collected_at INTEGER,
    empty_pending INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, month)
  );

  -- 연속 로그인 실패 횟수. 팀이 아니라 사람에 걸려 있어 팀을 옮겨도 이어진다. 인증에 성공하면 지운다.
  CREATE TABLE welfare_login_failures (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    count INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  -- 팀 슬랙 토큰 암호문에 팀 아이디를 묶기로 했다(다른 팀 행으로 옮겨 붙일 수 없게).
  -- 예전 암호문은 새 방식으로 읽을 수 없으므로 표를 새로 만든다. 복후비 관리자가 토큰을 다시 등록해야 한다.
  -- (DELETE가 아니라 다시 만드는 이유: 개발 중 이 표가 생기기 전의 11번으로 올라간 DB도 여기서 맞춰진다.)
  DROP TABLE IF EXISTS welfare_team_slack;
  CREATE TABLE welfare_team_slack (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    token_enc TEXT NOT NULL,
    token_tail TEXT NOT NULL,
    bot_name TEXT NOT NULL,
    workspace TEXT NOT NULL,
    verified_at INTEGER NOT NULL,
    last_error TEXT
  );
  `,
  `
  -- 이름(실명). 닉네임과 별개로 장부의 '이름'·'담당자' 칸에 찍는다. 예전에 가입한 사람은 고칠 때까지 NULL이다.
  ALTER TABLE users ADD COLUMN name TEXT;

  -- 부서명. 팀은 부서 아래에 있다. 예전 팀은 빈 문자열이고 팀 관리자가 채운다.
  ALTER TABLE teams ADD COLUMN department TEXT NOT NULL DEFAULT '';

  -- 카드번호 전체(암호문, 사용자 아이디에 묶인다). 장부에 찍는다. 이전에 인증한 계정은 NULL이고 끝 4자리만 안다.
  ALTER TABLE welfare_accounts ADD COLUMN card_number_enc TEXT;
  `,
  `
  -- 자산 관리자: 복후비 관리자와 같은 규칙의 역할. 팀마다 정확히 한 명(NOT NULL)이고, 기존 팀은 관리자가 맡는다.
  -- NOT NULL + REFERENCES 컬럼은 ADD COLUMN으로 넣을 수 없어 테이블을 다시 만든다. (migrate가 이 동안 foreign_keys를 끈다.)
  CREATE TABLE teams_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    admin_user_id TEXT NOT NULL UNIQUE REFERENCES users (id),
    welfare_manager_user_id TEXT NOT NULL REFERENCES users (id),
    asset_manager_user_id TEXT NOT NULL REFERENCES users (id),
    created_at INTEGER NOT NULL,
    department TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO teams_new (id, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
                         created_at, department)
    SELECT id, name, code, admin_user_id, welfare_manager_user_id, admin_user_id, created_at, department
    FROM teams;
  DROP TABLE teams;
  ALTER TABLE teams_new RENAME TO teams;

  -- 팀 자산. 구분·용도 드롭다운 목록(JSON 배열). 행이 없으면 기본 목록을 쓴다.
  CREATE TABLE asset_options (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    categories TEXT NOT NULL,
    purposes TEXT NOT NULL
  );

  -- 자산 한 건. owner_user_id가 NULL이면 공용이다. 팀을 떠난 사람의 자산은 지워지고 공용은 팀에 남는다.
  CREATE TABLE asset_items (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    owner_user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    asset_code TEXT NOT NULL,
    purpose TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX asset_items_team ON asset_items (team_id, owner_user_id);

  -- 자산코드 재발급이 필요한 자산 한 건. 비운 칸은 빈 문자열이다.
  CREATE TABLE asset_reissues (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    owner_user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    asset_code TEXT NOT NULL,
    request TEXT NOT NULL,
    serial TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX asset_reissues_team ON asset_reissues (team_id, owner_user_id);

  -- 취합 알림 한 번. 새로 보내면 그 팀의 지난 취합은 지워진다. 기한은 저장하지 않고 requested_at에서 계산한다.
  CREATE TABLE asset_collections (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    requested_at INTEGER NOT NULL
  );
  CREATE INDEX asset_collections_team ON asset_collections (team_id, requested_at);

  -- 취합 대상 한 사람. 상태(pending/submitted/deemed/reopened)는 저장하지 않고 이 칸들과 시각으로 정한다.
  -- submitted_at: 지금 유효한 제출(수정을 허용하면 NULL로 돌아간다). strokes/signed_at: 마지막 서명(수정 중에도 남는다).
  CREATE TABLE asset_submissions (
    collection_id TEXT NOT NULL REFERENCES asset_collections (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    submitted_at INTEGER,
    reopened INTEGER NOT NULL DEFAULT 0,
    edit_requested INTEGER NOT NULL DEFAULT 0,
    strokes TEXT,
    signed_at INTEGER,
    PRIMARY KEY (collection_id, user_id)
  );
  CREATE INDEX asset_submissions_user ON asset_submissions (user_id);

  -- 자산 취합 알림을 보내는 팀 전용 슬랙 봇 토큰(암호화). 복후비 토큰(welfare_team_slack)과 따로 저장한다.
  CREATE TABLE asset_team_slack (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    token_enc TEXT NOT NULL,
    token_tail TEXT NOT NULL,
    bot_name TEXT NOT NULL,
    workspace TEXT NOT NULL,
    verified_at INTEGER NOT NULL,
    last_error TEXT
  );
  `,
  `
  -- 팀 자산을 가볍게: 재발급은 따로 된 표가 아니라 자산의 표시(reissue)다. serial·request는 reissue일 때만 채운다.
  ALTER TABLE asset_items ADD COLUMN reissue INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE asset_items ADD COLUMN serial TEXT NOT NULL DEFAULT '';
  ALTER TABLE asset_items ADD COLUMN request TEXT NOT NULL DEFAULT '';
  -- 재발급 줄에는 용도와 비고가 없었다. 빈 문자열로 옮긴다.
  INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at,
                           reissue, serial, request)
    SELECT id, team_id, owner_user_id, category, asset_code, '', '', created_at, 1, serial, request
    FROM asset_reissues;
  DROP TABLE asset_reissues;

  -- 취합 대상 한 사람. 잠금·수정 요청·다시 열기가 없어져 남는 것은 확인한 때와 그 서명뿐이다.
  -- 상태(pending/confirmed/deemed)는 저장하지 않는다: confirmed_at이 있으면 confirmed, 없으면 기한 전 pending, 뒤 deemed.
  -- 제출했던 사람은 confirmed로, 수정을 허용받아 고치던 사람(reopened)은 서명 없이 pending으로 옮긴다.
  CREATE TABLE asset_submissions_new (
    collection_id TEXT NOT NULL REFERENCES asset_collections (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    confirmed_at INTEGER,
    strokes TEXT,
    PRIMARY KEY (collection_id, user_id)
  );
  INSERT INTO asset_submissions_new (collection_id, user_id, team_id, confirmed_at, strokes)
    SELECT collection_id, user_id, team_id,
           CASE WHEN reopened = 0 AND strokes IS NOT NULL THEN submitted_at END,
           CASE WHEN reopened = 0 AND submitted_at IS NOT NULL THEN strokes END
    FROM asset_submissions;
  DROP TABLE asset_submissions;
  ALTER TABLE asset_submissions_new RENAME TO asset_submissions;
  CREATE INDEX asset_submissions_user ON asset_submissions (user_id);
  `,
  `
  -- 팀 게시판. 팀을 떠난 사람의 글·댓글은 남고(사람 행이 남아 닉네임을 보여 준다), 탈퇴로 사람 행이 지워지면 함께 지워진다.
  -- updated_at: 고친 적이 없으면 NULL.
  CREATE TABLE board_posts (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    author_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    notice INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER
  );
  CREATE INDEX board_posts_team ON board_posts (team_id, notice, created_at);

  -- 한 줄 댓글. 글이 지워지면 함께 지워진다.
  CREATE TABLE board_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
    author_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX board_comments_post ON board_comments (post_id, created_at);

  -- 사람마다 글을 마지막으로 연 때. 행이 없으면 아직 열어 보지 않은 것이다. 글쓴이는 쓸 때 연 것으로 친다.
  CREATE TABLE board_post_reads (
    post_id TEXT NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );
  CREATE INDEX board_post_reads_user ON board_post_reads (user_id);

  -- 팀 일정 한 건. 하루짜리는 end_date = start_date. 종일이면 시간은 NULL. 팀을 떠나면 그 사람의 일정은 지운다.
  CREATE TABLE schedule_entries (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    all_day INTEGER NOT NULL,
    start_time TEXT,
    end_time TEXT,
    created_at INTEGER NOT NULL,
    CHECK (end_date >= start_date)
  );
  CREATE INDEX schedule_entries_team ON schedule_entries (team_id, start_date, end_date);
  CREATE INDEX schedule_entries_user ON schedule_entries (user_id, start_date);

  -- 사람마다 그 팀의 일정 화면을 마지막으로 본 때. 행이 없으면 팀에 들어온 때가 기준이다.
  CREATE TABLE schedule_seen (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    seen_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, team_id)
  );
  `,
  `
  -- 자산 확인서: 서명할 때의 내 목록(/assets/mine 이 준 그대로, JSON 배열)을 서명과 함께 떠 둔다.
  -- 이 칸이 생기기 전에 한 서명은 NULL이다(목록 없이 서명만 보여 준다). 서명이 풀리면 strokes와 함께 지운다.
  ALTER TABLE asset_submissions ADD COLUMN assets TEXT;
  `,
  `
  -- 복후비 인증을 해제한 사람이 마지막으로 인증했던 카드. 계정 행(welfare_accounts)은 해제하면 지워지고
  -- (계정 행이 있다 = 인증됐다), 남겨 둔 내역·캡처가 어느 카드의 것인지만 여기 적어 둔다.
  -- 다시 인증할 때 같은 카드인지 견줘 보고 지운다. 다른 카드면 남겨 둔 내역·캡처를 비운다.
  CREATE TABLE welfare_released_cards (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    card_suffix TEXT NOT NULL,
    card_number_enc TEXT,
    released_at INTEGER NOT NULL
  );
  `,
  `
  -- 주차 관리자: 복후비·자산 관리자와 같은 규칙의 역할. 팀마다 정확히 한 명(NOT NULL)이고, 기존 팀은 관리자가 맡는다.
  -- NOT NULL + REFERENCES 컬럼은 ADD COLUMN으로 넣을 수 없어 테이블을 다시 만든다. (migrate가 이 동안 foreign_keys를 끈다.)
  CREATE TABLE teams_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    admin_user_id TEXT NOT NULL UNIQUE REFERENCES users (id),
    welfare_manager_user_id TEXT NOT NULL REFERENCES users (id),
    asset_manager_user_id TEXT NOT NULL REFERENCES users (id),
    parking_manager_user_id TEXT NOT NULL REFERENCES users (id),
    created_at INTEGER NOT NULL,
    department TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO teams_new (id, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
                         parking_manager_user_id, created_at, department)
    SELECT id, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id, admin_user_id,
           created_at, department
    FROM teams;
  DROP TABLE teams;
  ALTER TABLE teams_new RENAME TO teams;

  -- 팀의 아이파킹 계정 상태와, 주차 관리자의 앱이 마지막으로 올린 할인권 현황. 행이 없으면 none(인증한 적이 없거나 해제했다).
  -- expired는 로그인이 풀린 것이고 현황은 그대로 둔다. coupons는 JSON 배열, fetched_at은 올린 때의 서버 시각이다.
  CREATE TABLE parking_accounts (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK (state IN ('verified', 'expired')),
    store TEXT NOT NULL,
    parking_lot TEXT NOT NULL,
    coupons TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );

  -- 주차 할인권 신청 한 건. 팀을 떠난 사람의 신청은 지워진다. coupon_name·memo는 신청할 때 적어 둔 값이다.
  -- decided_by_user_id: 승인·반려한 사람. 그 사람이 팀을 떠나면 NULL이 된다.
  -- seen: 낸 사람이 처리 결과를 봤는지. 대기 중에는 1이고 승인·반려되면 0으로 내려간다.
  CREATE TABLE parking_requests (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    requester_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    car_number TEXT NOT NULL,
    coupon_key TEXT NOT NULL,
    coupon_name TEXT NOT NULL,
    department TEXT NOT NULL,
    user_name TEXT NOT NULL,
    company TEXT NOT NULL,
    reason TEXT NOT NULL,
    memo TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'approved', 'rejected')),
    reject_reason TEXT,
    applied_car_number TEXT,
    created_at INTEGER NOT NULL,
    decided_at INTEGER,
    decided_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    seen INTEGER NOT NULL DEFAULT 1,
    CHECK ((state = 'pending') = (decided_at IS NULL))
  );
  CREATE INDEX parking_requests_team ON parking_requests (team_id, state, created_at);
  CREATE INDEX parking_requests_requester ON parking_requests (requester_user_id, created_at);
  `,
  `
  -- '적용 중' 표시: 주차 관리자의 앱이 아이파킹에 할인권을 넣기 전에 신청을 잡아 둔다(두 번 쓰이거나 기록 없이 쓰이지 않게).
  -- 둘 다 NULL이면 적용 중이 아니다. 대기 중인 신청만 잡을 수 있고, 승인되면 지운다.
  -- applying_by_user_id: 잡은 사람. 그 사람이 팀을 떠나도 표시(applying_since)는 남고 이름만 비워진다.
  ALTER TABLE parking_requests ADD COLUMN applying_since INTEGER
    CHECK (applying_since IS NULL OR state = 'pending');
  ALTER TABLE parking_requests ADD COLUMN applying_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL;
  `,
  `
  -- 신청한 할인권 횟수. 이 칸이 생기기 전에 낸 신청은 1번이다.
  ALTER TABLE parking_requests ADD COLUMN count INTEGER NOT NULL DEFAULT 1 CHECK (count BETWEEN 1 AND 10);
  `,
  `
  -- 적용 취소: 승인된 신청의 할인권을 아이파킹에서 취소하면 revoked가 된다. state의 CHECK가 바뀌어 표를 다시 만든다.
  -- revoking_since/revoking_by_user_id: '취소 중' 표시. 승인된 신청만 잡을 수 있고('적용 중'과 같은 규칙), 취소되면 지운다.
  -- revoked_at/revoked_by_user_id: 취소한 때와 사람. revoked는 승인 때의 decided_at·decided_by·applied_car_number를 그대로 둔다.
  CREATE TABLE parking_requests_new (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    requester_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    car_number TEXT NOT NULL,
    coupon_key TEXT NOT NULL,
    coupon_name TEXT NOT NULL,
    department TEXT NOT NULL,
    user_name TEXT NOT NULL,
    company TEXT NOT NULL,
    reason TEXT NOT NULL,
    memo TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'approved', 'rejected', 'revoked')),
    reject_reason TEXT,
    applied_car_number TEXT,
    created_at INTEGER NOT NULL,
    decided_at INTEGER,
    decided_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    seen INTEGER NOT NULL DEFAULT 1,
    applying_since INTEGER,
    applying_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    count INTEGER NOT NULL DEFAULT 1 CHECK (count BETWEEN 1 AND 10),
    revoking_since INTEGER,
    revoking_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    revoked_at INTEGER,
    revoked_by_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
    CHECK ((state = 'pending') = (decided_at IS NULL)),
    CHECK (applying_since IS NULL OR state = 'pending'),
    CHECK (revoking_since IS NULL OR state = 'approved'),
    CHECK ((state = 'revoked') = (revoked_at IS NOT NULL))
  );
  INSERT INTO parking_requests_new (id, team_id, requester_user_id, car_number, coupon_key, coupon_name, department, user_name,
                                    company, reason, memo, state, reject_reason, applied_car_number, created_at,
                                    decided_at, decided_by_user_id, seen, applying_since, applying_by_user_id, count)
    SELECT id, team_id, requester_user_id, car_number, coupon_key, coupon_name, department, user_name,
           company, reason, memo, state, reject_reason, applied_car_number, created_at,
           decided_at, decided_by_user_id, seen, applying_since, applying_by_user_id, count
    FROM parking_requests;
  DROP TABLE parking_requests;
  ALTER TABLE parking_requests_new RENAME TO parking_requests;
  CREATE INDEX parking_requests_team ON parking_requests (team_id, state, created_at);
  CREATE INDEX parking_requests_requester ON parking_requests (requester_user_id, created_at);
  `,
  `
  -- 쉬는 날(공휴일). 공공데이터포털에서 받아 온 것만 저장한다(source 'api').
  -- 날짜가 고정된 공휴일은 저장하지 않고 읽을 때 계산해 합친다. date는 한국 날짜 'YYYY-MM-DD'.
  CREATE TABLE holidays (
    date TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  `
  -- 공지: 운영자가 쓰고 모두가 본다. 기간은 없다: 내리지 않았으면(withdrawn_at이 NULL) 게시 중이다.
  CREATE TABLE notices (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    withdrawn_at INTEGER
  );

  -- 공지를 읽은 사람. 행이 없으면 안 읽은 것이다.
  CREATE TABLE notice_reads (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    notice_id TEXT NOT NULL REFERENCES notices (id) ON DELETE CASCADE,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, notice_id)
  );

  -- 의견(글타래). 보낸 계정에 묶인다: 어느 PC에서든 자기 의견을 보고, 탈퇴하면 함께 지워진다.
  -- 운영 화면에는 보낸 사람의 닉네임·이름·팀이 내려간다(user_id와 로그인 아이디는 내려가지 않는다).
  -- operator_seen_message_id / user_seen_message_id: 운영자와 보낸 사람이 마지막으로 열었을 때의 마지막 글 번호.
  -- NULL이면 연 적이 없다. 같은 밀리초에 쓴 글도 가릴 수 있게 시각 대신 글 번호로 "그 뒤의 새 글"을 본다.
  CREATE TABLE feedback (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    os TEXT NOT NULL CHECK (os IN ('windows', 'macos', 'other')),
    created_at INTEGER NOT NULL,
    operator_seen_message_id INTEGER,
    user_seen_message_id INTEGER
  );
  CREATE INDEX feedback_user ON feedback (user_id);

  -- 타래의 글. author는 보낸 사람(user)이거나 운영자(operator). id가 서버 전체에서 늘어나므로 순서는 id로 본다.
  CREATE TABLE feedback_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feedback_id TEXT NOT NULL REFERENCES feedback (id) ON DELETE CASCADE,
    author TEXT NOT NULL CHECK (author IN ('user', 'operator')),
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX feedback_messages_thread ON feedback_messages (feedback_id, id);

  -- 사람과 OS마다 앱이 마지막으로 알린 버전(X-Deeri-Client). 운영 화면의 현황에만 쓴다.
  CREATE TABLE client_versions (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    os TEXT NOT NULL CHECK (os IN ('windows', 'macos', 'other')),
    version TEXT NOT NULL,
    reported_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, os)
  );

  -- 운영자가 자료를 바꾼 기록(공지 쓰기·고치기·내리기·지우기, 의견 답글·답글 지우기·지우기). 뒤에 덧붙이기만 한다.
  CREATE TABLE operator_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    target_id TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  `,
  // 25: 공지에 제목을 둔다(목록에는 제목만 보인다). 있던 공지는 내용의 첫 줄을 제목으로 삼는다(noticeTitleMax = 40자까지).
  `
  ALTER TABLE notices ADD COLUMN title TEXT NOT NULL DEFAULT '';
  UPDATE notices SET title = substr(
    trim(CASE WHEN instr(body, char(10)) > 0 THEN substr(body, 1, instr(body, char(10)) - 1) ELSE body END),
    1,
    40
  );
  `,
  // 26: 아사나 회의의 "봤다" 기록(펫 메뉴의 아사나 느낌표). 서버는 작업 gid만 안다: 제목도 시간도 토큰도 없다.
  `
  -- 그 계정이 처음 회의 목록을 올린 때. 행이 없으면 아직 시작 전이다: 처음 올린 회의는 모두 본 것으로 친다.
  CREATE TABLE asana_meeting_state (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL
  );

  -- 본 회의. 끝났거나 참석자에서 빠진 회의의 행은 다음에 목록을 올릴 때 지운다.
  CREATE TABLE asana_meeting_seen (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    gid TEXT NOT NULL,
    seen_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, gid)
  );
  `,
  // 27: 주간보고서 관리자. 복후비·자산·주차 관리자와 같은 규칙의 역할이다.
  `
  -- 팀마다 정확히 한 명(NOT NULL)이고, 기존 팀은 관리자가 맡는다.
  -- NOT NULL + REFERENCES 컬럼은 ADD COLUMN으로 넣을 수 없어 테이블을 다시 만든다. (migrate가 이 동안 foreign_keys를 끈다.)
  CREATE TABLE teams_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    admin_user_id TEXT NOT NULL UNIQUE REFERENCES users (id),
    welfare_manager_user_id TEXT NOT NULL REFERENCES users (id),
    asset_manager_user_id TEXT NOT NULL REFERENCES users (id),
    parking_manager_user_id TEXT NOT NULL REFERENCES users (id),
    weekly_report_manager_user_id TEXT NOT NULL REFERENCES users (id),
    created_at INTEGER NOT NULL,
    department TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO teams_new (id, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
                         parking_manager_user_id, weekly_report_manager_user_id, created_at, department)
    SELECT id, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
           parking_manager_user_id, admin_user_id, created_at, department
    FROM teams;
  DROP TABLE teams;
  ALTER TABLE teams_new RENAME TO teams;
  `,
  // 28: 주간보고서. 주는 그 주 월요일의 날짜(KST, 'YYYY-MM-DD')로 가리킨다.
  `
  -- 설정과 목록(프로젝트·업무 구분)은 "그 주부터" 쓰는 판으로 남긴다: 어떤 주의 값은 from_week가 그 주 이하인 것 중 가장 뒤의 것이다.
  -- 그래서 나중에 설정이나 목록을 고쳐도 지난 주의 기한과 엑셀은 달라지지 않는다.
  CREATE TABLE weekly_report_settings (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    from_week TEXT NOT NULL,
    deadline_day INTEGER NOT NULL,
    deadline_time TEXT NOT NULL,
    auto_enabled INTEGER NOT NULL,
    auto_day INTEGER NOT NULL,
    auto_time TEXT NOT NULL,
    -- 자동 보내기를 켜거나 때를 바꾼 시각. 이보다 앞선 때의 것은 소급해 보내지 않는다.
    auto_since INTEGER NOT NULL,
    PRIMARY KEY (team_id, from_week)
  );
  -- projects: [{id, name, kindId}], kinds: [{id, name}] (JSON, 보이는 순서대로)
  CREATE TABLE weekly_report_options (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    from_week TEXT NOT NULL,
    projects TEXT NOT NULL,
    kinds TEXT NOT NULL,
    PRIMARY KEY (team_id, from_week)
  );
  -- 그 주에만 있는 것. deadline이 NULL이면 그 주의 설정에서 계산한다.
  CREATE TABLE weekly_report_weeks (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    deadline INTEGER,
    requested_at INTEGER,
    auto_sent_at INTEGER,
    PRIMARY KEY (team_id, week_start)
  );
  -- project_id는 목록의 id이고, 직접 입력이면 NULL이다. 목록에서 지워도 남아야 하므로 이름을 함께 둔다.
  CREATE TABLE weekly_report_entries (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    project_id TEXT,
    project_name TEXT NOT NULL,
    now_text TEXT NOT NULL,
    next_text TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('doing', 'done')),
    progress INTEGER,
    issue TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX weekly_report_entries_week ON weekly_report_entries (team_id, week_start, user_id);
  CREATE INDEX weekly_report_entries_user ON weekly_report_entries (user_id);
  -- 서명이 있으면 그 주를 서명한 것이다. 취합이 끝나기 전에 업무를 고치면 행을 지운다.
  CREATE TABLE weekly_report_signatures (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    signed_at INTEGER NOT NULL,
    strokes TEXT NOT NULL,
    PRIMARY KEY (team_id, week_start, user_id)
  );
  CREATE INDEX weekly_report_signatures_user ON weekly_report_signatures (user_id);
  -- 관리자가 그 주에 정한 것: 프로젝트가 들어갈 업무 구분(NULL이면 프로젝트의 기본 구분)과, 직접 입력한 프로젝트를 둘 곳
  CREATE TABLE weekly_report_arrangements (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    project_key TEXT NOT NULL,
    kind_id TEXT,
    mode TEXT NOT NULL DEFAULT 'own' CHECK (mode IN ('own', 'merge', 'exclude')),
    target_key TEXT,
    PRIMARY KEY (team_id, week_start, project_key)
  );
  -- 관리자가 쓴 글. scope가 project이면 target은 프로젝트 key, kind이면 업무 구분 id다.
  -- source는 글을 쓸 때 본 바탕 글의 지문이다. 지금 지문과 다르면 "글이 바뀜"이다.
  CREATE TABLE weekly_report_drafts (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('project', 'kind')),
    target TEXT NOT NULL,
    now_text TEXT NOT NULL,
    next_text TEXT NOT NULL,
    issue TEXT NOT NULL,
    source TEXT NOT NULL,
    done INTEGER NOT NULL,
    PRIMARY KEY (team_id, week_start, scope, target)
  );
  -- 제출 알림을 보내는 팀 전용 슬랙 봇 토큰(암호화). 복후비·자산 토큰과 따로 저장한다.
  CREATE TABLE weekly_report_team_slack (
    team_id TEXT PRIMARY KEY REFERENCES teams (id) ON DELETE CASCADE,
    token_enc TEXT NOT NULL,
    token_tail TEXT NOT NULL,
    bot_name TEXT NOT NULL,
    workspace TEXT NOT NULL,
    verified_at INTEGER NOT NULL,
    last_error TEXT
  );
  `,
  // 29: 취합 하나하나를 남긴다. 주간보고서·자산·복후비가 함께 쓴다.
  `
  -- scope: 주간보고서는 주(월요일), 복후비는 달, 자산은 빈 문자열
  -- closed_at: 끝났을 때의 엑셀 내용을 남기는 일을 마친 때(collection_ledgers를 만드는 단계부터 쓴다)
  CREATE TABLE collections (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    feature TEXT NOT NULL CHECK (feature IN ('weekly-report', 'asset', 'welfare')),
    scope TEXT NOT NULL,
    requested_at INTEGER NOT NULL,
    deadline INTEGER NOT NULL,
    closed_at INTEGER,
    recalled_at INTEGER
  );
  CREATE INDEX collections_scope ON collections (team_id, feature, scope, requested_at);
  -- 대상마다 한 줄. content: 서명할 때의 내용(JSON, 기능마다 모양이 다르다). 남길 것이 없으면 NULL
  CREATE TABLE collection_members (
    collection_id TEXT NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    signed_at INTEGER,
    strokes TEXT,
    content TEXT,
    PRIMARY KEY (collection_id, user_id)
  );
  CREATE INDEX collection_members_user ON collection_members (user_id);

  -- 자산: 지금까지의 기한은 언제나 요청하고 60시간 뒤였다.
  INSERT INTO collections (id, team_id, feature, scope, requested_at, deadline)
    SELECT id, team_id, 'asset', '', requested_at, requested_at + 60 * 60 * 60 * 1000 FROM asset_collections;
  INSERT INTO collection_members (collection_id, user_id, signed_at, strokes, content)
    SELECT collection_id, user_id, confirmed_at, strokes, assets FROM asset_submissions;
  -- asset_collections와 asset_submissions는 이제 쓰지 않는다. 배포를 되돌릴 때를 위해 이번에는 지우지 않고 둔다.

  -- 복후비: 서명을 기다리던 지난달 캡처는 진행 중인 취합으로 잇는다(예전에는 요청 없이 발급되고 60시간 동안 서명했다).
  INSERT INTO collections (id, team_id, feature, scope, requested_at, deadline)
    SELECT lower(hex(randomblob(16))), team_id, 'welfare', month, MIN(created_at),
           MAX(CASE WHEN signed_at IS NULL THEN created_at END) + 60 * 60 * 60 * 1000
    FROM welfare_captures
    WHERE month < strftime('%Y-%m', 'now', '+9 hours')
    GROUP BY team_id, month
    HAVING MAX(CASE WHEN signed_at IS NULL THEN created_at END) + 60 * 60 * 60 * 1000 > CAST(strftime('%s', 'now') AS INTEGER) * 1000;
  INSERT INTO collection_members (collection_id, user_id, signed_at)
    SELECT c.id, a.user_id, p.signed_at
    FROM collections c
    JOIN welfare_accounts a ON a.team_id = c.team_id
    JOIN welfare_prev_balances b ON b.user_id = a.user_id
    LEFT JOIN welfare_captures p ON p.user_id = a.user_id AND p.month = c.scope
    WHERE c.feature = 'welfare';

  -- 주간보고서: 알림을 보냈거나 서명이 있는 주마다 취합 하나로 옮긴다. 정한 기한이 없으면 그 주 금요일 17:30(KST)
  INSERT INTO collections (id, team_id, feature, scope, requested_at, deadline)
    SELECT lower(hex(randomblob(16))), w.team_id, 'weekly-report', w.week_start,
           COALESCE(w.requested_at, w.first_signed_at),
           COALESCE(w.deadline, (CAST(strftime('%s', w.week_start) AS INTEGER) + 4 * 86400 + 17 * 3600 + 1800 - 9 * 3600) * 1000)
    FROM (
      SELECT team_id, week_start, MAX(deadline) AS deadline, MAX(requested_at) AS requested_at, MIN(signed_at) AS first_signed_at
      FROM (
        SELECT team_id, week_start, deadline, requested_at, NULL AS signed_at FROM weekly_report_weeks
        UNION ALL
        SELECT team_id, week_start, NULL, NULL, signed_at FROM weekly_report_signatures
      )
      GROUP BY team_id, week_start
    ) w
    WHERE w.requested_at IS NOT NULL OR w.first_signed_at IS NOT NULL;
  INSERT INTO collection_members (collection_id, user_id, signed_at, strokes, content)
    SELECT c.id, u.id, s.signed_at, s.strokes,
           CASE WHEN s.user_id IS NULL THEN NULL ELSE (
             SELECT json_group_array(json_object(
               'id', e.id, 'projectId', e.project_id, 'projectName', e.project_name, 'now', e.now_text, 'next', e.next_text,
               'status', e.status, 'progress', e.progress, 'issue', e.issue))
             FROM (SELECT * FROM weekly_report_entries
                   WHERE team_id = c.team_id AND week_start = c.scope AND user_id = u.id
                   ORDER BY created_at, rowid) e
           ) END
    FROM collections c
    JOIN users u ON u.team_id = c.team_id
    LEFT JOIN weekly_report_signatures s ON s.team_id = c.team_id AND s.week_start = c.scope AND s.user_id = u.id
    WHERE c.feature = 'weekly-report' AND (u.joined_at <= c.requested_at OR s.user_id IS NOT NULL);
  DROP TABLE weekly_report_signatures;
  DROP TABLE weekly_report_weeks;
  `,
  `
  -- 관리자가 이 사람에게만 다시 서명을 요청한 때. 서명하면 비운다.
  ALTER TABLE collection_members ADD COLUMN asked_again_at INTEGER;
  `,
  `
  -- 전월 잔액을 처음 기입한 달. 금액을 고치면 month는 그달로 바뀌지만 이 값은 그대로다: 이 달부터 장부에 들어간다.
  ALTER TABLE welfare_prev_balances ADD COLUMN since_month TEXT NOT NULL DEFAULT '';
  -- 이미 있는 잔액은 처음 기입한 달을 알 수 없다. 장부에 있던 사람이 빠지지 않게, 인증한 달(KST)이 더 이르면 그 달로 본다.
  UPDATE welfare_prev_balances SET since_month = MIN(month, COALESCE(
    (SELECT strftime('%Y-%m', a.first_verified_at / 1000 + 9 * 3600, 'unixepoch')
     FROM welfare_accounts a WHERE a.user_id = welfare_prev_balances.user_id), month));
  `,
  `
  -- 전월 잔액을 기입한 달마다 남긴다. 나중에 고쳐도 그 앞 달의 장부는 그때의 값으로 계산한다.
  CREATE TABLE welfare_prev_balances_new (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    since_month TEXT NOT NULL,
    amount INTEGER NOT NULL,
    set_by TEXT NOT NULL,
    set_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, month)
  );
  INSERT INTO welfare_prev_balances_new (user_id, team_id, month, since_month, amount, set_by, set_at)
    SELECT user_id, team_id, month, since_month, amount, set_by, set_at FROM welfare_prev_balances;
  DROP TABLE welfare_prev_balances;
  ALTER TABLE welfare_prev_balances_new RENAME TO welfare_prev_balances;
  `,
  `
  -- 취합이 끝났을 때의 엑셀 내용(암호화한 JSON). kind: main(장부·관리대장·개인별) / final(주간보고서의 최종)
  CREATE TABLE collection_ledgers (
    collection_id TEXT NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('main', 'final')),
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (collection_id, kind)
  );
  CREATE INDEX collections_unsettled ON collections (feature) WHERE closed_at IS NULL AND recalled_at IS NULL;
  -- 뒤에 새 취합이 있는 예전 취합은 그때의 내용을 알 수 없다: 남기지 않은 채로 마친 것으로 한다.
  -- 범위마다 가장 최근 것은 지금 받던 엑셀이 곧 그 취합의 것이므로, 끝났으면 첫 변경 직전에 남는다.
  UPDATE collections SET closed_at = deadline WHERE recalled_at IS NULL AND EXISTS (
    SELECT 1 FROM collections AS later
    WHERE later.team_id = collections.team_id AND later.feature = collections.feature AND later.scope = collections.scope
      AND later.recalled_at IS NULL
      AND (later.requested_at > collections.requested_at
        OR (later.requested_at = collections.requested_at AND later.rowid > collections.rowid))
  );
  `,
  `
  -- 주간보고서의 취합 자동 요청을 없앴다.
  ALTER TABLE weekly_report_settings DROP COLUMN auto_enabled;
  ALTER TABLE weekly_report_settings DROP COLUMN auto_day;
  ALTER TABLE weekly_report_settings DROP COLUMN auto_time;
  ALTER TABLE weekly_report_settings DROP COLUMN auto_since;
  `,
  `
  -- 주간보고서의 서명 기한은 요청할 때 정한다. 설정은 없앴다.
  DROP TABLE weekly_report_settings;
  `,
  `
  -- 자동 취합 요청: 팀과 기능마다 하나. user_ids(JSON 배열)가 NULL이면 모두에게 보낸다.
  -- next_at: 다음에 보낼 때. 꺼져 있으면 NULL
  CREATE TABLE collection_autos (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    feature TEXT NOT NULL CHECK (feature IN ('weekly-report', 'asset', 'welfare')),
    enabled INTEGER NOT NULL,
    cycle TEXT NOT NULL CHECK (cycle IN ('weekly', 'monthly', 'once')),
    weekday INTEGER NOT NULL,
    month_day INTEGER NOT NULL,
    send_date TEXT,
    send_time TEXT NOT NULL,
    deadline_days INTEGER NOT NULL,
    deadline_time TEXT NOT NULL,
    user_ids TEXT,
    next_at INTEGER,
    PRIMARY KEY (team_id, feature)
  );
  CREATE INDEX collection_autos_due ON collection_autos (feature, next_at) WHERE next_at IS NOT NULL;
  `,
  // 37: 직접 입력한 프로젝트를 합치거나 빼는 기능을 없앴다. 그 주에 고른 업무 구분만 남긴다.
  `
  ALTER TABLE weekly_report_arrangements DROP COLUMN mode;
  ALTER TABLE weekly_report_arrangements DROP COLUMN target_key;
  `,
  // 38: 프로젝트별 정리를 사람마다 한다. 관리자가 그 프로젝트에서 한 사람의 글을 고친 것.
  // 프로젝트 전체를 한 글로 쓰던 weekly_report_drafts의 scope = 'project' 줄은 더 쓰지 않고 그대로 둔다.
  `
  CREATE TABLE weekly_report_person_drafts (
    team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    project_key TEXT NOT NULL,
    user_id TEXT NOT NULL,
    now_text TEXT NOT NULL,
    next_text TEXT NOT NULL,
    issue TEXT NOT NULL,
    source TEXT NOT NULL,
    done INTEGER NOT NULL,
    PRIMARY KEY (team_id, week_start, project_key, user_id)
  );
  `,
  // 39: 아사나 계정 번호(사용자 gid). 회의를 잡은 앱이 올린 참석자 번호로 Deeri 사용자를 찾아 신호를 보내는 데만 쓴다. 토큰은 없다.
  `
  CREATE TABLE asana_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    asana_gid TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- 한 아사나 계정을 Deeri 계정 둘이 쓸 수 있다: 유일하지 않다.
  CREATE INDEX asana_accounts_gid ON asana_accounts (asana_gid);
  `,
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS.length;

function currentVersion(db: Db): number {
  const row = db.prepare('PRAGMA user_version').get();
  return Number(row?.['user_version'] ?? 0);
}

function applyPending(db: Db, from: number, targetVersion: number): void {
  MIGRATIONS.slice(from, targetVersion).forEach((sql, offset) => {
    const version = from + offset + 1;
    inTransaction(db, () => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${version}`);
    });
  });
}

/**
 * 스키마를 targetVersion(기본: 최신)까지 올린다.
 * 테이블을 다시 만드는 단계가 있어 진행 중에는 외래 키 검사를 끄고, 끝난 뒤 다시 켜서 전체를 검증한다.
 * (PRAGMA foreign_keys는 트랜잭션 안에서 바꿀 수 없어 여기서 다룬다.)
 */
export function migrate(db: Db, targetVersion: number = LATEST_SCHEMA_VERSION): void {
  const from = currentVersion(db);
  if (from >= targetVersion) return;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    applyPending(db, from, targetVersion);
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  const violations = db.prepare('PRAGMA foreign_key_check').all();
  if (violations.length > 0) {
    throw new Error(`Migration left ${violations.length} foreign key violation(s)`);
  }
}
