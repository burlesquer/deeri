import { describe, expect, it } from 'vitest';
import { parseTimeText, timeCells } from './time-pick';

describe('timeCells', () => {
  it('has both half days, twelve hours and every fifth minute', () => {
    const { halves, hours, minutes } = timeCells('17:30', '09:00');

    expect(halves.map((cell) => cell.label)).toEqual(['오전', '오후']);
    expect(hours.map((cell) => cell.label)).toEqual(['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
    expect(minutes.map((cell) => cell.label)).toEqual(['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55']);
  });

  it('keeps the rest of the time when one part changes', () => {
    const { halves, hours, minutes } = timeCells('17:33', '09:00');

    expect(halves.map((cell) => cell.value)).toEqual(['05:33', '17:33']);
    expect(hours[0]?.value).toBe('12:33');
    expect(hours[11]?.value).toBe('23:33');
    expect(minutes[1]?.value).toBe('17:05');
  });

  it('marks the chosen parts, and no minute when it is not a multiple of five', () => {
    const chosen = (value: string) => {
      const { halves, hours, minutes } = timeCells(value, '14:00');
      return [halves, hours, minutes].map((cells) => cells.filter((cell) => cell.selected).map((cell) => cell.label));
    };

    expect(chosen('00:30')).toEqual([['오전'], ['12'], ['30']]);
    expect(chosen('17:33')).toEqual([['오후'], ['5'], []]);
    expect(chosen('')).toEqual([[], [], []]);
  });

  it('builds on the fallback while the time is empty', () => {
    const { hours, minutes } = timeCells('', '14:00');

    expect(hours[3]?.value).toBe('15:00');
    expect(minutes[6]?.value).toBe('14:30');
  });
});

describe('parseTimeText', () => {
  it.each([
    ['17:30', '17:30'],
    ['1730', '17:30'],
    ['930', '09:30'],
    ['9:5', '09:05'],
    ['17', '17:00'],
    ['9', '09:00'],
    ['오후 5:30', '17:30'],
    ['오전 12시', '00:00'],
    ['오후 12시 10분', '12:10'],
  ])('reads %s', (text, expected) => {
    expect(parseTimeText(text)).toBe(expected);
  });

  it.each(['', '25:00', '1060', '아침', '12345'])('refuses %s', (text) => {
    expect(parseTimeText(text)).toBeNull();
  });
});
