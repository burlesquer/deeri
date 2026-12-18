import type { WelfareMyCollectionDto, WelfareTransactionDto } from '@deeri/shared';
import { memberOf, toCollectionDto, type CollectionView } from '../collections/book.js';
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

/** 내가 대상이 아닌 취합은 본인 화면에서 없는 것과 같다. */
export function toMyCollectionDto(view: CollectionView | null, userId: string): WelfareMyCollectionDto | null {
  const member = memberOf(view, userId);
  return view && member && { ...toCollectionDto(view), signStatus: member.status, askedAgain: member.askedAgain };
}
