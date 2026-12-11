import { assetItemSchema, type AssetDto, type AssetItemRequest, type AssetOptionsDto, type AssetScope } from '@deeri/shared';
import { scopeOf } from './asset-rows';

/** 자산 폼의 처음 값과 검증. (순수 계산) 규칙은 서버와 같은 공유 스키마를 쓴다. */
export interface AssetFormValues {
  scope: AssetScope;
  category: string;
  purpose: string;
  assetCode: string;
  note: string;
  /** 자산코드 재발급이 필요한지. 켜면 시리얼번호와 재발급 요청 칸이 나온다. */
  reissue: boolean;
  serial: string;
  request: string;
}

const ERROR_FIELDS = ['category', 'purpose', 'assetCode', 'note', 'serial', 'request'] as const;
type ErrorField = (typeof ERROR_FIELDS)[number];
export type AssetFormErrors = Partial<Record<ErrorField, string>>;
export type AssetFormResult = { ok: true; data: AssetItemRequest } | { ok: false; errors: AssetFormErrors };

export const CATEGORY_REQUIRED_MESSAGE = '구분을 선택해 주세요.';
export const PURPOSE_REQUIRED_MESSAGE = '용도를 선택해 주세요.';

/** 목록에 있는 값만 고른 것으로 친다: 적어 둔 뒤에 지워진 항목은 다시 골라야 한다(서버가 받지 않는다). */
const pick = (value: string, options: readonly string[]): string => (options.includes(value) ? value : '');

/** 새로 적을 때는 목록의 첫 항목을 골라 두고 내 자산으로 시작한다. 고칠 때는 지금 값에서 시작한다(대상은 바꿀 수 없다). */
export function initialAssetForm(asset: AssetDto | null, options: AssetOptionsDto): AssetFormValues {
  if (!asset) {
    return {
      scope: 'mine',
      category: options.categories[0] ?? '',
      purpose: options.purposes[0] ?? '',
      assetCode: '',
      note: '',
      reissue: false,
      serial: '',
      request: '',
    };
  }
  return {
    scope: scopeOf(asset),
    category: pick(asset.category, options.categories),
    purpose: pick(asset.purpose, options.purposes),
    assetCode: asset.assetCode,
    note: asset.note,
    reissue: asset.reissue,
    serial: asset.serial,
    request: asset.request,
  };
}

/** 재발급이 꺼져 있으면 보이지 않는 두 칸은 비워서 보낸다: 숨은 값 때문에 저장이 막히지 않는다. */
const visibleValues = (values: AssetFormValues): AssetFormValues =>
  values.reissue ? values : { ...values, serial: '', request: '' };

const isErrorField = (name: unknown): name is ErrorField => (ERROR_FIELDS as readonly unknown[]).includes(name);

export function validateAssetForm(values: AssetFormValues, options: AssetOptionsDto): AssetFormResult {
  const parsed = assetItemSchema.safeParse(visibleValues(values));
  // 칸마다 첫 오류 하나씩만 모은다.
  const schemaErrors = (parsed.success ? [] : parsed.error.issues).reduce<AssetFormErrors>((found, issue) => {
    const field = issue.path[0];
    return isErrorField(field) && !found[field] ? { ...found, [field]: issue.message } : found;
  }, {});
  const errors: AssetFormErrors = {
    ...schemaErrors,
    // 드롭다운의 오류는 "입력"이 아니라 "선택"으로 말한다.
    ...(options.categories.includes(values.category) ? {} : { category: CATEGORY_REQUIRED_MESSAGE }),
    ...(options.purposes.includes(values.purpose) ? {} : { purpose: PURPOSE_REQUIRED_MESSAGE }),
  };
  return parsed.success && Object.keys(errors).length === 0 ? { ok: true, data: parsed.data } : { ok: false, errors };
}
