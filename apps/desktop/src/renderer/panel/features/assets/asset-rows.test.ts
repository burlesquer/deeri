import type { AssetDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { assetRow, countText, mineTitle, pastTitle, scopeOf } from './asset-rows';

const asset = (patch: Partial<AssetDto> = {}): AssetDto => ({
  id: 'a1',
  ownerId: 'u1',
  ownerLabel: '바기 (박기현)',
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
const REISSUE = asset({ id: 'r1', category: '모니터', assetCode: '', reissue: true, serial: '3CQ1234XYZ', request: '스티커 훼손' });

describe('scopeOf', () => {
  it('treats an asset without an owner as shared', () => {
    expect(scopeOf(asset())).toBe('mine');
    expect(scopeOf(SHARED)).toBe('shared');
  });
});

describe('assetRow', () => {
  it('writes the category and code on top and the purpose and note below', () => {
    expect(assetRow(asset({ note: '듀얼 왼쪽' }))).toEqual({
      id: 'a1',
      title: '노트북 · WNB1000271',
      meta: ['사무용', '듀얼 왼쪽'],
    });
    expect(assetRow(asset()).meta).toEqual(['사무용']);
  });

  it('marks a shared asset', () => {
    expect(assetRow(SHARED).meta).toEqual(['공용', '사무용']);
  });

  it('flags an asset that needs its code reissued, with the serial if there is one', () => {
    expect(assetRow(REISSUE)).toEqual({
      id: 'r1',
      title: '모니터 · 자산코드 없음',
      meta: ['사무용', '재발급 필요', 'S/N 3CQ1234XYZ'],
    });
    expect(assetRow({ ...REISSUE, assetCode: 'WMN1', serial: '' })).toMatchObject({
      title: '모니터 · WMN1',
      meta: ['사무용', '재발급 필요'],
    });
  });

  it('ignores a serial left on an asset that is not flagged', () => {
    expect(assetRow(asset({ serial: '3CQ' })).meta).toEqual(['사무용']);
  });
});

describe('mineTitle', () => {
  it('counts only my assets for a member', () => {
    expect(mineTitle([asset(), REISSUE])).toBe('내 자산 2건');
    expect(mineTitle([])).toBe('내 자산 0건');
  });

  it('counts shared assets apart for the asset manager', () => {
    expect(mineTitle([asset(), SHARED, { ...SHARED, id: 's2' }])).toBe('내 자산 1건 · 공용 2건');
  });
});

describe('pastTitle', () => {
  it('counts what that collection kept, and gives no count when nothing was kept', () => {
    expect(pastTitle([asset(), SHARED])).toBe('취합한 자산 1건 · 공용 1건');
    expect(pastTitle([])).toBe('취합한 자산 0건');
    expect(pastTitle(null)).toBe('취합한 자산');
  });
});

describe('countText', () => {
  it('adds the shared part only when there is one', () => {
    expect(countText(6, 2)).toBe('자산 6건 (공용 2건)');
    expect(countText(3, 0)).toBe('자산 3건');
  });
});
