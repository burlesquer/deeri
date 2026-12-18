import { describe, expect, it } from 'vitest';
import { panelHeightFor } from './panel-height';

const CONTENT = { paddingHeight: 48, contentHeight: 418, dialogNeed: 0 };

describe('panelHeightFor', () => {
  it('adds the title strip, the padding and a little slack, rounded up to whole pixels', () => {
    expect(panelHeightFor({ ...CONTENT, frameHeight: 512, bodyHeight: 467.2 })).toBe(513);
  });

  it('asks for the same height whatever the window height is now, so fitting cannot loop', () => {
    // 배율 125%에서 실제로 잰 값: 정수로 읽으면 제목 띠가 45px와 44px를 오가 창이 끝없이 떨렸다.
    const before = panelHeightFor({ ...CONTENT, frameHeight: 512, bodyHeight: 467.2000122 });
    const after = panelHeightFor({ ...CONTENT, frameHeight: 514.4000244, bodyHeight: 469.6000061 });

    expect(after).toBe(before);
  });

  it('is not pushed over a whole pixel by the noise in measured sizes', () => {
    const exact = { paddingHeight: 48, contentHeight: 417.2, dialogNeed: 0 };
    expect(panelHeightFor({ ...exact, frameHeight: 512, bodyHeight: 467.2 })).toBe(512);
    expect(panelHeightFor({ ...exact, frameHeight: 512.0000244, bodyHeight: 467.2 })).toBe(512);
  });

  it('gives an open dialog the room it needs', () => {
    expect(panelHeightFor({ ...CONTENT, frameHeight: 512, bodyHeight: 467.2, dialogNeed: 640 })).toBe(640);
  });
});
