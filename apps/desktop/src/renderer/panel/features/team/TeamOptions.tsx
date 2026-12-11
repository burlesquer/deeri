import { Button } from '../../../shared/ui/Button';
import { TEAM_MODE_LABELS, TEAM_MODES, type TeamMode } from './team-choice';
import './team.css';

export interface TeamOptionsProps {
  value: TeamMode;
  onChange: (mode: TeamMode) => void;
  disabled?: boolean;
}

/** 부서·팀 찾기 / 팀 코드로 요청 / 새 팀 만들기 토글. 하나만 눌린 상태가 된다. */
export function TeamOptions({ value, onChange, disabled }: TeamOptionsProps) {
  return (
    <div className="team-options" role="group" aria-label="팀을 얻는 방법">
      {TEAM_MODES.map((mode) => (
        <Button key={mode} pressed={value === mode} onClick={() => onChange(mode)} disabled={disabled}>
          {TEAM_MODE_LABELS[mode]}
        </Button>
      ))}
    </div>
  );
}
