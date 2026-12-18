import { collectionLedgerKindSchema } from '@deeri/shared';
import { z } from 'zod';

/** 지난 취합의 엑셀 경로: /collections/:id/ledger/:kind */
export const collectionLedgerParamsSchema = z.object({ id: z.string().min(1), kind: collectionLedgerKindSchema });
