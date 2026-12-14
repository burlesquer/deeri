export interface PageWindow {
  page: number;
  pageSize: number;
  pageCount: number;
  limit: number;
  offset: number;
}

/** 쪽 번호를 범위 안으로 맞춘다: 범위를 벗어난 쪽은 마지막 쪽이 된다. 항목이 없어도 1쪽이다. */
export function pageWindow(total: number, requestedPage: number, pageSize: number): PageWindow {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  return { page, pageSize, pageCount, limit: pageSize, offset: (page - 1) * pageSize };
}
