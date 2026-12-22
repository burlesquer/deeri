import type { NoticeDto, NoticeListDto } from '@deeri/shared';
import { useState, type CSSProperties } from 'react';
import { useLoad } from '../../../shared/hooks/useLoad';
import { useRequest } from '../../../shared/hooks/useRequest';
import { BackButton } from '../../../shared/ui/BackButton';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { postDateTime } from '../team-space/board-format';
import { LoadGuard } from '../welfare/parts';
import { NOTICE_BODY_MAX_HEIGHT } from './notice-layout';
import { NOTICE_LIST_PAGE_SIZE, shortDate } from './support-format';

/** 공지를 쓴 사람은 언제나 운영자다(이름은 내려오지 않는다). */
const NOTICE_AUTHOR = '운영자';

/** 읽은 공지 하나를 목록에 반영한다. */
const withRead = (list: NoticeListDto, id: string): NoticeListDto => {
  const items = list.items.map((item) => (item.id === id ? { ...item, unread: false } : item));
  return { items, unreadCount: items.filter((item) => item.unread).length };
};

const listTitle = (list: NoticeListDto): string =>
  [`공지 ${list.items.length}개`, list.unreadCount > 0 ? `새 공지 ${list.unreadCount}개` : null].filter(Boolean).join(' · ');

export interface NoticeListProps {
  /** 앱 정보로 돌아간다. */
  onClose: () => void;
}

/**
 * 앱 정보 › 공지: 게시 중인 공지를 제목만 한 줄씩(게시판 목록과 같은 모양), 한 쪽에 NOTICE_LIST_PAGE_SIZE개.
 * 줄을 누르면 그 공지의 제목과 내용이 열리고, 그때 그 공지만 읽은 것이 된다(메뉴의 느낌표도 줄어든다).
 */
export function NoticeList({ onClose }: NoticeListProps) {
  const { data, loading, error, reload, setData } = useLoad(useRequest(), () => window.deeri.support.notices());
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  const open = (notice: NoticeDto): void => {
    setOpenId(notice.id);
    if (!notice.unread || !data) return;
    // 읽음을 알리지 못했으면 「새」 표시를 그대로 둔다: 다음에 다시 누르면 된다.
    void window.deeri.support
      .markNoticeSeen({ id: notice.id })
      .then((result) => {
        if (result.ok) setData(withRead(data, notice.id));
      })
      .catch(() => null);
  };

  const opened = data?.items.find((item) => item.id === openId);
  if (opened) {
    // 팀 게시판의 글 보기와 같은 모양: 「◀ 목록」과 제목, 쓴 사람과 시각, 내용. 댓글은 없다.
    return (
      <div className="team-screen">
        <section className="team-head" aria-labelledby="notice-view-title">
          <div className="space-title-row">
            <BackButton onClick={() => setOpenId(null)} />
            <h2 className="space-post-title" id="notice-view-title">
              <span className="space-wrap">{opened.title}</span>
            </h2>
          </div>
          <p className="member-meta">
            <span>{NOTICE_AUTHOR}</span>
            <span>{postDateTime(opened.publishedAt)}</span>
          </p>
        </section>
        <div className="space-post-body space-wrap notice-body" style={{ maxHeight: NOTICE_BODY_MAX_HEIGHT }} tabIndex={0}>
          {opened.body}
        </div>
      </div>
    );
  }

  const count = data?.items.length ?? 0;
  const pageCount = Math.max(1, Math.ceil(count / NOTICE_LIST_PAGE_SIZE));
  const shown = Math.min(page, pageCount);
  const rows = data?.items.slice((shown - 1) * NOTICE_LIST_PAGE_SIZE, shown * NOTICE_LIST_PAGE_SIZE) ?? [];
  return (
    <div className="stack stack-tight">
      <FormTitle title="공지" level={2} onBack={onClose} backLabel="앱 정보" />
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <section className="welfare-list" aria-label="공지">
            <ListHead title={listTitle(data)} live />
            {count === 0 ? (
              <Notice>공지가 없습니다.</Notice>
            ) : (
              <ul className="tx-list" data-paged={pageCount > 1 || undefined} style={{ '--page-rows': NOTICE_LIST_PAGE_SIZE } as CSSProperties}>
                {rows.map((notice) => (
                  <li className="space-post-item" key={notice.id}>
                    <button type="button" className="tx space-post-open" title={notice.title} onClick={() => open(notice)}>
                      {notice.unread && (
                        <span className="tag" data-tone="accent">
                          새
                        </span>
                      )}
                      <span className="tx-merchant">{notice.title}</span>
                      <span className="support-row-meta">{shortDate(notice.publishedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="space-pager-row">
              <Pager page={shown} pageCount={pageCount} onChange={setPage} label="공지" />
            </div>
          </section>
        )}
      </LoadGuard>
    </div>
  );
}
