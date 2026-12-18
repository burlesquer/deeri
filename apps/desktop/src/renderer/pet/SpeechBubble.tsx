import type { BubbleSide } from '../../common/pet-layout';
import { gridToPaths, validateGrid } from '../shared/sprite/grid';
import type { BubbleSaying, BubbleState } from './bubble-state';
import { bubbleLines } from './lock-reason';

const linesOf = (saying: BubbleSaying): readonly string[] =>
  saying.itemId === null ? saying.text.split('\n') : bubbleLines(saying.reason);

const TAIL_COLUMNS = 4;
const TAIL_ROWS = 7;
/** 테두리 두께(3px)와 같은 칸 크기 */
const TAIL_CELL_PX = 3;

/**
 * 캐릭터를 가리키는 계단 모양 꼬리(왼쪽을 향한다). 맨 오른쪽 열이 말풍선의 테두리 위에 겹쳐져,
 * 흰 칸이 그 부분의 테두리를 지워 말풍선과 꼬리가 한 덩어리로 보인다. 왼쪽 말풍선에서는 CSS로 좌우를 뒤집는다.
 */
const TAIL_PATHS = gridToPaths(
  validateGrid('bubble-tail', ['...K', '..KW', '.KWW', 'KWWW', '.KWW', '..KW', '...K'], TAIL_COLUMNS, TAIL_ROWS),
);

export interface SpeechBubbleProps {
  state: BubbleState;
  side: BubbleSide;
  onDismiss: () => void;
}

/**
 * 잠긴 칩이나 패널의 꺼진 버튼을 눌렀을 때 캐릭터 옆에 뜨는 말풍선.
 * 알림 영역(role="status")은 항상 있고 그 안의 말풍선만 생겼다 사라진다: 누르는 순간 이유가 읽힌다.
 * 떠 있는 동안에만 마우스를 받는다(data-hit). 떠나는 중에는 이미 눌리지 않는다.
 */
export function SpeechBubble({ state, side, onDismiss }: SpeechBubbleProps) {
  return (
    <div className="pet-bubble-live" role="status" aria-live="polite">
      {state.phase !== 'hidden' && (
        // 말이 바뀔 때마다(seq) 새로 만들어 등장 애니메이션을 다시 튼다.
        <div
          key={state.seq}
          className="pet-bubble"
          data-side={side}
          data-phase={state.phase}
          data-hit={state.phase === 'showing' ? '' : undefined}
          title="누르면 닫힙니다"
          onClick={onDismiss}
        >
          <svg
            className="pet-bubble-tail"
            width={TAIL_COLUMNS * TAIL_CELL_PX}
            height={TAIL_ROWS * TAIL_CELL_PX}
            viewBox={`0 0 ${TAIL_COLUMNS} ${TAIL_ROWS}`}
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            {TAIL_PATHS.map((path) => (
              <path key={path.fill} fill={path.fill} d={path.d} />
            ))}
          </svg>
          {linesOf(state).map((line) => (
            <span className="pet-bubble-line" key={line}>
              {line}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
