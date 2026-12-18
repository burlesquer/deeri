import { z } from 'zod';

/** 말풍선 한 줄의 최대 글자 수와 최대 줄 수. 창의 말풍선 자리(PET_BUBBLE_ROOM)가 이 길이에 맞춰져 있다. */
export const BUBBLE_LINE_MAX = 12;
export const BUBBLE_MAX_LINES = 3;

/** 말풍선에 들어갈 수 있는 글인지: 줄바꿈(\n)으로 나눈 줄마다 글자 수가 맞고, 빈 줄이 없다. */
export const fitsBubble = (text: string): boolean => {
  const lines = text.split('\n');
  return lines.length <= BUBBLE_MAX_LINES && lines.every((line) => line !== '' && [...line].length <= BUBBLE_LINE_MAX);
};

/** 패널 창 → 메인: 캐릭터가 할 말. 말풍선에 들어가지 않는 글은 받지 않는다. */
export const petTellSchema = z.string().refine(fitsBubble);
