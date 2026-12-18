import type { WelfareCollectStatusMemberDto } from '@deeri/shared';
import { useState, type CSSProperties } from 'react';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import {
  captureText,
  COLLECT_ACCOUNT_LABELS,
  COLLECT_STATUS_PAGE_SIZE,
  COLLECT_STATUS_REFRESH_MS,
  lastCollectedText,
  lastErrorText,
} from './collect-status';
import { kstDateTime } from './dates';
import { LoadGuard } from './parts';
import { useWelfareLoad } from './welfare-context';
// 닉네임 줄(.member-info 등)은 팀 관리의 팀원 줄과 같은 모양을 쓴다.
import '../team/team.css';

const SPRITE_SCALE = 2;
const FIRST_PAGE = 1;

interface StatusRowProps {
  member: WelfareCollectStatusMemberDto;
  captureMonth: string;
  /** 그 달의 취합을 요청했는지 */
  requested: boolean;
  now: Date;
}

function StatusRow({ member, captureMonth, requested, now }: StatusRowProps) {
  const unasked = requested ? 'others' : 'none';
  const error = lastErrorText(member.lastError);
  return (
    <li className="collect-member">
      <CharacterSprite character={member.character} scale={SPRITE_SCALE} blink={false} />
      <div className="member-info">
        <p className="member-name">
          <span className="member-nick" title={member.nickname}>
            {member.nickname}
          </span>
        </p>
        {/* 색이 아니라 무늬(꽉 참 / 빈 점선 / 느낌표)와 글자로 구분한다. */}
        <p className="member-meta">
          {member.accountStatus === 'blocked' ? (
            <AlertMark label="우리카드 재인증이 필요합니다" />
          ) : (
            <span className="state-mark" data-state={member.accountStatus} aria-hidden="true" />
          )}
          <span>{COLLECT_ACCOUNT_LABELS[member.accountStatus]}</span>
        </p>
      </div>
      <div className="collect-detail">
        <p title={lastCollectedText(member.lastCollectedAt, now)}>마지막 수집: {lastCollectedText(member.lastCollectedAt, now)}</p>
        {error && (
          <p className="collect-error" title={error}>
            오류: {error}
          </p>
        )}
        <p>{captureText(captureMonth, member.lastMonthCapture, member.signStatus === null ? unasked : 'target')}</p>
      </div>
    </li>
  );
}

/** 수집 상태: 팀원마다 자기 PC에서 수집이 잘 되고 있는지 (수집은 각자의 PC가 Deeri를 켜 둔 동안 한다) */
export function CollectStatusTab() {
  const [page, setPage] = useState(FIRST_PAGE);
  const { data, loading, error, reload } = useWelfareLoad(() => window.deeri.welfare.collectStatus());
  // 이 탭이 보이는 동안에만 돈다. 패널을 숨기면 멈춘다.
  useVisibleInterval(reload, COLLECT_STATUS_REFRESH_MS);
  const paged = paginate(data?.members ?? [], page, COLLECT_STATUS_PAGE_SIZE);
  // "3시간 전"은 서버가 확인한 시각을 기준으로 센다(이 PC의 시계가 틀려도 어긋나지 않는다).
  const now = data ? new Date(data.checkedAt) : new Date();

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <section className="welfare-list" aria-label="수집 상태">
          <ListHead title={`팀원 ${data.members.length}명`}>
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="팀원" />
          </ListHead>
          <ul
            className="collect-members"
            data-paged={paged.pageCount > 1 || undefined}
            style={{ '--page-rows': COLLECT_STATUS_PAGE_SIZE } as CSSProperties}
          >
            {paged.items.map((member) => (
              <StatusRow
                key={member.userId}
                member={member}
                captureMonth={data.captureMonth}
                requested={data.collection !== null}
                now={now}
              />
            ))}
          </ul>
          <p className="welfare-small">확인 {kstDateTime(data.checkedAt)} · 수집은 각자의 PC에서 Deeri가 켜져 있을 때 합니다.</p>
        </section>
      )}
    </LoadGuard>
  );
}
