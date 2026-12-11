import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { CaptureViewer } from './CaptureViewer';
import { kstToday, monthOf, shiftMonth } from './dates';
import { LoadGuard, MonthNav } from './parts';
import { captureCard, DEADLINE_TICK_MS } from './sign-deadline';
import { useNow } from './useNow';
import { useWelfare, useWelfareLoad } from './welfare-context';

/**
 * 캡처: 매월 1일에 만들어지는 전월 이용내역 화면.
 * 기한 안에 서명하고, 기한이 지나면 "서명 기한 지남"이 된다. 서명했거나 기한이 지난 캡처는 보기만 할 수 있다.
 */
export function CaptureTab() {
  const { changed } = useWelfare();
  // 캡처는 지난달 것이 가장 최근이다.
  const [month, setMonth] = useState(() => shiftMonth(monthOf(kstToday()), -1));
  const [viewing, setViewing] = useState(false);
  const { data, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.capture({ month }), month);
  const close = useCallback(() => setViewing(false), []);

  const capture = data?.capture ?? null;
  // 서명을 기다리는 동안에만 시계를 다시 읽는다: 남은 시간이 줄고, 기한이 되면 카드가 저절로 바뀐다.
  const now = useNow(DEADLINE_TICK_MS, capture?.status === 'unsigned');
  const card = capture ? captureCard(capture, now) : null;

  // 화면이 서버보다 먼저 기한을 넘겼다: 서버의 상태와 메뉴·탭의 느낌표를 새로 맞춘다.
  const passed = capture?.status === 'unsigned' && card?.status === 'deemed';
  const sync = useRef<() => void>(() => undefined);
  sync.current = () => {
    reload();
    changed();
  };
  useEffect(() => {
    if (passed) sync.current();
  }, [passed]);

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
              {card.status === 'unsigned' ? (
                <AlertMark label="서명이 필요합니다" />
              ) : (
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
            <div className="row row-end">
              <Button variant={card.status === 'unsigned' ? 'primary' : 'default'} onClick={() => setViewing(true)}>
                {card.button}
              </Button>
            </div>
          </section>
        )}
      </LoadGuard>
      {viewing && <CaptureViewer month={month} onClose={close} onSigned={setData} onSignClosed={reload} />}
    </div>
  );
}
