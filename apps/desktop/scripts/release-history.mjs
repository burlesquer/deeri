// 릴리스 이력(release-history.json)을 다루는 순수 계산. record-release.mjs와 release.mjs가 함께 쓴다.

/** 서울 날짜(YYYY-MM-DD) */
export function todayInSeoul(now) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(now);
}

/**
 * 이력 맨 위에 이번 버전을 적은 새 목록을 돌려준다(원래 목록은 바꾸지 않는다).
 * 같은 버전이 이미 있으면 그 항목을 지우고 맨 위에 새로 적되, 날짜는 처음 적은 것을 지킨다.
 */
export function recordRelease(history, entry) {
  const list = Array.isArray(history) ? history : [];
  const previous = list.find((item) => item?.version === entry.version);
  const rest = list.filter((item) => item?.version !== entry.version);
  return [{ version: entry.version, date: previous?.date ?? entry.date, notes: entry.notes }, ...rest];
}

const plainLines = (text) => String(text).replace(/\r\n?/g, '\n').trim();

/** 이력 맨 위가 이번 버전과 그 패치노트인지. 아니면 무엇이 다른지 알려 주는 글 */
export function historyProblem(history, version, notes) {
  const top = Array.isArray(history) ? history[0] : undefined;
  if (!top || top.version !== version) return `release-history.json 맨 위가 ${version}이 아닙니다.`;
  // 윈도우에서 받은 작업 폴더는 줄 끝이 \r\n일 수 있다: 줄 끝은 맞춰 놓고 견준다.
  if (plainLines(top.notes ?? '') !== plainLines(notes)) return 'release-history.json의 내용이 release-notes.md와 다릅니다.';
  return null;
}
