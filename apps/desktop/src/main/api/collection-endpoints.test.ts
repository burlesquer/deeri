import type { CollectionRequest } from '@deeri/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ok } from '../../common/result';
import type { ApiClient, ApiRequest } from './client';
import { collectionDetailDtoSchema, collectionListDtoSchema } from './collection-dto';
import { collectionMemberPath, createCollectionEndpoints } from './collection-endpoints';

const AT = '2026-12-17T01:00:00.000Z';
const COLLECTION = { id: 'c1', scope: '', requestedAt: AT, deadline: AT, state: 'recalled', open: true, total: 5, signed: 3 };
const ROOT = '/weekly-report/admin/collections';

const setup = () => {
  const sent: ApiRequest<unknown>[] = [];
  const request = vi.fn(async (req: ApiRequest<unknown>) => {
    sent.push(req);
    return ok(null);
  });
  const endpoints = createCollectionEndpoints<CollectionRequest, null, z.infer<typeof collectionDetailDtoSchema>>(
    { request } as unknown as ApiClient,
    ROOT,
    { view: z.null(), detail: collectionDetailDtoSchema },
  );
  return { sent, endpoints };
};

describe('collection endpoints', () => {
  it('asks for the list, one collection, a new request, another deadline and a recall, and the excel of a past one', async () => {
    const { sent, endpoints } = setup();

    await endpoints.list();
    await endpoints.detail({ id: 'c/1' });
    await endpoints.request({ replaces: 'c1' });
    await endpoints.changeDeadline({ id: 'c1', deadline: AT });
    await endpoints.recall({ id: 'c1' });
    await endpoints.ledger({ id: 'c/1', kind: 'final' });

    expect(sent.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      { method: 'GET', path: ROOT, body: undefined },
      { method: 'GET', path: `${ROOT}/c%2F1`, body: undefined },
      { method: 'POST', path: ROOT, body: { replaces: 'c1' } },
      { method: 'PUT', path: `${ROOT}/c1/deadline`, body: { deadline: AT } },
      { method: 'POST', path: `${ROOT}/c1/recall`, body: undefined },
      { method: 'GET', path: `${ROOT}/c%2F1/ledger/final`, body: undefined },
    ]);
    expect(sent.every((req) => req.auth === true)).toBe(true);
  });

  it('escapes both ids in the path of one past member', () => {
    expect(collectionMemberPath(ROOT, { id: 'a/b', userId: '../x' })).toBe(`${ROOT}/a%2Fb/members/..%2Fx`);
  });
});

describe('collection response schemas', () => {
  it('accepts the three states and refuses an unknown one', () => {
    const states = ['active', 'ended', 'recalled'];
    expect(collectionListDtoSchema.safeParse({ collections: states.map((state) => ({ ...COLLECTION, state })) }).success).toBe(true);
    expect(collectionListDtoSchema.safeParse({ collections: [{ ...COLLECTION, state: 'open' }] }).success).toBe(false);
  });

  it('needs to know whether each member has left the team', () => {
    const member = { userId: 'u1', nickname: '호두', name: null, character: { body: 0, hat: 0, face: 0, neck: 0 }, status: 'signed', signedAt: AT };
    const detail = (left?: boolean) => ({ collection: COLLECTION, members: [{ ...member, left }], ledgers: ['main'] });
    expect(collectionDetailDtoSchema.safeParse(detail(true)).success).toBe(true);
    expect(collectionDetailDtoSchema.safeParse(detail()).success).toBe(false);
    expect(collectionDetailDtoSchema.safeParse({ ...detail(true), ledgers: ['other'] }).success).toBe(false);
  });
});
