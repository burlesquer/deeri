import { WELFARE_LIMITS } from '@deeri/shared';
import { creditFor, type BalanceSources } from './balance.js';
import type { WelfareSettingsRepository } from './settingsRepository.js';
import type { WelfareTransactionRepository } from './transactionRepository.js';

/** DB에서 잔액 계산에 필요한 값(기입한 전월 잔액, 크레딧 이력, 달별 사용금액)을 읽어 온다. */
export interface BalanceReader {
  sourcesFor(userId: string, teamId: string): BalanceSources;
  creditOf(teamId: string, month: string): number;
}

interface Deps {
  settings: WelfareSettingsRepository;
  transactions: WelfareTransactionRepository;
}

export function createBalanceReader({ settings, transactions }: Deps): BalanceReader {
  const creditLookup = (teamId: string): ((month: string) => number) => {
    const history = settings.credits(teamId);
    return (month) => creditFor(month, history, WELFARE_LIMITS.defaultMonthlyCredit);
  };

  return {
    sourcesFor(userId, teamId) {
      const used = transactions.usedByMonth(userId);
      return {
        anchors: settings.prevBalances(userId),
        creditOf: creditLookup(teamId),
        usedOf: (month) => used.get(month) ?? 0,
      };
    },

    creditOf: (teamId, month) => creditLookup(teamId)(month),
  };
}
