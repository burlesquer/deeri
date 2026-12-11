import type { WelfareAlarmsDto } from '@deeri/shared';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { Switch } from '../../../shared/ui/Switch';
import { ALARM_OPTIONS, withAlarm } from './labels';
import { LoadGuard } from './parts';
import { useWelfareLoad, useWelfareRequest } from './welfare-context';
import './welfare-manage.css';

/** 알림: 켜고 끄는 즉시 저장한다. */
export function AlarmsScreen() {
  const { data, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.alarms());
  const saving = useWelfareRequest();

  const toggle = async (key: keyof WelfareAlarmsDto, on: boolean): Promise<void> => {
    if (!data) return;
    const before = data;
    const next = withAlarm(before, key, on);
    // 먼저 화면을 바꾸고, 저장에 실패하면 되돌린다.
    setData(next);
    const saved = await saving.run(() => window.deeri.welfare.setAlarms(next));
    setData(saved ?? before);
  };

  return (
    <div className="stack">
      <Notice>알림은 슬랙 DM으로만 옵니다.</Notice>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <ul className="alarm-list">
            {ALARM_OPTIONS.map((option) => (
              <li className="alarm" key={option.key}>
                <Switch
                  label={option.label}
                  description={option.description}
                  checked={data[option.key]}
                  // 저장이 끝나기 전에 다른 토글을 누르면 순서가 엉킬 수 있어 잠깐 잠근다.
                  disabled={saving.busy}
                  onChange={(on) => void toggle(option.key, on)}
                />
              </li>
            ))}
          </ul>
        )}
        {saving.error && (
          <>
            <ErrorNotice error={saving.error} />
            <p className="welfare-small">저장하지 못해 이전 설정으로 되돌렸습니다.</p>
          </>
        )}
      </LoadGuard>
    </div>
  );
}
