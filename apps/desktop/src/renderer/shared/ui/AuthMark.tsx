import './controls.css';

export interface AuthMarkProps {
  /** 화면 낭독기에 읽어 줄 뜻 (예: 재인증이 필요합니다) */
  label: string;
}

/** 16칸 격자 위의 자물쇠: 고리(위)와 몸통. 열쇠 구멍은 바탕색으로 비워 둔다. */
const LOCK_PATH = 'M6 3h4v1h1v3h1v6H4V7h1V4h1zM7 5v2h2V5zM7 9v2h2V9z';

/**
 * 인증하거나 팀에 들어가야 쓸 수 있다는 노란 자물쇠. 느낌표(AlertMark)와 같은 틀에 그림만 다르다:
 * 느낌표는 "들어가면 볼 것이 있다", 자물쇠는 "지금은 쓸 수 없다"이다.
 */
export function AuthMark({ label }: AuthMarkProps) {
  return (
    <span className="auth-mark" role="img" aria-label={label}>
      <svg width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
        <path fill="currentColor" fillRule="evenodd" d={LOCK_PATH} />
      </svg>
    </span>
  );
}
