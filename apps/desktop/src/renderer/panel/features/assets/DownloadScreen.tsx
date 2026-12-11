import type { AssetTeamMemberDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AssetLedgerSaveResult } from '../../../../common/assets-payloads';
import { memberLabel } from '../../../../common/team-info';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { LoadGuard } from '../welfare/parts';
import { DEADLINE_TICK_MS } from '../welfare/sign-deadline';
import { useNow } from '../welfare/useNow';
import { useAssetsLoad, useAssetsRequest } from './assets-context';
import { TEAM_MEMBER_ROWS } from './assets-layout';
import { MemberViewer } from './MemberViewer';
import type { SheetBylineInput } from './sheet';
import { deadlinePassedLocally } from './status-card';
import {
  ledgerResultText,
  memberMeta,
  SEND_CONFIRM_MESSAGE,
  SENT_NOTICE,
  TEAM_REFRESH_MS,
  teamCard,
} from './team-status';
import '../team/team.css';
import '../welfare/welfare.css';

const SPRITE_SCALE = 2;
const FIRST_PAGE = 1;

interface MemberRowProps {
  member: AssetTeamMemberDto;
  isMe: boolean;
  meta: readonly string[];
  onOpen: (member: AssetTeamMemberDto) => void;
}

/** 팀원 한 줄. 팀 관리의 팀원 줄처럼 줄 전체가 버튼이다: 누르면 그 사람의 자산과 서명을 본다. */
function MemberRow({ member, isMe, meta, onOpen }: MemberRowProps) {
  const label = memberLabel(member);
  return (
    <li className="member-item">
      <button type="button" className="member member-open" aria-haspopup="dialog" onClick={() => onOpen(member)}>
        <CharacterSprite character={member.character} scale={SPRITE_SCALE} blink={false} />
        <span className="member-info">
          <span className="member-name">
            <span className="member-nick" title={label}>
              {label}
            </span>
            {isMe && <span className="member-me">나</span>}
          </span>
          <span className="member-meta">
            {meta.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </span>
        </span>
        <span className="visually-hidden">자산 확인서 보기</span>
      </button>
    </li>
  );
}

/** 다운로드 (자산 관리자): 취합 상태, 취합 알림 보내기와 엑셀 다운로드, 팀원별 건수와 서명 여부. 줄을 누르면 그 사람의 자산 확인서를 본다. */
export interface DownloadScreenProps {
  userId: string;
  /** 내 팀: 팀원의 자산 확인서에 적는다. */
  team: SheetBylineInput['team'];
}

export function DownloadScreen({ userId, team }: DownloadScreenProps) {
  const { data, loading, error, reload, setData } = useAssetsLoad(() => window.deeri.assets.team());
  const [page, setPage] = useState(FIRST_PAGE);
  const [viewing, setViewing] = useState<AssetTeamMemberDto | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const sending = useAssetsRequest();
  const downloading = useAssetsRequest();
  const closeViewer = useCallback(() => setViewing(null), []);

  const collection = data?.collection ?? null;
  const waiting = collection?.active === true;
  // 취합이 진행 중인 동안에만 다시 묻는다: 모두 서명하면 버튼이 저절로 열린다. 패널을 숨기면 멈춘다.
  useVisibleInterval(reload, TEAM_REFRESH_MS, waiting);
  const now = useNow(DEADLINE_TICK_MS, waiting);

  // 화면이 서버보다 먼저 기한을 넘겼거나, 그사이 누가 다시 서명 전이 됐다(ASSET_LEDGER_NOT_READY): 상태를 새로 받는다.
  const stale = deadlinePassedLocally(collection, now) || downloading.error?.code === 'ASSET_LEDGER_NOT_READY';
  const latestReload = useRef(reload);
  latestReload.current = reload;
  useEffect(() => {
    if (stale) latestReload.current();
  }, [stale]);

  const send = async (): Promise<void> => {
    // 메인 프로세스가 펫 메뉴의 느낌표도 새로 맞춘다(자산 관리자 자신도 서명해야 한다).
    const started = await sending.run(() => window.deeri.assets.sendCollection());
    if (!started) return;
    setConfirming(false);
    setData(started);
    setDone(SENT_NOTICE);
  };

  const closeConfirm = (): void => {
    // 그사이 다른 취합이 시작됐으면(ASSET_COLLECTION_ACTIVE) 최신 상태를 보여 준다.
    if (sending.error) reload();
    sending.clearError();
    setConfirming(false);
  };

  const download = async (): Promise<void> => {
    setDone(null);
    const saved: AssetLedgerSaveResult | null = await downloading.run(() => window.deeri.assets.downloadLedger());
    if (saved) setDone(ledgerResultText(saved));
  };

  const card = data ? teamCard(data, now) : null;
  const paged = paginate(data?.members ?? [], page, TEAM_MEMBER_ROWS);

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && card && (
        <>
          <section className="welfare-card" aria-label="취합">
            <p className="capture-state" role="status">
              {card.active && <AlertMark label="취합 중" />}
              {card.lead}
            </p>
            <p className="welfare-small">{card.note}</p>
            <ErrorNotice error={downloading.error} />
            {done && <Notice>{done}</Notice>}
            <div className="row row-end">
              <Button
                disabled={!data.canSend || downloading.busy}
                onClick={() => {
                  setDone(null);
                  setConfirming(true);
                }}
              >
                취합 알림 보내기
              </Button>
              <Button
                variant="primary"
                disabled={!data.ledgerReady}
                busy={downloading.busy}
                busyLabel="받는 중"
                onClick={() => void download()}
              >
                엑셀 다운로드
              </Button>
            </div>
          </section>
          <section className="team-list" aria-label="팀원">
            <ListHead title={`자산 ${data.counts.assets}건`}>
              <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="팀원" />
            </ListHead>
            <ul
              className="member-list"
              data-paged={paged.pageCount > 1 || undefined}
              style={{ '--page-rows': TEAM_MEMBER_ROWS } as CSSProperties}
            >
              {paged.items.map((member) => (
                <MemberRow
                  key={member.userId}
                  member={member}
                  isMe={member.userId === userId}
                  meta={memberMeta(member)}
                  onOpen={setViewing}
                />
              ))}
            </ul>
          </section>
        </>
      )}
      {viewing && <MemberViewer member={viewing} team={team} collection={collection} onClose={closeViewer} />}
      <ConfirmDialog
        open={confirming}
        title="취합 알림 보내기"
        message={SEND_CONFIRM_MESSAGE}
        confirmLabel="보내기"
        busy={sending.busy}
        error={sending.error?.message}
        onConfirm={() => void send()}
        onCancel={closeConfirm}
      />
    </LoadGuard>
  );
}
