import { useState } from 'react';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { checkDeadline, initialPick } from './deadline';
import { DeadlineFields } from './DeadlineFields';
import { PeoplePicker } from './PeoplePicker';
import {
  blockedFirst,
  requestLabel,
  requestNotes,
  requestTargets,
  skipNotice,
  withPick,
  type Picks,
  type RequestPerson,
} from './request-people';
import './collections.css';

const NO_PICKS: Picks = new Map();

export interface RequestInput {
  userIds: readonly string[];
  /** 그 가운데 앞 서명을 지우고 다시 받을 사람 */
  resign: readonly string[];
  deadline: string;
}

export interface RequestDialogProps {
  title: string;
  /** 팀원. 요청할 수 없는 사람(복후비: 캡처 없음)도 함께 보인다. */
  people: readonly RequestPerson[];
  /** 캡처 없는 사람을 빼고 보낼 때의 안내 (복후비) */
  noCaptureNote?: string | undefined;
  /** 열려 있는 취합이 있다: 요청이 그 취합에 더해진다. */
  ongoing: boolean;
  /** 처음에 채워 두는 기한. 열려 있는 취합이 있으면 그 기한 */
  defaultDeadline: string;
  dates: readonly string[];
  busy: boolean;
  error: string | undefined;
  onRequest: (input: RequestInput) => void;
  onClose: () => void;
}

/** 취합 요청: 사람을 고르고 기한을 정한다. 기한 전에는 같은 취합에 더해지고, 기한이 지났으면 새 취합이 된다. */
export function RequestDialog(props: RequestDialogProps) {
  const { title, people, noCaptureNote, ongoing, defaultDeadline, dates, busy, error, onRequest, onClose } = props;
  const [picks, setPicks] = useState(NO_PICKS);
  const [initial] = useState(() => initialPick(defaultDeadline, dates, Date.now()));
  const [pick, setPick] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [isAsking, setAsking] = useState(false);
  const targets = requestTargets(people, picks, ongoing);
  const skipped = skipNotice(people, picks, ongoing);
  const shared = { open: true, title, busy, error: message ?? error, confirmLabel: requestLabel(targets.userIds.length) };

  const submit = (): void => {
    const checked = checkDeadline(pick, Date.now());
    if (!checked.ok) return setMessage(checked.message);
    if (skipped && !isAsking) return setAsking(true);
    // 기한을 건드리지 않았으면 그대로 보낸다: 입력칸은 초를 버려서, 기한이 바뀐 것으로 알림이 갈 수 있다.
    const isKept = ongoing && pick.date === initial.date && pick.time === initial.time;
    onRequest({ ...targets, deadline: isKept ? defaultDeadline : checked.deadline });
  };

  if (isAsking && skipped) {
    return (
      <ConfirmDialog key="skip" {...shared} cancelLabel="돌아가기" onConfirm={submit} onCancel={() => setAsking(false)}>
        <div className="collect-notice">
          <AlertMark label="확인해 주세요" />
          <div className="collect-notes">
            <p>{skipped.lead}</p>
            <p className="welfare-small">{skipped.names}</p>
          </div>
        </div>
        <div className="collect-notes">
          {[noCaptureNote, skipped.eraseNote].filter((note) => note != null).map((note) => (
            <p key={note} className="welfare-small">
              {note}
            </p>
          ))}
        </div>
        <p>{skipped.question}</p>
      </ConfirmDialog>
    );
  }
  return (
    <ConfirmDialog key="pick" {...shared} confirmDisabled={targets.userIds.length === 0} onConfirm={submit} onCancel={onClose}>
      {ongoing && (
        <div className="collect-notice">
          <AlertMark label="확인해 주세요" />
          <p className="welfare-small collect-notes">진행 중인 취합에 더해집니다. 서명 기한은 이 취합의 모두에게 같습니다.</p>
        </div>
      )}
      <PeoplePicker
        people={blockedFirst(people)}
        picks={picks}
        ongoing={ongoing}
        disabled={busy}
        onPick={(userIds, isOn) => {
          // 고른 것을 바꾸면 확인도 처음부터 다시 받는다.
          setAsking(false);
          setPicks((current) => withPick(current, userIds, isOn));
        }}
      />
      <DeadlineFields
        pick={pick}
        dates={dates}
        disabled={busy}
        onChange={(next) => {
          setMessage(null);
          setPick(next);
        }}
      >
        <div className="collect-notes">
          {requestNotes(people, picks, ongoing).map((note) => (
            <p key={note} className="welfare-small">
              {note}
            </p>
          ))}
        </div>
      </DeadlineFields>
    </ConfirmDialog>
  );
}
