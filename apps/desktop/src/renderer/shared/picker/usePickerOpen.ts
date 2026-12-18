import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import { usePickerGroup } from './PickerGroup';

/** 고른 칸(없으면 첫 칸)으로 초점을 옮긴다. */
const focusList = (list: HTMLElement | null): void => list?.querySelector<HTMLElement>('button.pick-cell[tabindex="0"]')?.focus();

export interface PickerOpenInput {
  id: string;
  disabled: boolean;
  /** Esc로 접을 때 더 할 일 */
  onEscape: () => void;
}

export interface PickerOpen {
  isOpen: boolean;
  /** 펼친 창이 들어갈 자리 */
  slot: HTMLElement | null;
  toggleRef: RefObject<HTMLButtonElement | null>;
  listRef: RefObject<HTMLDivElement | null>;
  open: () => void;
  /** 펼치고 초점을 목록으로 옮긴다. */
  openByKeyboard: () => void;
  close: () => void;
  /** 접고 초점을 펼침 버튼으로 돌려놓는다. */
  closeToToggle: () => void;
}

/** 날짜·시간 칸 하나를 여닫고, 그때 키보드 초점을 옮긴다. */
export function usePickerOpen({ id, disabled, onEscape }: PickerOpenInput): PickerOpen {
  const { openId, setOpenId, slot } = usePickerGroup();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** 키보드로 펼쳤는지. 펼친 창은 옆 칸보다 뒤에 있어서, 탭 키로 찾아가게 두지 않고 바로 옮겨 준다. */
  const isByKeyboardRef = useRef(false);
  const isOpen = openId === id && !disabled;
  const isLockedOpen = openId === id && disabled;

  const open = (): void => setOpenId(id);
  const close = (): void => setOpenId(null);
  const closeToToggle = (): void => {
    close();
    toggleRef.current?.focus();
  };
  const openByKeyboard = (): void => {
    if (isOpen) return focusList(listRef.current);
    isByKeyboardRef.current = true;
    open();
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.isComposing) return;
    // 펼친 창만 접고, 폼이나 확인 창까지 닫히지 않게 한다.
    event.preventDefault();
    onEscape();
    closeToToggle();
  });
  useEffect(() => {
    if (!isOpen) return undefined;
    const listener = (event: KeyboardEvent): void => onKeyDown(event);
    window.addEventListener('keydown', listener, true);
    if (isByKeyboardRef.current) focusList(listRef.current);
    isByKeyboardRef.current = false;
    return () => window.removeEventListener('keydown', listener, true);
  }, [isOpen]);
  useEffect(() => {
    // 저장하는 동안 잠긴 칸이 풀리면서 저절로 다시 펼쳐지지 않게 한다.
    if (isLockedOpen) setOpenId(null);
  }, [isLockedOpen, setOpenId]);

  return { isOpen, slot, toggleRef, listRef, open, openByKeyboard, close, closeToToggle };
}
