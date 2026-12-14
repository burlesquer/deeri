import type { NoticeListDto } from '@deeri/shared';
import { useEffect, useRef, useState } from 'react';
import { FEEDBACK_DELETED_NOTICE, FEEDBACK_SENT_NOTICE } from '../../../../common/support';
import { useLoad } from '../../../shared/hooks/useLoad';
import { useRequest } from '../../../shared/hooks/useRequest';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { Pager } from '../../../shared/ui/Pager';
import { UpdateScreen } from '../update/UpdateScreen';
import { FeedbackForm } from './FeedbackForm';
import { FeedbackList } from './FeedbackList';
import { FeedbackThread } from './FeedbackThread';
import '../team/team.css';
import '../welfare/welfare.css';
import '../team-space/team-space.css';
import './support.css';

/** 게시 중인 공지를 하나씩 넘겨 본다. 없으면 그리지 않는다. */
function NoticeBox({ notices }: { notices: NoticeListDto }) {
  const [page, setPage] = useState(1);
  const count = notices.items.length;
  const notice = notices.items[Math.min(page, count) - 1];
  if (!notice) return null;
  return (
    <section className="notice-box" aria-label="공지">
      <p className="notice-box-head">
        <span>공지</span>
        {notice.unread && (
          <span className="tag" data-tone="accent">
            새 글
          </span>
        )}
        <Pager page={Math.min(page, count)} pageCount={count} onChange={setPage} label="공지" />
      </p>
      <p className="notice-box-body space-wrap">{notice.body}</p>
    </section>
  );
}

/**
 * 공지를 받아 보여 주고, 안 읽은 것이 있으면 봤다고 알린다.
 * 「새 글」 표시는 이번에 받은 그대로 남아 있다가 다음에 열 때 사라진다(팀 일정의 새 일정과 같은 방식).
 * 공지를 못 받아도 앱 정보는 그대로 보여 준다: 오류를 띄우지 않고 상자만 그리지 않는다.
 */
function Notices() {
  const request = useRequest();
  const { data } = useLoad(request, () => window.deeri.support.notices());
  const reported = useRef(false);
  const unread = data ? data.unreadCount : 0;
  useEffect(() => {
    if (unread === 0 || reported.current) return;
    reported.current = true;
    void window.deeri.support.markNoticesSeen().catch(() => null);
  }, [unread]);
  return data ? <NoticeBox notices={data} /> : null;
}

type View = { kind: 'info' } | { kind: 'list' } | { kind: 'form' } | { kind: 'thread'; id: string };

export interface AppInfoTabProps {
  /** 새 답글이 있다: 「의견」 버튼에 느낌표를 붙인다 */
  unreadReplies: boolean;
}

/**
 * 내 정보 › 앱 정보: 공지, 버전과 패치노트(UpdateScreen), 그리고 의견(목록 → 타래 → 보내기).
 * 의견 화면들은 이 탭 안에서 자리를 바꿔 가며 보여 준다. 위의 탭 줄은 그대로 남는다.
 */
export function AppInfoTab({ unreadReplies }: AppInfoTabProps) {
  const [view, setView] = useState<View>({ kind: 'info' });
  const [notice, setNotice] = useState<string | null>(null);
  const toList = (message: string | null = null): void => {
    setNotice(message);
    setView({ kind: 'list' });
  };

  if (view.kind === 'form') return <FeedbackForm onClose={() => toList()} onSent={() => toList(FEEDBACK_SENT_NOTICE)} />;
  if (view.kind === 'thread') {
    return <FeedbackThread id={view.id} onClose={() => toList()} onRemoved={() => toList(FEEDBACK_DELETED_NOTICE)} />;
  }
  if (view.kind === 'list') {
    return (
      <FeedbackList
        notice={notice}
        onClose={() => setView({ kind: 'info' })}
        onOpen={(id) => setView({ kind: 'thread', id })}
        onWrite={() => setView({ kind: 'form' })}
      />
    );
  }
  return (
    <div className="stack">
      <Notices />
      <UpdateScreen
        embedded
        extraActions={
          <Button onClick={() => toList()}>
            {unreadReplies && <AlertMark label="새 답글이 있습니다" />}
            의견
          </Button>
        }
      />
    </div>
  );
}
