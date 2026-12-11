import { CHARACTER_PARTS, type Character, type CharacterPart } from '@deeri/shared';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { NO_ARMBANDS, type ArmbandFlags } from '../../../shared/sprite/compose';
import { Button } from '../../../shared/ui/Button';
import './character.css';

export interface CharacterPickerProps {
  value: Character;
  onChange: (character: Character) => void;
  disabled?: boolean;
  /** 미리보기에 채울 완장(팀 관리자, 복후비 관리자) */
  armbands?: ArmbandFlags;
}

const PART_LABELS: readonly (readonly [CharacterPart, string])[] = [
  ['body', '캐릭터'],
  ['hat', '모자'],
  ['face', '얼굴'],
  ['neck', '목'],
];

const PREVIEW_SCALE = 8;

/** 부품마다 무작위로 하나씩 고른 새 캐릭터 */
export function randomCharacter(random: () => number = Math.random): Character {
  const pick = (part: CharacterPart): number =>
    Math.floor(random() * CHARACTER_PARTS[part].length);
  return { body: pick('body'), hat: pick('hat'), face: pick('face'), neck: pick('neck') };
}

export function CharacterPicker({ value, onChange, disabled = false, armbands = NO_ARMBANDS }: CharacterPickerProps) {
  return (
    <div className="picker">
      <div className="picker-preview">
        <CharacterSprite character={value} armbands={armbands} scale={PREVIEW_SCALE} float />
        <Button onClick={() => onChange(randomCharacter())} disabled={disabled}>
          랜덤으로 뽑기
        </Button>
      </div>
      {PART_LABELS.map(([part, label]) => (
        <fieldset className="picker-group" key={part} disabled={disabled}>
          <legend className="picker-legend">{label}</legend>
          <div className="picker-chips">
            {CHARACTER_PARTS[part].map((name, index) => (
              <Button
                key={name}
                size="small"
                pressed={value[part] === index}
                onClick={() => onChange({ ...value, [part]: index })}
              >
                {name}
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
