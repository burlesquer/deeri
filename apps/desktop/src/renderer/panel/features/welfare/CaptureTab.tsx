import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { CaptureViewer } from './CaptureViewer';
import { kstToday, monthOf, shiftMonth } from './dates';
import { LoadGuard, MonthNav } from './parts';
import { CAPTURE_ACTION_LABELS, captureCard, DEADLINE_TICK_MS, remainingAmount } from './sign-deadline';
import { useNow } from './useNow';
import { useWelfare, useWelfareLoad } from './welfare-context';

export interface CaptureTabProps {
  /** 캡처가 만들어지지 않을 때 우리카드 인증을 확인하러 간다. */
  onAccount: () => void;
}

/**
 * 캡처: 매월 1일에 만들어지는 전월 이용내역 화면.
 * 복후비 관리자가 취합을 요청하면 기한 안에 서명하고, 그 전이나 뒤에는 보기만 할 수 있다.
 */
export function CaptureTab({ onAccount }: CaptureTabProps) {
  const { overview, changed } = useWelfare();
  // 서명을 기다리는 달이 있으면 그 달부터. 없으면 가장 최근 캡처인 지난달이다.
  const [month, setMonth] = useState(() => overview.captureMonth ?? shiftMonth(monthOf(kstToday()), -1));
  const [viewing, setViewing] = useState(false);
  const { data, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.capture({ month }), month);
  const close = useCallback(() => setViewing(false), []);

  // 서명을 기다리는 동안에만 시계를 다시 읽는다: 남은 시간이 줄고, 기한이 되면 카드가 저절로 바뀐다.
  const pending = data?.collection?.signStatus === 'pending' ? data.collection : null;
  const now = useNow(DEADLINE_TICK_MS, pending !== null);
  const card = data ? captureCard(data, now) : null;

  // 화면이 서버보다 먼저 기한을 넘겼다: 서버의 상태와 메뉴·탭의 느낌표를 새로 맞춘다.
  const passed = pending !== null && remainingAmount(pending.deadline, now) === null;
  const sync = useRef<() => void>(() => undefined);
  sync.current = () => {
    reload();
    changed();
  };
  useEffect(() => {
    if (passed) sync.current();
  }, [passed]);

  const action = card?.action ?? null;
  return (
    <div className="stack stack-tight">
      <MonthNav
        month={month}
        canPrev={data?.hasPrev ?? false}
        canNext={data?.hasNext ?? false}
        onChange={(delta) => setMonth(shiftMonth(month, delta))}
      />
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && !card && <p className="welfare-card welfare-card-empty">이 달의 캡처가 아직 없습니다.</p>}
        {card && (
          <section className="welfare-card" aria-label="캡처 상태">
            <p className="capture-state">
              {card.mark === 'alert' && <AlertMark label="확인이 필요합니다" />}
              {card.mark === 'ok' && (
                <span className="capture-mark" aria-hidden="true">
                  OK
                </span>
              )}
              {card.lead}
            </p>
            {card.notes.map((note) => (
              <p className="welfare-small" key={note}>
                {note}
              </p>
            ))}
            {action && (
              <div className="row row-end">
                <Button
                  variant={action === 'sign' ? 'primary' : 'default'}
                  onClick={action === 'account' ? onAccount : () => setViewing(true)}
                >
                  {CAPTURE_ACTION_LABELS[action]}
                </Button>
              </div>
            )}
          </section>
        )}
      </LoadGuard>
      {viewing && data && (
        <CaptureViewer month={month} requested={data.collection !== null} onClose={close} onSigned={setData} onSignClosed={reload} />
      )}
    </div>
  );
}
