import { WHY } from '../../why';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import type { StatusCard } from './status-card';
import '../welfare/welfare.css';

export interface CollectionCardProps {
  card: StatusCard;
  /** 카드의 버튼(열어서 서명하기 / 크게 보기)을 눌렀다. 목록을 아직 받지 못했으면 null: 버튼이 꺼진다. */
  onOpen: (() => void) | null;
}

/** 내 자산 맨 위의 취합 카드. 복후비의 캡처 카드와 같은 모양이다: 서명해야 하면 느낌표와 서명 버튼, 서명했으면 OK와 크게 보기. */
export function CollectionCard({ card, onOpen }: CollectionCardProps) {
  return (
    <section className="welfare-card" aria-label="취합 서명 상태">
      <p className="capture-state">
        {card.status === 'pending' && <AlertMark label="서명이 필요합니다" />}
        {card.status === 'confirmed' && (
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
      {card.button !== null && (
        <div className="row row-end">
          <Button
            variant={card.status === 'pending' ? 'primary' : 'default'}
            disabled={onOpen === null}
            why={WHY.loading}
            onClick={() => onOpen?.()}
          >
            {card.button}
          </Button>
        </div>
      )}
    </section>
  );
}
