import type { Character } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { useRequest } from '../../../shared/hooks/useRequest';
import { armbandsFor } from '../../../shared/sprite/compose';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import type { ScreenProps } from '../../router';
import { CharacterPicker } from './CharacterPicker';

const SAVE_LABEL = '저장';
/** 이 화면에서 저장한 뒤, 보이는 캐릭터가 저장된 것과 같을 때의 버튼 글자 */
const SAVED_LABEL = '저장됨';
const SAVED_NOTICE = '저장했습니다.';

const sameCharacter = (a: Character, b: Character): boolean =>
  a.body === b.body && a.hat === b.hat && a.face === b.face && a.neck === b.neck;

export function CharacterScreen({ user }: ScreenProps) {
  const [draft, setDraft] = useState<Character | null>(null);
  const [saved, setSaved] = useState(false);
  const request = useRequest();
  if (!user) return null;

  const character = draft ?? user.character;
  const dirty = !sameCharacter(character, user.character);
  const shownIsSaved = saved && !dirty;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    // 저장되면 메인 프로세스가 session:changed로 새 캐릭터를 두 창에 알린다.
    const updated = await request.run(() => window.deeri.me.updateCharacter({ character }));
    if (!updated) return;
    setDraft(null);
    setSaved(true);
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <CharacterPicker value={character} onChange={setDraft} disabled={request.busy} armbands={armbandsFor(user.team)} />
      <ErrorNotice error={request.error} />
      {/* 저장 결과는 안내 상자 대신 버튼 글자로 알린다: 상자가 생기고 사라지며 버튼을 밀지 않는다. */}
      <Button type="submit" variant="primary" busy={request.busy} busyLabel="저장 중" disabled={!dirty}>
        {shownIsSaved ? SAVED_LABEL : SAVE_LABEL}
      </Button>
      {/* 눌리지 않는 버튼의 글자는 읽어 주지 않으므로, 화면 낭독에는 따로 알린다. */}
      <span className="visually-hidden" role="status">
        {shownIsSaved ? SAVED_NOTICE : ''}
      </span>
    </form>
  );
}
