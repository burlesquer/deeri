import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefCallback,
} from 'react';
import './picker.css';

interface PickerGroupValue {
  /** 펼쳐진 칸. 한 번에 하나만 펼친다. */
  openId: string | null;
  setOpenId: (id: string | null) => void;
  /** 펼친 창이 들어갈 자리 */
  slot: HTMLElement | null;
  setSlot: RefCallback<HTMLElement>;
}

const PickerGroupContext = createContext<PickerGroupValue | null>(null);

export function usePickerGroup(): PickerGroupValue {
  const value = useContext(PickerGroupContext);
  if (!value) throw new Error('날짜·시간 칸은 PickerGroup이나 PickerArea 안에 두어야 합니다.');
  return value;
}

/**
 * 펼친 창이 아래 내용을 덮는 화면: 칸들의 줄을 두고, 그 아래의 내용은 PickerCover에 넣는다.
 * 패널 창은 높이에 한계가 있으므로, 긴 화면은 덮어야 스크롤이 생기지 않는다. 짧은 폼은 PickerGroup을 쓴다.
 */
export function PickerArea({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const value = useMemo(() => ({ openId, setOpenId, slot, setSlot }), [openId, slot]);
  const isOpen = openId !== null;

  const onClick = useEffectEvent((event: MouseEvent): void => {
    // 칸은 스스로 여닫는다. 같은 줄의 다른 버튼(조회)을 누르면 결과를 가리지 않게 접는다.
    const path = event.composedPath();
    const box = path.find((target) => target instanceof Element && target.matches('.pick-box'));
    // 덮인 내용 안에 다른 묶음의 칸이 있을 수 있다(일정 폼의 시간).
    const isOwnBox = box instanceof Element && box.closest('.pick-group') === areaRef.current;
    if (!isOwnBox && !(slot && path.includes(slot))) setOpenId(null);
  });
  useEffect(() => {
    if (!isOpen) return undefined;
    // 누르는 순간(pointerdown)에 접으면 아래 버튼이 올라와 버려 눌리지 않는다. 눌린 뒤에 접는다.
    const listener = (event: MouseEvent): void => onClick(event);
    document.addEventListener('click', listener);
    return () => document.removeEventListener('click', listener);
  }, [isOpen]);

  return (
    <PickerGroupContext value={value}>
      <div className="pick-group" ref={areaRef}>
        {children}
      </div>
    </PickerGroupContext>
  );
}

function PickerSlot() {
  const { setSlot } = usePickerGroup();
  return <div className="pick-slot" ref={setSlot} />;
}

/** 펼친 창이 덮을 내용. 펼친 창은 칸이 아니라 줄 전체의 너비로 나온다. */
export function PickerCover({ children }: { children: ReactNode }) {
  return (
    <div className="pick-stage">
      <PickerSlot />
      <div className="stack stack-tight">{children}</div>
    </div>
  );
}

export interface PickerGroupProps {
  /** 칸들을 늘어놓는 줄의 클래스 (예: field-pair) */
  className: string;
  children: ReactNode;
}

/** 짧은 폼의 날짜·시간 칸들: 펼친 창이 아래를 밀어내며 나오고, 패널 창이 그만큼 커진다. */
export function PickerGroup({ className, children }: PickerGroupProps) {
  return (
    <PickerArea>
      <div className={className}>{children}</div>
      <PickerSlot />
    </PickerArea>
  );
}
