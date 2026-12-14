import { useState } from 'react';
import { FEEDBACK_DELETED_NOTICE, FEEDBACK_SENT_NOTICE } from '../../../../common/support';
import { useLoad } from '../../../shared/hooks/useLoad';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ReleaseHistory } from '../update/ReleaseHistory';
import { UpdateScreen } from '../update/UpdateScreen';
import { useAppUpdate } from '../update/useAppUpdate';
import { FeedbackForm } from './FeedbackForm';
import { FeedbackList } from './FeedbackList';
import { FeedbackThread } from './FeedbackThread';
import { NoticeList } from './NoticeList';
import { feedbackEntryMeta, noticeEntryMeta, type EntryMeta } from './support-format';
import '../team/team.css';
import '../welfare/welfare.css';
import '../team-space/team-space.css';
import './support.css';

type View =
  | { kind: 'info' }
  | { kind: 'notices' }
  | { kind: 'history' }
  | { kind: 'list' }
  | { kind: 'form' }
  | { kind: 'thread'; id: string };

export interface AppInfoTabProps {
  /** 새 답글이 달린 내 의견 수: 「의견」 버튼에 알린다 */
  unreadReplies: number;
}

interface EntryProps {
  label: string;
  meta: EntryMeta | null;
  onOpen: () => void;
}

/** 다른 화면으로 들어가는 한 줄: 왼쪽에 이름, 오른쪽에 개수나 새 소식 */
function Entry({ label, meta, onOpen }: EntryProps) {
  return (
    <li className="space-post-item">
      <button type="button" className="tx space-post-open" onClick={onOpen}>
        <span className="tx-merchant">{label}</span>
        {meta && (
          <span className="support-row-meta">
            {meta.fresh ? (
              <span className="tag" data-tone="accent">
                {meta.text}
              </span>
            ) : (
              meta.text
            )}
          </span>
        )}
      </button>
    </li>
  );
}

interface EntriesProps {
  onOpen: (view: View) => void;
}

/** 앱 정보의 들어가는 줄들. 공지 수를 못 받았으면 그 줄의 오른쪽만 비운다: 들어가면 거기서 오류를 보여 준다. */
function Entries({ onOpen }: EntriesProps) {
  const { data: notices } = useLoad(useRequest(), () => window.deeri.support.notices());
  const update = useAppUpdate();
  const releases = update?.history.length ?? 0;
  return (
    <ul className="tx-list" aria-label="더 보기">
      <Entry
        label="공지"
        meta={notices ? noticeEntryMeta(notices.items.length, notices.unreadCount) : null}
        onOpen={() => onOpen({ kind: 'notices' })}
      />
      {releases > 0 && (
        <Entry label="지난 업데이트" meta={{ text: `${releases}개 버전`, fresh: false }} onOpen={() => onOpen({ kind: 'history' })} />
      )}
    </ul>
  );
}

/** 지난 업데이트 화면. 지난 버전들은 업데이트 상태에 들어 있다. */
function History({ onClose }: { onClose: () => void }) {
  const update = useAppUpdate();
  return update ? <ReleaseHistory releases={update.history} onClose={onClose} /> : null;
}

/**
 * 내 정보 › 앱 정보: 버전과 이번 패치노트(UpdateScreen), 공지 · 지난 업데이트로 들어가는 줄, 맨 아래에 「다시 확인」과 「의견」 버튼.
 * 들어간 화면들은 이 탭 안에서 자리를 바꿔 가며 보여 준다. 위의 탭 줄은 그대로 남는다.
 */
export function AppInfoTab({ unreadReplies }: AppInfoTabProps) {
  const [view, setView] = useState<View>({ kind: 'info' });
  const [notice, setNotice] = useState<string | null>(null);
  const toInfo = (): void => setView({ kind: 'info' });
  const toList = (message: string | null = null): void => {
    setNotice(message);
    setView({ kind: 'list' });
  };

  if (view.kind === 'notices') return <NoticeList onClose={toInfo} />;
  if (view.kind === 'history') return <History onClose={toInfo} />;
  if (view.kind === 'form') return <FeedbackForm onClose={() => toList()} onSent={() => toList(FEEDBACK_SENT_NOTICE)} />;
  if (view.kind === 'thread') {
    return <FeedbackThread id={view.id} onClose={() => toList()} onRemoved={() => toList(FEEDBACK_DELETED_NOTICE)} />;
  }
  if (view.kind === 'list') {
    return (
      <FeedbackList
        notice={notice}
        onClose={toInfo}
        onOpen={(id) => setView({ kind: 'thread', id })}
        onWrite={() => setView({ kind: 'form' })}
      />
    );
  }
  // 공지와 지난 업데이트는 읽을거리라 줄로, 의견은 하는 일이라 「다시 확인」 옆의 버튼으로 둔다.
  const replies = feedbackEntryMeta(unreadReplies);
  return (
    <UpdateScreen
      embedded
      middle={<Entries onOpen={setView} />}
      extraActions={
        <Button onClick={() => toList()}>
          의견
          {replies && (
            <span className="tag" data-tone="accent">
              {replies.text}
            </span>
          )}
        </Button>
      }
    />
  );
}
