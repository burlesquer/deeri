import type { CollectionDto } from '@deeri/shared';
import { useEffect, useRef, useState } from 'react';
import type { CollectionRefInput } from '../../../../common/collection-payloads';
import { yearsBetween } from '../../../../common/rest-days';
import type { Result } from '../../../../common/result';
import type { RequestState } from '../../../shared/hooks/useRequest';
import { useHolidays } from '../../../shared/hooks/useHolidays';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { recallNotes } from './collection-text';
import { weekDeadline } from './deadline';
import { requestedText, type RequestPerson } from './request-people';
import { RequestDialog } from './RequestDialog';

export type CollectionDialog = 'request' | 'recall';

/** 세 기능의 요청. View: 바꾼 뒤의 취합 화면 자료 */
export interface CollectionActions<View> {
  request: (input: { userIds: string[]; deadline: string; replaces: string | null; resign: string[] }) => Promise<Result<View>>;
  recall: (input: CollectionRefInput) => Promise<Result<View>>;
}

export interface CollectionDialogsProps<View> {
  open: CollectionDialog | null;
  onOpen: (dialog: CollectionDialog | null) => void;
  /** 가장 최근 취합. 창이 열려 있는 동안에도 최신 것을 따른다. */
  latest: CollectionDto | null;
  actions: CollectionActions<View>;
  /** 권한이 없으면 알맞은 화면으로 돌려보내는, 그 기능의 요청 */
  useFeatureRequest: () => RequestState;
  /** noCaptureNote: 캡처 없는 사람을 빼고 보낼 때의 안내(복후비) */
  request: { title: string; noCaptureNote?: string };
  /** 팀원. 지금 고를 수 없는 사람도 까닭과 함께 보인다. */
  people: readonly RequestPerson[];
  dates: readonly string[];
  /** 회수해도 남는 것 */
  keptNote: string;
  onDone: (view: View, notice: string) => void;
  /** 화면이 알던 취합이 서버와 달랐다: 새로 받는다. */
  onStale: () => void;
}

const STALE_CODES: readonly string[] = ['COLLECTION_ACTIVE', 'COLLECTION_NOT_FOUND', 'COLLECTION_CLOSED'];

/** 취합 요청 / 회수 창. 하나씩만 뜬다. */
export function CollectionDialogs<View>(props: CollectionDialogsProps<View>) {
  const { open, onOpen, latest, actions, useFeatureRequest, request, people, dates, keptNote, onDone, onStale } = props;
  const sending = useFeatureRequest();
  // 창을 열 때 이미 알고 있도록 미리 받아 둔다.
  const holidays = useHolidays(yearsBetween(dates[0] ?? '', dates.at(-1) ?? ''));
  const stale = sending.error !== null && STALE_CODES.includes(sending.error.code);
  const latestStale = useRef(onStale);
  latestStale.current = onStale;
  useEffect(() => {
    if (stale) latestStale.current();
  }, [stale]);

  // 회수는 되돌릴 수 없다: 창을 연 사이 다른 취합이 시작됐으면, 보지 못한 취합을 회수하지 않게 닫는다.
  const isRecall = open === 'recall';
  const [recall, setRecall] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  if (recall.open !== isRecall) setRecall({ open: isRecall, id: isRecall ? (latest?.id ?? null) : null });
  // 그 취합이 그사이 끝났거나 없어졌을 때도 닫는다: 닫아 두지 않으면 다음 취합이 생길 때 창이 저절로 뜬다.
  const orphaned = isRecall && recall.open && (latest?.id !== recall.id || latest?.state !== 'active');
  const latestOpen = useRef(onOpen);
  latestOpen.current = onOpen;
  useEffect(() => {
    if (orphaned) latestOpen.current(null);
  }, [orphaned]);

  const show = (dialog: CollectionDialog | null): void => {
    sending.clearError();
    onOpen(dialog);
  };
  const close = (): void => show(null);
  const send = async (call: () => Promise<Result<View>>, notice: string): Promise<void> => {
    const view = await sending.run(call);
    if (view === null) return;
    onDone(view, notice);
    onOpen(null);
  };
  const shared = { busy: sending.busy, error: sending.error?.message, onClose: close };

  if (open === 'request') {
    // 모두 서명했어도 기한 전이면 같은 취합이다.
    const ongoing = latest?.open ? latest : null;
    return (
      <RequestDialog
        // 그사이 새 취합이 시작됐거나 기한이 바뀌거나 지났으면 앞에서 고른 사람을 그대로 쓰지 않는다.
        key={`${latest?.id ?? 'none'}:${ongoing?.deadline ?? ''}`}
        {...shared}
        title={request.title}
        defaultDeadline={ongoing?.deadline ?? weekDeadline(Date.now(), holidays)}
        noCaptureNote={request.noCaptureNote}
        people={people}
        ongoing={ongoing !== null}
        dates={dates}
        onRequest={({ userIds, resign, deadline }) =>
          void send(
            () => actions.request({ userIds: [...userIds], deadline, replaces: ongoing?.id ?? null, resign: [...resign] }),
            requestedText(userIds.length),
          )
        }
      />
    );
  }
  if (latest === null || open === null || orphaned) return null;
  return (
    <ConfirmDialog
      open
      title="취합 회수"
      message="이 취합을 회수할까요?"
      confirmLabel="회수"
      busy={sending.busy}
      error={sending.error?.message}
      onConfirm={() => void send(() => actions.recall({ id: latest.id }), '취합을 회수했습니다.')}
      onCancel={close}
    >
      <div>
        {recallNotes(latest, keptNote).map((note) => (
          <p key={note} className="welfare-small">
            {note}
          </p>
        ))}
      </div>
    </ConfirmDialog>
  );
}
