/**
 * 펫 창의 단축키가 함께 쓰는 것. (순수 계산)
 * 단축키는 메인 프로세스가 펫 창의 before-input-event에서 받는다: 캐릭터를 한 번 눌러 펫 창에 초점이 있을 때만 듣는다.
 * 크기 조절은 pet-zoom.ts, 고정은 pet-pin.ts에 있다.
 */

/** 눌린 키 가운데 단축키가 보는 부분(Electron의 before-input-event가 주는 값) */
export interface PetKey {
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

/** 단축키가 다루는 쪽 */
export type PetPart = 'character' | 'menu';

/**
 * 단축키가 무엇을 다루는지: 보조 키(맥은 Cmd, 그 밖은 Ctrl)만 누르면 캐릭터, Alt(맥은 Option)를 더하면 메뉴.
 * 보조 키가 없거나 다른 쪽 보조 키가 함께 눌렸으면 null. Shift가 함께 눌렸어도 null이다: 펫 단축키는 Shift를 쓰지 않는다.
 *
 * Shift를 쓰지 않는 까닭: Ctrl/Cmd + Shift + '=' 는 Asana 데스크톱 앱이 어느 창에서나 가로채고(작업 만들기),
 * 윈도우의 Ctrl + Shift + 0 은 입력 언어 전환과 겹친다. 그래서 메뉴 쪽도 Shift가 아니라 Alt다.
 * Alt(Option)를 누르면 같은 키가 다른 글자를 내기도 한다(맥의 '≠', '¬' 등): 단축키는 키의 자리(code)를 먼저 본다.
 */
export function petShortcutPart(input: PetKey, platform: string): PetPart | null {
  const held = platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta;
  if (!held || input.shift) return null;
  return input.alt ? 'menu' : 'character';
}
