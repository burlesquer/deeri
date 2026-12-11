import type { ZodIssue, ZodTypeAny } from 'zod';
import { VALIDATION_FALLBACK_MESSAGE } from './result';

const HANGUL = /[가-힣]/;

/** 스키마에 한국어 메시지가 없는 검사(zod 기본 영문 메시지)는 일반 안내 문구로 바꾼다. */
export function issueMessage(issue: ZodIssue | undefined, fallback = VALIDATION_FALLBACK_MESSAGE): string {
  if (issue && HANGUL.test(issue.message)) return issue.message;
  return fallback;
}

/** 단일 값 검증: 통과하면 null, 아니면 화면에 보여 줄 메시지 */
export function firstError(schema: ZodTypeAny, value: unknown, fallback?: string): string | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? null : issueMessage(parsed.error.issues[0], fallback);
}

/** 객체 검증: 필드 이름(경로의 첫 조각)별 첫 번째 메시지 */
export function fieldErrors(
  schema: ZodTypeAny,
  value: unknown,
  fallbacks: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return {};
  return parsed.error.issues.reduce<Record<string, string>>((acc, issue) => {
    const key = String(issue.path[0] ?? '_');
    return key in acc ? acc : { ...acc, [key]: issueMessage(issue, fallbacks[key]) };
  }, {});
}
