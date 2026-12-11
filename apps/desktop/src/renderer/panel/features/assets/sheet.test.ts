import type { AssetDto, AssetSignatureDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { sheetAssetIds, sheetAssets, sheetByline, sheetClosing, sheetRows, signedStateText, SHEET_TITLE } from './sheet';

const asset = (patch: Partial<AssetDto> = {}): AssetDto => ({
  id: 'a1',
  ownerId: 'u1',
  ownerLabel: '준 (박성준)',
  category: '노트북',
  assetCode: 'WNB1000271',
  purpose: '사무용',
  note: '',
  reissue: false,
  serial: '',
  request: '',
  ...patch,
});
const SHARED = asset({ id: 's1', ownerId: null, ownerLabel: '공용', category: '서버', assetCode: 'WSV1017' });
const REISSUE = asset({ id: 'r1', category: '모니터', assetCode: '', reissue: true, serial: '3CQ1234XYZ' });
const COLLECTION = { requestedAt: '2026-12-09T00:00:00Z' };
const TEAM = { department: '텝섹', name: '제1 보안연구소' };
const signature = (assets: AssetDto[] | null): AssetSignatureDto => ({
  userId: 'u1',
  signedAt: '2026-12-09T01:00:00Z',
  strokes: [[{ x: 0.1, y: 0.2 }]],
  assets,
});

describe('sheetByline', () => {
  it('names the team, the signer and the collection', () => {
    const signer = { nickname: '준', name: '박성준' };

    expect(SHEET_TITLE).toBe('자산 확인서');
    expect(sheetByline({ team: TEAM, signer, collection: COLLECTION })).toBe(
      '텝섹 제1 보안연구소 · 준 (박성준) · 12월 9일 취합',
    );
  });

  it('leaves out what is missing: department, real name, collection', () => {
    const signer = { nickname: '준', name: null };

    expect(sheetByline({ team: { department: ' ', name: '연구소' }, signer, collection: null })).toBe('연구소 · 준');
    expect(sheetByline({ team: null, signer, collection: COLLECTION })).toBe('준 · 12월 9일 취합');
  });
});

describe('sheetRows', () => {
  it('keeps the given order and shows the purpose, or the reissue flag in its place', () => {
    expect(sheetRows([asset(), REISSUE, SHARED])).toEqual([
      { key: 'a1', category: '노트북', code: 'WNB1000271', detail: '사무용' },
      { key: 'r1', category: '모니터', code: '자산코드 없음', detail: '재발급 필요' },
      { key: 's1', category: '서버', code: 'WSV1017', detail: '공용 · 사무용' },
    ]);
  });
});

describe('sheetClosing', () => {
  it('states how many assets the signature covers', () => {
    expect(sheetClosing(3)).toBe('위 3건이 지금 제가 쓰는 자산과 같음을 확인합니다.');
    expect(sheetClosing(0)).toBe('지금 제가 쓰는 자산이 없음을 확인합니다.');
  });
});

describe('sheetAssets', () => {
  const current = [asset(), SHARED];

  it('draws the list as it was signed, not as it is now', () => {
    expect(sheetAssets(signature([REISSUE]), current)).toEqual([REISSUE]);
  });

  it('draws an empty sheet when an empty list was signed', () => {
    expect(sheetAssets(signature([]), current)).toEqual([]);
  });

  it('falls back to the current list only for an old signature without a snapshot, or without a signature', () => {
    expect(sheetAssets(signature(null), current)).toEqual(current);
    expect(sheetAssets(null, current)).toEqual(current);
  });
});

describe('sheetAssetIds', () => {
  it('lists the ids of the drawn rows in drawn order', () => {
    expect(sheetAssetIds([asset(), REISSUE, SHARED])).toEqual(['a1', 'r1', 's1']);
    expect(sheetAssetIds([])).toEqual([]);
  });
});

describe('signedStateText', () => {
  it('gives the day of the signature', () => {
    expect(signedStateText('2026-12-09T01:00:00Z')).toBe('서명 완료 12월 9일');
  });
});
