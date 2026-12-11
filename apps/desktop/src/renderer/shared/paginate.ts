export interface Page<T> {
  /** 이 쪽에 보여 줄 항목 */
  items: readonly T[];
  /** 실제로 보여 주는 쪽 번호(1부터). 범위를 벗어난 요청은 가장 가까운 쪽으로 맞춘다. */
  page: number;
  /** 전체 쪽 수. 항목이 없어도 1이다. */
  pageCount: number;
}

/** 목록을 size개씩 나눠 page번째 쪽을 돌려준다. 원본 순서는 바꾸지 않는다. */
export function paginate<T>(items: readonly T[], page: number, size: number): Page<T> {
  const pageSize = Math.max(1, Math.floor(size));
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const requested = Number.isFinite(page) ? Math.floor(page) : 1;
  const current = Math.min(Math.max(requested, 1), pageCount);
  const start = (current - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page: current, pageCount };
}
