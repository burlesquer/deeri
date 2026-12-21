import { describe, expect, it } from 'vitest';
import {
  adjustRange,
  clipBox,
  dragAnchor,
  dragTo,
  FINE_PAGE_COUNT,
  gridView,
  isFree,
  pageOf,
  pickSlot,
  slotLine,
  viewEnd,
  type Range,
  isPastSlot,
  isTaken,
  linePx,
} from './grid';

const H = (hour: number, minute = 0): number => hour * 60 + minute;
const busy: Range[] = [
  { startMin: H(10), endMin: H(11) },
  { startMin: H(13, 10), endMin: H(14, 30) },
];

describe('gridView', () => {
  it('shows the whole day in thirty-minute rows', () => {
    const view = gridView(30, 0);

    expect(view.start).toBe(H(9));
    expect(view.count).toBe(20);
    expect(viewEnd(view)).toBe(H(19));
  });

  it('pages a three-hour window in ten-minute rows, ending the last page at 19:00', () => {
    expect(FINE_PAGE_COUNT).toBe(4);
    expect(gridView(10, 0).start).toBe(H(9));
    expect(gridView(10, 1).start).toBe(H(12));
    expect(gridView(10, 3).start).toBe(H(16));
    expect(viewEnd(gridView(10, 3))).toBe(H(19));
    expect(gridView(10, 99).start).toBe(H(16));
    expect(gridView(10, -1).start).toBe(H(9));
    expect(gridView(10, 2).count).toBe(18);
  });

  it('finds the page that holds a time', () => {
    expect(pageOf(H(9))).toBe(0);
    expect(pageOf(H(11, 50))).toBe(0);
    expect(pageOf(H(12))).toBe(1);
    expect(pageOf(H(18, 30))).toBe(3);
    expect(pageOf(H(7))).toBe(0);
  });
});

describe('picking', () => {
  it('knows when a range is free', () => {
    expect(isFree(busy, H(11), H(13, 10))).toBe(true);
    expect(isFree(busy, H(10, 50), H(11, 10))).toBe(false);
  });

  it('picks a free cell', () => {
    expect(pickSlot(busy, null, H(9), 30, null)).toEqual({ startMin: H(9), endMin: H(9, 30) });
    expect(pickSlot(busy, null, H(9, 20), 10, null)).toEqual({ startMin: H(9, 20), endMin: H(9, 30) });
  });

  it('refuses a cell that is fully taken', () => {
    expect(pickSlot(busy, null, H(10), 30, null)).toBeNull();
    expect(pickSlot(busy, null, H(13, 30), 30, null)).toBeNull();
  });

  it('takes only the free part of a half-taken cell', () => {
    expect(pickSlot(busy, null, H(13), 30, null)).toEqual({ startMin: H(13), endMin: H(13, 10) });
    expect(pickSlot(busy, null, H(14), 30, null)).toBeNull();
    expect(pickSlot(busy, null, H(14, 30), 30, null)).toEqual({ startMin: H(14, 30), endMin: H(15) });
  });

  it('snaps to the ten-minute step next to meetings at odd times', () => {
    const odd: Range[] = [{ startMin: H(9), endMin: H(9, 15) }, { startMin: H(10, 25), endMin: H(11) }];

    expect(pickSlot(odd, null, H(9), 30, null)).toEqual({ startMin: H(9, 20), endMin: H(9, 30) });
    expect(pickSlot(odd, null, H(10), 30, null)).toEqual({ startMin: H(10), endMin: H(10, 20) });
  });

  it('extends the selection when a later cell is picked and the gap is free', () => {
    const first = pickSlot(busy, null, H(11), 30, null);

    expect(pickSlot(busy, first, H(12, 30), 30, null)).toEqual({ startMin: H(11), endMin: H(13) });
  });

  it('starts over when a meeting sits between, or an earlier cell is picked', () => {
    const first = { startMin: H(9), endMin: H(9, 30) };

    expect(pickSlot(busy, first, H(11, 30), 30, null)).toEqual({ startMin: H(11, 30), endMin: H(12) });
    expect(pickSlot(busy, { startMin: H(12), endMin: H(12, 30) }, H(11), 30, null)).toEqual({
      startMin: H(11),
      endMin: H(11, 30),
    });
  });

  it('moves the end back when a cell inside the selection is picked', () => {
    const wide = { startMin: H(11), endMin: H(13) };

    expect(pickSlot(busy, wide, H(11, 30), 30, null)).toEqual({ startMin: H(11), endMin: H(12) });
    expect(pickSlot(busy, wide, H(11), 30, null)).toEqual({ startMin: H(11), endMin: H(11, 30) });
    expect(pickSlot(busy, wide, H(11, 10), 10, null)).toEqual({ startMin: H(11), endMin: H(11, 20) });
  });

  it('refuses cells that already ended today', () => {
    expect(pickSlot([], null, H(9), 30, H(9, 30))).toBeNull();
    expect(pickSlot([], null, H(9, 30), 30, H(9, 40))).toEqual({ startMin: H(9, 30), endMin: H(10) });
  });

  it('never runs past 19:00', () => {
    expect(pickSlot([], null, H(18, 30), 30, null)).toEqual({ startMin: H(18, 30), endMin: H(19) });
  });
});

describe('dragging', () => {
  const cell = { startMin: H(11, 30), endMin: H(12) };

  it('spans from the pressed cell to the dragged cell, down or up', () => {
    expect(dragTo(busy, cell, H(12, 30), 30)).toEqual({ startMin: H(11, 30), endMin: H(13) });
    expect(dragTo(busy, cell, H(11), 30)).toEqual({ startMin: H(11), endMin: H(12) });
  });

  it('shrinks again when the drag comes back', () => {
    expect(dragTo(busy, cell, H(12, 30), 30)).toEqual({ startMin: H(11, 30), endMin: H(13) });
    expect(dragTo(busy, cell, H(12), 30)).toEqual({ startMin: H(11, 30), endMin: H(12, 30) });
    expect(dragTo(busy, cell, H(11, 30), 30)).toEqual(cell);
  });

  it('stops at a meeting and at 19:00', () => {
    expect(dragTo(busy, cell, H(13), 30)).toBeNull();
    expect(dragTo(busy, cell, H(10, 30), 30)).toBeNull();
    expect(dragTo([], { startMin: H(18), endMin: H(18, 30) }, H(18, 30), 30)).toEqual({ startMin: H(18), endMin: H(19) });
  });

  it('anchors a fresh pick on the pressed cell', () => {
    const picked = pickSlot(busy, null, H(11, 30), 30, null);

    expect(picked && dragAnchor(null, picked, H(11, 30))).toEqual(cell);
    // 고른 구간의 첫 칸을 다시 눌러도 그 칸에서 새로 시작한 것이다.
    expect(dragAnchor({ startMin: H(11, 30), endMin: H(13) }, cell, H(11, 30))).toEqual(cell);
    // 사이에 회의가 있어 새로 시작한 경우
    expect(dragAnchor({ startMin: H(9), endMin: H(9, 30) }, cell, H(11, 30))).toEqual(cell);
  });

  it('anchors a continued pick on where the selection starts, so dragging back shrinks it', () => {
    const current = { startMin: H(11), endMin: H(11, 30) };
    const picked = pickSlot(busy, current, H(12, 30), 30, null);
    const anchor = picked && dragAnchor(current, picked, H(12, 30));

    expect(anchor).toEqual({ startMin: H(11), endMin: H(11) });
    expect(anchor && dragTo(busy, anchor, H(11, 30), 30)).toEqual({ startMin: H(11), endMin: H(12) });
    expect(anchor && dragTo(busy, anchor, H(11), 30)).toEqual({ startMin: H(11), endMin: H(11, 30) });
  });
});

describe('adjustRange', () => {
  const current = { startMin: H(11), endMin: H(12) };

  it('moves either end by ten minutes', () => {
    expect(adjustRange(busy, current, 10, 0)).toEqual({ startMin: H(11, 10), endMin: H(12) });
    expect(adjustRange(busy, current, 0, 10)).toEqual({ startMin: H(11), endMin: H(12, 10) });
  });

  it('refuses to overlap a meeting, leave the day, or collapse', () => {
    expect(adjustRange(busy, current, -10, 0)).toBeNull();
    expect(adjustRange([], { startMin: H(9), endMin: H(10) }, -10, 0)).toBeNull();
    expect(adjustRange([], { startMin: H(18), endMin: H(19) }, 0, 10)).toBeNull();
    expect(adjustRange([], { startMin: H(11), endMin: H(11, 10) }, 10, 0)).toBeNull();
    expect(adjustRange([], current, 0, -10, H(11, 50))).toBeNull();
    expect(adjustRange([], current, 0, -10, H(11, 40))).toEqual({ startMin: H(11), endMin: H(11, 50) });
  });
});

describe('drawing', () => {
  it('places a range in the visible window', () => {
    const wide = gridView(30, 0);

    expect(clipBox(wide, H(9), H(10))).toEqual({ top: 1, height: 40 });
    expect(clipBox(wide, H(8), H(9, 30))).toEqual({ top: 1, height: 19 });
  });

  it('hides what is outside the window and clips what crosses it', () => {
    const fine = gridView(10, 1);

    expect(clipBox(fine, H(9), H(10))).toBeNull();
    expect(clipBox(fine, H(11, 30), H(12, 30))).toEqual({ top: 1, height: 67 });
    expect(clipBox(fine, H(15), H(16))).toBeNull();
  });

  it('draws hour lines solid and the rest dotted', () => {
    expect(slotLine(H(9), 0)).toBe('none');
    expect(slotLine(H(10), 2)).toBe('hour');
    expect(slotLine(H(10, 30), 3)).toBe('minor');
  });
});

describe('timetable grid: past time', () => {
  const wide = gridView(30, 0);

  it('lowers the rows when notices crowd the panel, keeping the same slots', () => {
    expect(gridView(30, 0, true).rowPx).toBeLessThan(wide.rowPx);
    expect(gridView(30, 0, true).count).toBe(wide.count);
    expect(gridView(10, 1, true).rowPx).toBeLessThan(gridView(10, 1).rowPx);
  });

  it('marks only slots that are entirely over, and none on another day', () => {
    expect(isPastSlot(600, 30, 630)).toBe(true);
    expect(isPastSlot(600, 30, 629)).toBe(false);
    expect(isPastSlot(600, 30, null)).toBe(false);
  });

  it('places the now line inside the window only', () => {
    expect(linePx(wide, 600)).toBe(Math.round((60 / 30) * wide.rowPx));
    expect(linePx(wide, 540)).toBeNull();
    expect(linePx(wide, 1140)).toBeNull();
    expect(linePx(wide, null)).toBeNull();
    expect(linePx(gridView(10, 0), 800)).toBeNull();
  });
});

describe('checking a picked time again', () => {
  const booked = [
    { gid: 'a', roomGid: 'blue', startMin: H(13), endMin: H(15) },
    { gid: 'b', roomGid: 'navy', startMin: H(15), endMin: H(16) },
  ];

  it('finds a meeting that now overlaps the picked time in that room', () => {
    expect(isTaken(booked, { roomGid: 'blue', startMin: H(14, 30), endMin: H(16) }, null)).toBe(true);
  });

  it('leaves a time that only touches another meeting, or overlaps one in another room', () => {
    expect(isTaken(booked, { roomGid: 'blue', startMin: H(15), endMin: H(18) }, null)).toBe(false);
  });

  it('ignores the booking being moved', () => {
    expect(isTaken(booked, { roomGid: 'blue', startMin: H(14), endMin: H(16) }, 'a')).toBe(false);
  });
});
