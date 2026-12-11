import type { Character } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { useRequest } from '../../../shared/hooks/useRequest';
import { armbandsFor } from '../../../shared/sprite/compose';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { CharacterPicker } from './CharacterPicker';

const sameCharacter = (a: Character, b: Character): boolean =>
  a.body === b.body && a.hat === b.hat && a.face === b.face && a.neck === b.neck;

export function CharacterScreen({ user }: ScreenProps) {
  const [draft, setDraft] = useState<Character | null>(null);
  const [saved, setSaved] = useState(false);
  const request = useRequest();
  if (!user) return null;

  const character = draft ?? user.character;
  const dirty = !sameCharacter(character, user.character);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSaved(false);
    // 저장되면 메인 프로세스가 session:changed로 새 캐릭터를 두 창에 알린다.
    const updated = await request.run(() => window.deeri.me.updateCharacter({ character }));
    if (!updated) return;
    setDraft(null);
    setSaved(true);
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <CharacterPicker
        value={character}
        onChange={(next) => {
          setDraft(next);
          setSaved(false);
        }}
        disabled={request.busy}
        armbands={armbandsFor(user.team)}
      />
      <ErrorNotice error={request.error} />
      {saved && !dirty && <Notice>저장했습니다.</Notice>}
      <Button type="submit" variant="primary" busy={request.busy} busyLabel="저장 중" disabled={!dirty}>
        저장
      </Button>
    </form>
  );
}
