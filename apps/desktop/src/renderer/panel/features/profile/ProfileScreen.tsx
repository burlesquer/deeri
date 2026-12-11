import { useState } from 'react';
import { Button } from '../../../shared/ui/Button';
import type { ScreenProps } from '../../router';
import { CharacterScreen } from '../character/CharacterScreen';
import { UpdateScreen } from '../update/UpdateScreen';
import { AccountTab } from './AccountTab';
import { MenuTab } from './MenuTab';
import './profile.css';

const TABS = ['character', 'account', 'menu', 'app'] as const;
type ProfileTab = (typeof TABS)[number];

const TAB_LABELS: Readonly<Record<ProfileTab, string>> = {
  character: '캐릭터',
  account: '계정',
  menu: '메뉴',
  app: '앱 정보',
};

/** 내 정보: 화면이 길어지지 않게 캐릭터 / 계정 / 메뉴 / 앱 정보를 나눠서 하나씩 보여 준다. 탈퇴는 계정 맨 아래에 있다. */
export function ProfileScreen(props: ScreenProps) {
  const [tab, setTab] = useState<ProfileTab>('character');
  const { user } = props;
  if (!user) return null;

  return (
    <div className="stack">
      <div className="profile-tabs" role="group" aria-label="내 정보 구역">
        {TABS.map((id) => (
          <Button key={id} pressed={tab === id} onClick={() => setTab(id)}>
            {TAB_LABELS[id]}
          </Button>
        ))}
      </div>
      {tab === 'character' && <CharacterScreen {...props} />}
      {tab === 'account' && <AccountTab user={user} />}
      {tab === 'menu' && <MenuTab user={user} />}
      {tab === 'app' && <UpdateScreen embedded />}
    </div>
  );
}
