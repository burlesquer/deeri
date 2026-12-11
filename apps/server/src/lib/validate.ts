import type { z } from 'zod';
import { AppError, ERROR_SPECS } from './errors.js';

const HANGUL = /[가-힣]/;

/**
 * 요청 본문·쿼리를 스키마로 검증한다. 실패하면 VALIDATION(400).
 * shared 스키마가 정해 둔 한국어 문구가 있으면 그것을, 없으면(zod 기본 영어 문구) 공통 문구를 쓴다.
 */
export function parseInput<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const first = result.error.issues[0]?.message;
  throw new AppError(
    'VALIDATION',
    first && HANGUL.test(first) ? first : ERROR_SPECS.VALIDATION.message,
  );
}
