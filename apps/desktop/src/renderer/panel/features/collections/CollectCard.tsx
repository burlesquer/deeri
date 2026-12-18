import type { ReactNode } from 'react';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import type { CollectCard as CollectCardText } from './collection-text';
import '../welfare/welfare.css';
import './collections.css';

export interface CollectCardProps {
  card: CollectCardText;
  /** 「회수」를 눌렀다. 진행 중인 취합이 없으면 null */
  onRecall?: (() => void) | null;
  /** 버튼 줄의 오른쪽 버튼들. 지난 취합처럼 보기만 하면 없다 */
  actions?: ReactNode;
  /** 안내 */
  children?: ReactNode;
}

/** 취합 화면의 카드: 서명 수와 남은 시간, 서명하지 않은 사람, 버튼 줄(왼쪽 끝에 「회수」) */
export function CollectCard({ card, onRecall = null, actions, children }: CollectCardProps) {
  return (
    <section className="welfare-card" aria-label="취합">
      <p className="capture-state" role="status">
        {card.mark === 'alert' && <AlertMark label="서명하지 않은 사람이 있습니다" />}
        {card.mark === 'ok' && (
          <span className="capture-mark" aria-hidden="true">
            OK
          </span>
        )}
        {card.lead}
      </p>
      <div className="collect-notes">
        {card.notes.map((note) => (
          <p key={note} className="welfare-small">
            {note}
          </p>
        ))}
      </div>
      {children}
      {(onRecall || actions) && (
        <div className="row row-end">
          {onRecall && (
            <Button className="collect-recall" aria-haspopup="dialog" onClick={onRecall}>
              회수
            </Button>
          )}
          {actions}
        </div>
      )}
    </section>
  );
}
