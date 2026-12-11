import { WELFARE_LIMITS } from '@deeri/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import { AMOUNT_INVALID_MESSAGE, amountInputText, formatWon, parseAmount } from './money';
import { LoadGuard } from './parts';
import { useWelfareLoad, useWelfareRequest } from './welfare-context';

/** 크레딧 관리: 한 사람이 한 달에 받는 금액. 팀원 모두에게 같은 값이 적용된다. */
export function CreditTab() {
  const { data, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.adminCredit());
  const [draft, setDraft] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [savedAmount, setSavedAmount] = useState<number | null>(null);
  const saving = useWelfareRequest();
  const current = data?.monthlyCredit ?? null;

  // 서버 값을 받으면(처음, 저장 뒤) 입력칸을 그 값으로 맞춘다.
  useEffect(() => {
    if (current !== null) setDraft(amountInputText(current));
  }, [current]);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSavedAmount(null);
    const monthlyCredit = parseAmount(draft);
    if (monthlyCredit === null) return setFieldError(AMOUNT_INVALID_MESSAGE);
    setFieldError(null);
    const saved = await saving.run(() => window.deeri.welfare.setAdminCredit({ monthlyCredit }));
    if (!saved) return;
    setData(saved);
    setSavedAmount(saved.monthlyCredit);
  };

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      <form className="stack stack-tight" onSubmit={(event) => void save(event)} noValidate>
        <TextField
          label="한 사람의 한 달 크레딧 (원)"
          value={draft}
          onChange={setDraft}
          error={fieldError}
          hint={`기본값은 ${formatWon(WELFARE_LIMITS.defaultMonthlyCredit)}입니다.`}
          inputMode="numeric"
          disabled={saving.busy}
        />
        <p className="welfare-small">저장하면 이번 달부터 팀원 모두에게 적용됩니다.</p>
        <ErrorNotice error={saving.error} />
        {savedAmount !== null && <Notice>{formatWon(savedAmount)}으로 저장했습니다.</Notice>}
        <div className="row row-end">
          <Button type="submit" variant="primary" busy={saving.busy} busyLabel="저장 중">
            저장
          </Button>
        </div>
      </form>
    </LoadGuard>
  );
}
