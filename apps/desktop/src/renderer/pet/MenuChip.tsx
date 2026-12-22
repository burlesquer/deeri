import { PixelIcon } from '../shared/sprite/PixelIcon';
import { AlertMark } from '../shared/ui/AlertMark';
import { AuthMark } from '../shared/ui/AuthMark';
import type { MenuItem } from './menu-items';

export interface MenuChipProps {
  item: MenuItem;
  /** 차례로 튀어나오는 순서 */
  delayMs: number;
  /** 단계가 바뀐 직후 초점을 받을 칩인지 */
  autoFocus: boolean;
  /** 캐릭터가 지금 이 칩이 잠긴 이유를 말하고 있는지 (노란 테두리) */
  asked: boolean;
  onChoose: (item: MenuItem) => void;
}

/**
 * 메뉴 칩 하나. 잠긴 칩은 disabled 대신 aria-disabled를 쓴다:
 * 초점은 지나갈 수 있어 이유(hint)를 들을 수 있고, 누르면(Enter·Space도) 캐릭터가 말풍선으로 이유를 말한다.
 */
export function MenuChip({ item, delayMs, autoFocus, asked, onChoose }: MenuChipProps) {
  const hintId = `pet-chip-hint-${item.id}`;
  return (
    <button
      type="button"
      className="pet-chip"
      data-hit
      style={{ animationDelay: `${delayMs}ms` }}
      data-asked={asked || undefined}
      aria-disabled={item.disabled || undefined}
      aria-describedby={item.hint ? hintId : undefined}
      title={item.hint ?? undefined}
      autoFocus={autoFocus}
      onClick={() => onChoose(item)}
    >
      <PixelIcon name={item.icon} />
      <span>{item.label}</span>
      {item.badge?.kind === 'auth' && (
        <span className="pet-chip-alert">
          <AuthMark label={item.badge.label} />
        </span>
      )}
      {item.badge?.kind === 'alert' && (
        <span className="pet-chip-alert">
          <AlertMark label={item.badge.label} />
        </span>
      )}
      {item.hint && (
        <span className="visually-hidden" id={hintId}>
          {item.hint}
        </span>
      )}
    </button>
  );
}
