import { WHY } from '../../why';
import { CHARACTER_PARTS, type Character, type CharacterPart } from '@deeri/shared';
import { useRef, useState } from 'react';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { NO_ARMBANDS, type ArmbandFlags } from '../../../shared/sprite/compose';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { tabId, tabPanelId, Tabs } from '../../../shared/ui/Tabs';
import {
  pageOfPick,
  PART_TABS,
  partCountLabel,
  PICKS_PER_PAGE,
  randomCharacter,
  sameCharacter,
  wornLines,
} from './picker-parts';
import './character.css';

export interface CharacterPickerProps {
  value: Character;
  onChange: (character: Character) => void;
  disabled?: boolean;
  /** 미리보기에 채울 완장(팀 관리자, 복후비 관리자) */
  armbands?: ArmbandFlags;
  /** 되돌아갈 캐릭터(저장된 것). 주면 「원래대로」 버튼이 보이고, 지금 모습과 같으면 눌리지 않는다. */
  original?: Character;
}

/** 가입 화면에서 오류 상자가 두 줄로 떠도 창 높이 한도(800)를 넘지 않는 크기 */
const PREVIEW_SCALE = 6;
const PICK_SCALE = 3;
const TABS_LABEL = '꾸밀 곳';
const RANDOM_LABEL = '랜덤으로 뽑기';
const REVERT_LABEL = '원래대로';

/** 캐릭터 고르기: 위에 미리보기, 아래에 탭마다 그 부품을 입힌 그림을 쪽으로 넘겨 고른다. */
export function CharacterPicker({
  value,
  onChange,
  disabled = false,
  armbands = NO_ARMBANDS,
  original,
}: CharacterPickerProps) {
  const [part, setPart] = useState<CharacterPart>('body');
  const [page, setPage] = useState(() => pageOfPick(value.body));
  const actionsRef = useRef<HTMLDivElement>(null);

  const picks = CHARACTER_PARTS[part].map((name, index) => ({ name, index }));
  const shown = paginate(picks, page, PICKS_PER_PAGE);
  const worn = wornLines(value);

  /** 탭을 옮기면 지금 고른 것이 있는 쪽을 연다. */
  const openPart = (next: CharacterPart): void => {
    setPart(next);
    setPage(pageOfPick(value[next]));
  };

  /** 한꺼번에 갈아입히고, 열려 있는 탭에서 그 부품이 있는 쪽을 연다. */
  const wear = (next: Character): void => {
    onChange(next);
    setPage(pageOfPick(next[part]));
  };

  /** 되돌리면 누른 버튼이 곧 눌리지 않게 되므로, 초점을 잃지 않게 옆의 첫 버튼으로 옮긴다. */
  const revertTo = (saved: Character): void => {
    wear(saved);
    actionsRef.current?.querySelector('button')?.focus();
  };

  return (
    <div className="picker">
      <div className="picker-preview">
        <CharacterSprite character={value} armbands={armbands} scale={PREVIEW_SCALE} float />
        <div className="picker-worn">
          <p>{worn.name}</p>
          <p className="picker-worn-lines">
            {worn.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </p>
        </div>
        <div className="picker-actions" ref={actionsRef}>
          <Button size="small" onClick={() => wear(randomCharacter())} disabled={disabled}>
            {RANDOM_LABEL}
          </Button>
          {original && (
            <Button size="small" onClick={() => revertTo(original)} disabled={disabled || sameCharacter(value, original)} why={disabled ? undefined : WHY.characterSame}>
              {REVERT_LABEL}
            </Button>
          )}
        </div>
      </div>
      <Tabs label={TABS_LABEL} tabs={PART_TABS} value={part} onChange={openPart} />
      <div className="picker-panel" role="tabpanel" id={tabPanelId(part)} aria-labelledby={tabId(part)}>
        <ListHead title={partCountLabel(part)}>
          <Pager page={shown.page} pageCount={shown.pageCount} onChange={setPage} label={partCountLabel(part)} disabled={disabled} />
        </ListHead>
        <div className="picker-picks">
          {shown.items.map(({ name, index }) => (
            <button
              key={name}
              type="button"
              className="pick"
              aria-pressed={value[part] === index}
              disabled={disabled}
              onClick={() => onChange({ ...value, [part]: index })}
            >
              <CharacterSprite character={{ ...value, [part]: index }} scale={PICK_SCALE} />
              <span className="pick-name">{name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
