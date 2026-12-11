/** 메인 프로세스 오류 로그. 토큰이나 요청 본문은 절대 넘기지 않는다. */
export function logError(scope: string, error: unknown): void {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  process.stderr.write(`[deeri:${scope}] ${detail}\n`);
}
