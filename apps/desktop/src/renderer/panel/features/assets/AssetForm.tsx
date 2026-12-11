import { ASSET_LIMITS, type AssetDto, type AssetListDto, type AssetOptionsDto, type AssetScope } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { FormActions } from '../../../shared/ui/FormActions';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { SelectField } from '../../../shared/ui/SelectField';
import { TextField } from '../../../shared/ui/TextField';
import { initialAssetForm, validateAssetForm, type AssetFormErrors, type AssetFormValues } from './asset-forms';
import { SHARED_LABEL } from './asset-rows';
import { useAssetsRequest } from './assets-context';
// 폼 상자는 팀 정보 수정과 같은 틀을 쓴다.
import '../team/team.css';

const REISSUE_OFF = 'off';
const REISSUE_ON = 'on';
const REISSUE_OPTIONS = [
  { value: REISSUE_OFF, label: '필요 없음' },
  { value: REISSUE_ON, label: '필요' },
];

export interface AssetFormProps {
  /** 고칠 자산. 없으면 새로 적는다. */
  asset: AssetDto | null;
  options: AssetOptionsDto;
  /** 자산 관리자의 닉네임. 있으면 맨 위에 사용자(나 / 공용) 칸이 나온다. 팀원의 폼은 언제나 자기 것이라 null이다. */
  managerNickname: string | null;
  onSaved: (list: AssetListDto) => void;
  onClose: () => void;
}

/**
 * 자산 추가·수정. 화면 안에서 펼치고, 펼친 동안에는 목록을 접는다. 아래의 「취소 | 저장」으로 그만두거나 저장한다.
 * 코드 재발급을 "필요"로 고르면 자산코드가 선택이 되고 시리얼번호와 재발급 요청 칸이 나온다.
 */
export function AssetForm({ asset, options, managerNickname, onSaved, onClose }: AssetFormProps) {
  const [initial] = useState<AssetFormValues>(() => initialAssetForm(asset, options));
  const [values, setValues] = useState<AssetFormValues>(initial);
  const [errors, setErrors] = useState<AssetFormErrors>({});
  const saving = useAssetsRequest();
  const busy = saving.busy;
  const guard = useDiscardGuard({ dirty: isDirty(initial, values), busy, onClose });

  const change = <K extends keyof AssetFormValues>(field: K) => (value: AssetFormValues[K]): void =>
    setValues((current) => ({ ...current, [field]: value }));

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const checked = validateAssetForm(values, options);
    setErrors(checked.ok ? {} : checked.errors);
    if (!checked.ok) return;
    const item = checked.data;
    const list = await saving.run(() =>
      asset ? window.deeri.assets.updateItem({ id: asset.id, item }) : window.deeri.assets.createItem(item),
    );
    if (list) onSaved(list);
  };

  const scopeOptions: readonly { value: AssetScope; label: string }[] = [
    { value: 'mine', label: `나 (${managerNickname ?? ''})` },
    { value: 'shared', label: SHARED_LABEL },
  ];

  return (
    <div className="team-screen">
      <section className="team-head" aria-labelledby="asset-form-title">
        <FormTitle
          title={asset ? '자산 수정' : '자산 추가'}
          id="asset-form-title"
          level={2}
        />
        <form className="stack stack-tight" onSubmit={(event) => void save(event)} noValidate>
          {managerNickname !== null && (
            <SelectField
              label="사용자"
              value={values.scope}
              options={scopeOptions}
              onChange={(next) => change('scope')(next === 'shared' ? 'shared' : 'mine')}
              hint={asset ? '사용자는 바꿀 수 없습니다.' : '자산 관리자에게만 나오는 칸입니다.'}
              // 고칠 때는 대상을 바꿀 수 없다.
              disabled={busy || asset !== null}
            />
          )}
          <div className="field-pair">
            <SelectField
              label="구분"
              value={values.category}
              options={options.categories}
              onChange={change('category')}
              error={errors.category}
              disabled={busy}
              autoFocus
            />
            <SelectField
              label="용도"
              value={values.purpose}
              options={options.purposes}
              onChange={change('purpose')}
              error={errors.purpose}
              disabled={busy}
            />
          </div>
          <TextField
            label={values.reissue ? '자산코드 (선택)' : '자산코드'}
            value={values.assetCode}
            onChange={change('assetCode')}
            error={errors.assetCode}
            hint={values.reissue ? undefined : '자산 뒷면 스티커의 바코드 번호'}
            placeholder={values.reissue ? '스티커가 없으면 비워 두세요' : undefined}
            maxLength={ASSET_LIMITS.assetCodeMax}
            disabled={busy}
          />
          <div className="field-pair">
            <SelectField
              label="코드 재발급"
              value={values.reissue ? REISSUE_ON : REISSUE_OFF}
              options={REISSUE_OPTIONS}
              onChange={(next) => change('reissue')(next === REISSUE_ON)}
              disabled={busy}
            />
            <TextField
              label="비고 (선택)"
              value={values.note}
              onChange={change('note')}
              error={errors.note}
              placeholder="예: 듀얼 왼쪽"
              maxLength={ASSET_LIMITS.noteMax}
              disabled={busy}
            />
          </div>
          {values.reissue && (
            <div className="field-pair">
              <TextField
                label="시리얼번호 (선택)"
                value={values.serial}
                onChange={change('serial')}
                error={errors.serial}
                maxLength={ASSET_LIMITS.serialMax}
                disabled={busy}
              />
              <TextField
                label="재발급 요청 (선택)"
                value={values.request}
                onChange={change('request')}
                error={errors.request}
                placeholder="예: 스티커 훼손"
                maxLength={ASSET_LIMITS.reissueRequestMax}
                disabled={busy}
              />
            </div>
          )}
          <ErrorNotice error={saving.error} />
          <FormActions onCancel={guard.requestClose} cancelDisabled={busy}>
            <Button type="submit" size="small" variant="primary" busy={busy} busyLabel="저장 중">
              저장
            </Button>
          </FormActions>
        </form>
        {guard.dialog}
      </section>
    </div>
  );
}
