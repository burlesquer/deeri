import type { UserDto } from '@deeri/shared';
import { useState } from 'react';
import { memberLabel, NAME_MISSING_NOTICE } from '../../../../common/team-info';
import { useRequest } from '../../../shared/hooks/useRequest';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { PasswordEditor, ProfileEditor } from './AccountEditors';
import { DeleteAccount } from './DeleteAccount';

type Editing = 'profile' | 'password';

/** 이름을 아직 넣지 않은 사람의 줄에 닉네임 뒤로 보이는 표시 */
const NAME_EMPTY_MARK = '이름 없음';

const PASSWORD_MASK = '********';

interface RowProps {
  label: string;
  /** 버튼이 무엇을 바꾸는지 (읽어 주는 이름). 없으면 label */
  editLabel?: string;
  value: string;
  /** 이 줄을 고치는 중인지 */
  editing: boolean;
  onEdit: () => void;
}

function EditableRow({ label, editLabel = label, value, editing, onEdit }: RowProps) {
  return (
    <div className="account-row">
      <dt className="account-label">{label}</dt>
      <dd className="account-value">{value}</dd>
      <Button size="small" pressed={editing} onClick={onEdit} aria-label={`${editLabel} 수정`}>
        수정
      </Button>
    </div>
  );
}

/** 바꿀 수 없는 값: 버튼 없이 빗금 바탕으로 잠겨 있음을 보인다. */
function FixedRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="account-row account-row-fixed">
      <dt className="account-label">{label}</dt>
      <dd className="account-value">{value}</dd>
    </div>
  );
}

/**
 * 계정 정보. 한 번에 한 항목만 펼쳐서 고친다(화면이 창 높이를 넘지 않게).
 * 고치는 폼은 저장하거나 닫으면 사라지므로, 입력한 비밀번호가 화면 상태에 남지 않는다.
 * 로그아웃은 맨 아래, 「회원 탈퇴」와 같은 줄에 있다(펫 메뉴에는 없다).
 */
export function AccountTab({ user }: { user: UserDto }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const logout = useRequest();

  // 성공하면 메인 프로세스가 세션을 지우고 패널을 닫는다. 서버에 닿지 못해도 이 기기에서는 로그아웃된다.
  const signOut = (): void => {
    void logout.run(() => window.deeri.auth.logout());
  };

  const toggle = (target: Editing) => (): void => {
    setSaved(null);
    setEditing((current) => (current === target ? null : target));
  };
  const done = (message: string) => (): void => {
    setEditing(null);
    setSaved(message);
  };
  const cancel = (): void => setEditing(null);

  return (
    <div className="stack">
      <div className="account-fixed">
        <dl className="account-rows">
          <FixedRow label="로그인 ID" value={user.loginId} />
          <FixedRow label="Slack ID" value={user.slackId} />
        </dl>
        <p className="account-note">로그인 아이디와 슬랙 아이디는 바꿀 수 없습니다.</p>
      </div>
      <dl className="account-rows">
        {/* 닉네임과 이름은 한 줄에 `닉네임 (이름)`으로 보이고 함께 고친다. */}
        <EditableRow
          label="닉네임"
          editLabel="닉네임과 이름"
          value={user.name ? memberLabel(user) : `${user.nickname} (${NAME_EMPTY_MARK})`}
          editing={editing === 'profile'}
          onEdit={toggle('profile')}
        />
        <EditableRow label="비밀번호" value={PASSWORD_MASK} editing={editing === 'password'} onEdit={toggle('password')} />
      </dl>
      {saved && <Notice>{saved}</Notice>}
      {/* 고치는 폼이 열려 있을 때는 안내를 접어 화면 높이를 지킨다. */}
      {!saved && user.name === null && editing === null && <Notice>{NAME_MISSING_NOTICE}</Notice>}
      {editing === 'profile' && (
        <ProfileEditor current={user} onSaved={done('닉네임과 이름을 저장했습니다.')} onCancel={cancel} />
      )}
      {editing === 'password' && <PasswordEditor onSaved={done('비밀번호를 바꿨습니다.')} onCancel={cancel} />}
      <ErrorNotice error={logout.error} />
      <DeleteAccount
        user={user}
        beside={
          <Button busy={logout.busy} busyLabel="로그아웃 중" onClick={signOut}>
            <PixelIcon name="exit" />
            로그아웃
          </Button>
        }
      />
    </div>
  );
}
