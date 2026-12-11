import type { JoinRequestDto, TeamDto } from '@deeri/shared';
import { useState, type CSSProperties } from 'react';
import { useRequest } from '../../../shared/hooks/useRequest';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { formatJoinedDate } from './format';

const REQUEST_SPRITE_SCALE = 2;
const FIRST_PAGE = 1;

interface JoinRequestsProps {
  /** 오래된 순. 비어 있으면 아무것도 그리지 않는다. */
  requests: readonly JoinRequestDto[];
  /** 한 쪽에 보여 줄 요청 수 */
  pageSize: number;
  /** 승인·반려 뒤 서버가 돌려준 팀으로 화면을 바꾼다. */
  onTeam: (team: TeamDto) => void;
  /** 요청이 이미 없어졌을 때(취소 등) 팀을 다시 불러온다. */
  onStale: () => void;
}

/** 관리자에게만 보이는 가입 요청 목록 */
export function JoinRequests({ requests, pageSize, onTeam, onStale }: JoinRequestsProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const deciding = useRequest();
  /** 반려해도 되는지 묻고 있는 요청 */
  const [rejecting, setRejecting] = useState<JoinRequestDto | null>(null);

  if (requests.length === 0) return null;
  // 처리해서 보던 쪽이 없어지면 마지막 쪽으로 맞춰진다.
  const paged = paginate(requests, page, pageSize);

  const decide = async (request: JoinRequestDto, approve: boolean): Promise<void> => {
    setDecidingId(request.userId);
    const input = { userId: request.userId };
    const updated = await deciding.run(() =>
      approve ? window.deeri.team.approveRequest(input) : window.deeri.team.rejectRequest(input),
    );
    setDecidingId(null);
    setRejecting(null);
    if (updated) onTeam(updated);
    else onStale();
  };

  return (
    <section className="team-list" aria-label="가입 요청">
      <ListHead title={`가입 요청 ${requests.length}건`}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="가입 요청" />
      </ListHead>
      {/* 여러 쪽이면 마지막 쪽에 요청이 적어도 목록 높이를 한 쪽 분량으로 유지한다. */}
      <ul
        className="member-list"
        data-paged={paged.pageCount > 1 || undefined}
        style={{ '--page-rows': pageSize } as CSSProperties}
      >
        {paged.items.map((request) => (
          <li className="member" key={request.userId}>
            <CharacterSprite character={request.character} scale={REQUEST_SPRITE_SCALE} blink={false} />
            <div className="member-info">
              <p className="member-name">
                <span>{request.nickname}</span>
              </p>
              <p className="member-meta">
                <span>{request.slackId}</span>
                <span>요청 {formatJoinedDate(request.requestedAt)}</span>
              </p>
            </div>
            {/* 다른 승인 화면(주차)과 같은 순서: 왼쪽에 반려, 오른쪽에 승인 */}
            <Button
              size="small"
              disabled={deciding.busy}
              aria-label={`${request.nickname} 반려`}
              onClick={() => setRejecting(request)}
            >
              반려
            </Button>
            <Button
              size="small"
              variant="primary"
              disabled={deciding.busy}
              aria-label={`${request.nickname} 승인`}
              onClick={() => void decide(request, true)}
            >
              {decidingId === request.userId && !rejecting ? '처리 중' : '승인'}
            </Button>
          </li>
        ))}
      </ul>
      <ErrorNotice error={deciding.error} />
      <ConfirmDialog
        open={rejecting !== null}
        title="가입 요청 반려"
        message={rejecting ? `${rejecting.nickname} 님의 가입 요청을 반려할까요?` : undefined}
        confirmLabel="반려"
        busy={deciding.busy && rejecting !== null}
        onConfirm={() => rejecting && void decide(rejecting, false)}
        onCancel={() => setRejecting(null)}
      />
    </section>
  );
}
