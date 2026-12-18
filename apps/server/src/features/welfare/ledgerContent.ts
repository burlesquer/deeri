import type { WelfareLedgerDto } from '@deeri/shared';
import type { UserRepository } from '../auth/userRepository.js';
import type { LedgerStore } from '../collections/ledgerStore.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { TeamRepository } from '../teams/repository.js';
import { monthBalanceOf } from './balance.js';
import type { BalanceReader } from './balanceReader.js';
import type { CardVault } from './cardVault.js';
import { buildLedger, ledgerFileName, type LedgerInput, type LedgerRow } from './ledger.js';
import type { WelfareLedgerState } from './ledgerState.js';

/** 장부 한 달의 내용. 줄마다 누구의 것인지 남겨, 떠난 사람의 카드번호를 지울 수 있게 한다. */
export interface WelfareLedgerContent extends LedgerInput {
  rows: readonly (LedgerRow & { userId: string })[];
  excludedNicknames: readonly string[];
}

/** 지금 그 달의 장부에 들어갈 내용. 팀이 없으면 null */
export type ReadWelfareLedger = (teamId: string, month: string) => WelfareLedgerContent | null;

interface Deps {
  teams: Pick<TeamRepository, 'findById'>;
  users: Pick<UserRepository, 'findById'>;
  ledgerState: Pick<WelfareLedgerState, 'people'>;
  balances: Pick<BalanceReader, 'sourcesFor'>;
  cards: Pick<CardVault, 'open'>;
}

export function createWelfareLedgerReader({ teams, users, ledgerState, balances, cards }: Deps): ReadWelfareLedger {
  return (teamId, month) => {
    const team = teams.findById(teamId);
    if (!team) return null;
    const { accountOf, collected, excludedNicknames } = ledgerState.people(teamId, month);
    const rows = collected.flatMap((member) => {
      const account = accountOf.get(member.id);
      if (account === undefined) return [];
      const balance = monthBalanceOf(month, balances.sourcesFor(member.id, teamId));
      return [
        {
          userId: member.id,
          // 장부에는 실명을 찍는다. 아직 입력하지 않은 사람은 닉네임으로 대신한다.
          name: member.name ?? member.nickname,
          cardNumber: cards.open(account),
          cardSuffix: account.cardSuffix,
          credit: balance.monthlyCredit,
          prevBalance: balance.prevBalance,
          used: balance.usedAmount,
        },
      ];
    });
    const manager = users.findById(team.welfareManagerUserId);
    return {
      month,
      department: team.department,
      teamName: team.name,
      managerName: manager ? (manager.name ?? manager.nickname) : '',
      rows,
      excludedNicknames,
    };
  };
}

export async function toWelfareLedgerDto(content: WelfareLedgerContent): Promise<WelfareLedgerDto> {
  const workbook = await buildLedger(content);
  return {
    fileName: ledgerFileName(content.month, content.department, content.teamName),
    base64: workbook.toString('base64'),
    includedCount: content.rows.length,
    excludedNicknames: [...content.excludedNicknames],
  };
}

/** 카드 등록을 지운 사람의 전체 카드번호를 지난 장부에서도 지운다. 끝 4자리와 금액은 그때의 장부로 남는다. */
export type ForgetCard = (teamId: string, userId: string) => void;

export function createForgetCard(
  collections: Pick<CollectionRepository, 'list'>,
  store: LedgerStore<WelfareLedgerContent>,
  clock: () => number,
): ForgetCard {
  return (teamId, userId) => {
    for (const record of collections.list(teamId)) {
      const content = store.read(record);
      if (!content?.rows.some((row) => row.userId === userId && row.cardNumber !== null)) continue;
      const rows = content.rows.map((row) => (row.userId === userId ? { ...row, cardNumber: null } : row));
      store.save(record, { ...content, rows }, clock());
    }
  };
}
