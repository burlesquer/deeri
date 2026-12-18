import { describe, expect, it } from 'vitest';
import {
  assetCollectionDetailDtoSchema,
  assetCollectionMemberDtoSchema,
  assetLedgerDtoSchema,
  assetListDtoSchema,
  assetMemberDetailDtoSchema,
  assetMyCollectionsDtoSchema,
  assetMySheetDtoSchema,
  assetOptionsDtoSchema,
  assetOverviewDtoSchema,
  assetSignatureDtoSchema,
  assetTeamDtoSchema,
} from './assets-dto';

const AT = '2026-12-09T00:00:00.000Z';
const PAST = { id: 'c1', scope: '', requestedAt: AT, deadline: '2026-12-11T12:00:00.000Z', state: 'ended', open: true, total: 2, signed: 1 };
const COLLECTION = { ...PAST, state: 'active', active: true };

const OVERVIEW = {
  isManager: true,
  managerNickname: '바기',
  collection: COLLECTION,
  myStatus: 'pending',
  confirmedAt: null,
  askedAgain: false,
  badge: true,
};

const ASSET = {
  id: 'a1',
  ownerId: null,
  ownerLabel: '공용',
  category: '서버',
  assetCode: 'WSV1017',
  purpose: '사무용',
  note: '',
  reissue: false,
  serial: '',
  request: '',
};

const MEMBER = {
  userId: 'u1',
  nickname: '준',
  name: null,
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  status: 'confirmed',
  confirmedAt: AT,
  askedAgain: false,
  listChanged: true,
  assetCount: 3,
  sharedCount: 0,
};

describe('asset response schemas', () => {
  it('accepts the overview, with and without a collection', () => {
    expect(assetOverviewDtoSchema.safeParse(OVERVIEW).success).toBe(true);
    expect(assetOverviewDtoSchema.safeParse({ ...OVERVIEW, collection: null, myStatus: null }).success).toBe(true);
  });

  it('rejects a status from the old design, a missing badge and a collection without its active flag', () => {
    expect(assetOverviewDtoSchema.safeParse({ ...OVERVIEW, myStatus: 'submitted' }).success).toBe(false);
    expect(assetOverviewDtoSchema.safeParse({ ...OVERVIEW, badge: undefined }).success).toBe(false);
    const { active: _active, ...oldCollection } = COLLECTION;
    expect(assetOverviewDtoSchema.safeParse({ ...OVERVIEW, collection: oldCollection }).success).toBe(false);
  });

  it('accepts a list with shared items (no owner) and reissue items without a code', () => {
    const reissue = { ...ASSET, id: 'a2', ownerId: 'u1', ownerLabel: '준', assetCode: '', reissue: true, serial: '3CQ' };

    expect(assetListDtoSchema.safeParse({ assets: [ASSET, reissue] }).success).toBe(true);
    expect(assetListDtoSchema.safeParse({ assets: [{ ...ASSET, reissue: undefined }] }).success).toBe(false);
    expect(assetListDtoSchema.safeParse({ assets: [{ ...ASSET, assetCode: undefined }] }).success).toBe(false);
  });

  it('accepts the dropdown options', () => {
    expect(assetOptionsDtoSchema.safeParse({ categories: ['노트북'], purposes: ['사무용'] }).success).toBe(true);
    expect(assetOptionsDtoSchema.safeParse({ categories: ['노트북'] }).success).toBe(false);
  });

  it('accepts the team view and checks each member', () => {
    const team = { collection: COLLECTION, members: [MEMBER], canSend: false, ledgerReady: true, counts: { assets: 3, reissues: 0 } };

    expect(assetTeamDtoSchema.safeParse(team).success).toBe(true);
    expect(assetTeamDtoSchema.safeParse({ ...team, collection: null, members: [{ ...MEMBER, status: null }] }).success).toBe(true);
    expect(assetTeamDtoSchema.safeParse({ ...team, members: [{ ...MEMBER, character: null }] }).success).toBe(false);
    expect(assetTeamDtoSchema.safeParse({ ...team, members: [{ ...MEMBER, assetCount: -1 }] }).success).toBe(false);
    expect(assetTeamDtoSchema.safeParse({ ...team, counts: { assets: -1, reissues: 0 } }).success).toBe(false);
  });

  it('accepts one member with or without a signature, and only points inside the signing area', () => {
    const signature = { userId: 'u1', signedAt: AT, strokes: [[{ x: 0, y: 1 }, { x: 0.5, y: 0.5 }]], assets: [ASSET] };
    const detail = { member: MEMBER, assets: [ASSET], signature };

    expect(assetMemberDetailDtoSchema.safeParse(detail).success).toBe(true);
    expect(assetMemberDetailDtoSchema.safeParse({ ...detail, signature: null }).success).toBe(true);
    expect(
      assetMemberDetailDtoSchema.safeParse({ ...detail, signature: { ...signature, strokes: [[{ x: 1.2, y: 0 }]] } }).success,
    ).toBe(false);
  });

  it('accepts my signature with the signed list, which is null for an old signature', () => {
    const signature = { userId: 'u1', signedAt: AT, strokes: [[{ x: 0, y: 1 }]], assets: [ASSET] };

    expect(assetSignatureDtoSchema.safeParse(signature).success).toBe(true);
    expect(assetSignatureDtoSchema.safeParse({ ...signature, assets: [] }).success).toBe(true);
    expect(assetSignatureDtoSchema.safeParse({ ...signature, assets: null }).success).toBe(true);
    expect(assetSignatureDtoSchema.safeParse({ ...signature, assets: undefined }).success).toBe(false);
    expect(assetSignatureDtoSchema.safeParse({ ...signature, assets: [{ ...ASSET, category: 1 }] }).success).toBe(false);
  });

  it('accepts my past collections and what each person signed then', () => {
    const { assetCount: _assets, sharedCount: _shared, confirmedAt: _confirmed, ...member } = MEMBER;
    const person = { ...member, status: 'signed', signedAt: AT, left: true };
    const signature = { userId: 'u1', signedAt: AT, strokes: [[{ x: 0, y: 1 }]], assets: [ASSET] };
    const detail = { collection: PAST, members: [{ ...person, assetCount: 3, sharedCount: 1 }], ledgers: ['main'] };

    expect(assetMyCollectionsDtoSchema.safeParse({ collections: [{ ...PAST, status: 'deemed', signedAt: null }] }).success).toBe(true);
    expect(assetMyCollectionsDtoSchema.safeParse({ collections: [PAST] }).success).toBe(false);
    expect(assetMySheetDtoSchema.safeParse({ signature, assets: [ASSET] }).success).toBe(true);
    expect(assetMySheetDtoSchema.safeParse({ signature: null, assets: null }).success).toBe(true);
    expect(assetMySheetDtoSchema.safeParse({ signature: null }).success).toBe(false);
    expect(assetCollectionDetailDtoSchema.safeParse(detail).success).toBe(true);
    expect(assetCollectionDetailDtoSchema.safeParse({ ...detail, members: [{ ...person, assetCount: null, sharedCount: null }] }).success).toBe(true);
    expect(assetCollectionMemberDtoSchema.safeParse({ collection: PAST, member: person, signature, deemedAssets: null }).success).toBe(true);
    expect(assetCollectionMemberDtoSchema.safeParse({ collection: PAST, member: person, signature: null, deemedAssets: [ASSET] }).success).toBe(true);
  });

  it('needs a file body for the ledger', () => {
    expect(assetLedgerDtoSchema.safeParse({ fileName: '대장.xlsx', base64: 'UEs=' }).success).toBe(true);
    expect(assetLedgerDtoSchema.safeParse({ fileName: '대장.xlsx', base64: '' }).success).toBe(false);
  });
});
