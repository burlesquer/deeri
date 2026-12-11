import { useState } from 'react';
import { useRequest } from '../../../shared/hooks/useRequest';
import { TeamCodeForm } from './TeamCodeForm';
import { TeamFinder } from './TeamFinder';
import { TeamInfoForm } from './TeamInfoForm';
import { TeamOptions } from './TeamOptions';
import type { TeamMode } from './team-choice';
import './team.css';

/**
 * 팀이 없는 사람의 팀 관리 화면.
 * 가입을 요청하거나 팀을 만들면 메인 프로세스가 내 정보를 방송하고, 화면은 그 방송으로 대기 화면이나 팀원 목록으로 바뀐다.
 */
export function TeamEmpty() {
  const [mode, setMode] = useState<TeamMode>('find');
  const creating = useRequest();

  return (
    <div className="stack">
      <p className="team-empty" id="team-empty-title">
        <strong className="team-empty-title">아직 팀이 없습니다.</strong> 팀 관리자가 승인하면 팀원이 됩니다.
      </p>
      <TeamOptions value={mode} onChange={setMode} disabled={creating.busy} />
      {mode === 'find' && <TeamFinder />}
      {mode === 'code' && <TeamCodeForm />}
      {mode === 'create' && (
        <TeamInfoForm
          submitLabel="팀 만들기"
          busyLabel="만드는 중"
          onSubmit={(values) => void creating.run(() => window.deeri.team.create(values))}
          busy={creating.busy}
          error={creating.error}
        />
      )}
    </div>
  );
}
