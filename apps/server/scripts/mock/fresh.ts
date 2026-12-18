import type { Db } from '../../src/db/connection.js';
import { MOCK_ACCOUNTS, type MockAccount } from './plan.js';

/**
 * 아무 취합도 요청하지 않은 목업(npm run mock:fresh). 처음 쓰는 팀처럼 첫 취합부터 눌러 본다.
 * 자산과 주간보고서는 비어 있고, 복후비의 내역과 캡처만 있다: 캡처는 월말에 만들어지는 것이라 앱에서 바로 만들 수 없다.
 */
const CHANGES: Readonly<Record<string, Pick<MockAccount, 'shows'> & { nickname?: string }>> = {
  mock_admin: { shows: '운영자 + 팀 관리자 + 복후비·자산·주간보고서 관리자. 지난달 캡처 있음' },
  mock_member1: { nickname: '도토리', shows: '지난달 캡처 있음' },
  mock_member2: { nickname: '밤톨', shows: '지난달 캡처 있음. 전월 잔액을 이번 달에 40,000원으로 고침 → 지난달 장부는 고치기 전 값 그대로' },
  mock_member3: { shows: '지난달 캡처 없음, 마지막 수집 실패(SITE_ERROR)' },
  mock_member5: { shows: '로그인 실패 3번으로 잠김(재인증 필요). 지난달 캡처는 있음' },
  mock_member7: { nickname: '호두', shows: '지난달 캡처 있음. 전월 잔액을 지난달에 처음 기입 → 지지난달 장부에서 빠짐' },
  mock_member8: { nickname: '은행', shows: '지난달 캡처 있음. 전월 잔액을 지난달에 -20,000원으로 고침' },
  mock_member9: { nickname: '잣송이', shows: '이번 달에 인증하고 전월 잔액을 처음 기입 → 지난달 장부와 취합에서 빠짐' },
};

export const FRESH_ACCOUNTS: readonly MockAccount[] = MOCK_ACCOUNTS.map((account) => ({
  ...account,
  ...CHANGES[account.loginId],
  joinsLate: false,
}));

/** 이 DB를 채운 계정 목록. 서버를 다시 켜도 알맞은 설명을 찍도록 닉네임으로 알아본다. */
export function seededAccounts(db: Db): readonly MockAccount[] {
  const nicknames = new Map(
    db
      .prepare('SELECT login_id_lower, nickname FROM users')
      .all()
      .map((row) => [String(row['login_id_lower']), String(row['nickname'])]),
  );
  const isFresh = FRESH_ACCOUNTS.some(
    ({ loginId, nickname }, index) => nickname !== MOCK_ACCOUNTS[index]?.nickname && nicknames.get(loginId) === nickname,
  );
  return isFresh ? FRESH_ACCOUNTS : MOCK_ACCOUNTS;
}
