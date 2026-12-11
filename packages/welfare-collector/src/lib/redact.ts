const MASK = '***';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 글 안에 섞여 들어간 비밀 값(아이디·비밀번호·카드 끝자리)을 가린다.
 * 실패 상세나 로그에 넣기 직전에 마지막으로 거치는 안전망이다.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret.length > 0)
    // 긴 값부터 가려야 짧은 값이 긴 값의 일부를 먼저 지워 나머지가 남는 일이 없다.
    .toSorted((a, b) => b.length - a.length)
    .reduce((acc, secret) => acc.replace(new RegExp(escapeRegExp(secret), 'gi'), MASK), text);
}
