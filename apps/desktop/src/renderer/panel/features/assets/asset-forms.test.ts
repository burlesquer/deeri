import { ASSET_LIMITS, type AssetDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  CATEGORY_REQUIRED_MESSAGE,
  initialAssetForm,
  PURPOSE_REQUIRED_MESSAGE,
  validateAssetForm,
  type AssetFormValues,
} from './asset-forms';

const OPTIONS = { categories: ['노트북', '모니터'], purposes: ['사무용', '개발용'] };

const ASSET: AssetDto = {
  id: 'a1',
  ownerId: 'u1',
  ownerLabel: '준',
  category: '모니터',
  assetCode: 'WMN0000196',
  purpose: '개발용',
  note: '듀얼 왼쪽',
  reissue: false,
  serial: '',
  request: '',
};

const values = (patch: Partial<AssetFormValues> = {}): AssetFormValues => ({
  scope: 'mine',
  category: '노트북',
  purpose: '사무용',
  assetCode: 'WNB1000271',
  note: '',
  reissue: false,
  serial: '',
  request: '',
  ...patch,
});

describe('initialAssetForm', () => {
  it('starts a new asset as mine, on the first option of each dropdown, with reissue off', () => {
    expect(initialAssetForm(null, OPTIONS)).toEqual(values({ assetCode: '' }));
  });

  it('starts an edit from the asset, including its scope and reissue fields', () => {
    expect(initialAssetForm(ASSET, OPTIONS)).toEqual(
      values({ category: '모니터', purpose: '개발용', assetCode: 'WMN0000196', note: '듀얼 왼쪽' }),
    );
    const shared = { ...ASSET, ownerId: null, assetCode: '', reissue: true, serial: '3CQ', request: '스티커 훼손' };
    expect(initialAssetForm(shared, OPTIONS)).toMatchObject({
      scope: 'shared',
      assetCode: '',
      reissue: true,
      serial: '3CQ',
      request: '스티커 훼손',
    });
  });

  it('clears a dropdown whose option was removed, so it has to be chosen again', () => {
    expect(initialAssetForm({ ...ASSET, category: '태블릿' }, OPTIONS)).toMatchObject({ category: '', purpose: '개발용' });
    expect(initialAssetForm(null, { categories: [], purposes: [] })).toMatchObject({ category: '', purpose: '' });
  });
});

describe('validateAssetForm', () => {
  it('accepts a plain asset and trims its text', () => {
    expect(validateAssetForm(values({ assetCode: ' WNB1000271 ', note: ' 메모 ' }), OPTIONS)).toEqual({
      ok: true,
      data: values({ note: '메모' }),
    });
  });

  it('requires the asset code unless reissue is on', () => {
    expect(validateAssetForm(values({ assetCode: '  ' }), OPTIONS)).toEqual({
      ok: false,
      errors: { assetCode: '자산코드를 입력해 주세요.' },
    });
    expect(validateAssetForm(values({ assetCode: '', reissue: true }), OPTIONS)).toEqual({
      ok: true,
      data: values({ assetCode: '', reissue: true }),
    });
  });

  it('sends the serial and request only when reissue is on', () => {
    const filled = values({ reissue: true, assetCode: '', serial: ' 3CQ1234XYZ ', request: '스티커 훼손' });

    expect(validateAssetForm(filled, OPTIONS)).toEqual({
      ok: true,
      data: { ...filled, serial: '3CQ1234XYZ' },
    });
    expect(validateAssetForm({ ...filled, reissue: false, assetCode: 'WMN1' }, OPTIONS)).toEqual({
      ok: true,
      data: values({ assetCode: 'WMN1' }),
    });
  });

  it('does not let a hidden, too-long reissue field block saving', () => {
    const hidden = values({ serial: 'x'.repeat(ASSET_LIMITS.serialMax + 1) });

    expect(validateAssetForm(hidden, OPTIONS).ok).toBe(true);
    expect(validateAssetForm({ ...hidden, reissue: true }, OPTIONS)).toEqual({
      ok: false,
      errors: { serial: `시리얼번호는 ${ASSET_LIMITS.serialMax}자 이하여야 합니다.` },
    });
  });

  it('reports each field once, and dropdowns as a choice', () => {
    const bad = values({
      category: '태블릿',
      purpose: '',
      assetCode: 'x'.repeat(ASSET_LIMITS.assetCodeMax + 1),
      note: 'x'.repeat(ASSET_LIMITS.noteMax + 1),
      reissue: true,
      request: 'x'.repeat(ASSET_LIMITS.reissueRequestMax + 1),
    });

    expect(validateAssetForm(bad, OPTIONS)).toEqual({
      ok: false,
      errors: {
        category: CATEGORY_REQUIRED_MESSAGE,
        purpose: PURPOSE_REQUIRED_MESSAGE,
        assetCode: `자산코드는 ${ASSET_LIMITS.assetCodeMax}자 이하여야 합니다.`,
        note: `비고는 ${ASSET_LIMITS.noteMax}자 이하여야 합니다.`,
        request: `재발급 요청은 ${ASSET_LIMITS.reissueRequestMax}자 이하여야 합니다.`,
      },
    });
  });

  it('keeps the chosen scope', () => {
    expect(validateAssetForm(values({ scope: 'shared' }), OPTIONS)).toMatchObject({ ok: true, data: { scope: 'shared' } });
  });
});
