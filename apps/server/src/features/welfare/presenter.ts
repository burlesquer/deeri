import type { WelfareTransactionDto } from '@deeri/shared';
import type { TransactionRecord } from './transactionRepository.js';

export function toTransactionDto(record: TransactionRecord): WelfareTransactionDto {
  return {
    id: `${record.date}:${record.approvalNo}`,
    date: record.date,
    merchant: record.merchant,
    amount: record.amount,
    category: record.category,
  };
}

export const totalOf = (items: readonly { amount: number }[]): number =>
  items.reduce((sum, item) => sum + item.amount, 0);

export const iso = (epochMs: number): string => new Date(epochMs).toISOString();
