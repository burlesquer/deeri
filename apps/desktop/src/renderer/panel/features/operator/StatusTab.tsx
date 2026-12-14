import type { OperatorTeamDto, OperatorTeamMemberDto } from '@deeri/shared';
import { useEffect, useState, type CSSProperties } from 'react';
import { memberLabel, teamLabel } from '../../../../common/team-info';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { clientsText, OS_LABELS, UNKNOWN_CLIENT } from '../support/support-format';
import { MemberProfileDialog } from '../team/MemberProfileDialog';
import { MemberRoleLine, MemberSprite } from '../team/MemberRow';
import { LoadGuard, type InfoRow } from '../welfare/parts';
import { useOperatorLoad } from './OperatorScreen';

const OUTDATED_TAG = (
  <span className="tag" data-tone="line">
    옛 버전
  </span>
);

/** 팀원 정보 창의 앱 버전 줄: 기기마다 한 줄(운영체제 – 버전). 값은 다른 줄처럼 글 그대로 두어 오른쪽에 맞는다. */
function clientRows(member: OperatorTeamMemberDto): InfoRow[] {
  if (member.clients.length === 0) return [{ label: '앱 버전', value: UNKNOWN_CLIENT }];
  return member.clients.map((client) => ({
    label: OS_LABELS[client.os],
    value: client.outdated ? (
      <>
        {client.version} {OUTDATED_TAG}
      </>
    ) : (
      client.version
    ),
  }));
}

/** 팀원 한 줄: 팀 화면의 팀원 줄과 같은 모양에, 가입 날짜 자리에 기기마다의 앱 버전을 둔다. 누르면 팀원 정보가 열린다. */
function MemberVersionRow({ member, onOpen }: { member: OperatorTeamMemberDto; onOpen: () => void }) {
  const label = memberLabel(member);
  return (
    <li className="member-item">
      <button type="button" className="member member-open" aria-haspopup="dialog" onClick={onOpen}>
        <MemberSprite member={member} />
        <span className="member-info">
          <span className="member-name">
            <span className="member-nick" title={label}>
              {label}
            </span>
            {member.outdated && OUTDATED_TAG}
            <span className="member-side">{clientsText(member.clients)}</span>
          </span>
          <MemberRoleLine member={member} />
        </span>
        <span className="visually-hidden">팀원 정보 보기</span>
      </button>
    </li>
  );
}

/** 팀원 목록(읽기 전용). 줄을 누르면 팀원 정보 창이 열린다: 팀 화면의 것에 기기마다의 앱 버전이 더 있고, 관리자 지정은 없다. */
function TeamMembers({ team, onClose }: { team: OperatorTeamDto; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useOperatorLoad(
    () => window.deeri.operator.teamMembers({ id: team.id, page }),
    `${team.id}:${page}`,
  );
  /** 정보 창에 띄운 팀원. 목록을 다시 받아도 열 때의 값을 그대로 보여 준다 */
  const [opened, setOpened] = useState<OperatorTeamMemberDto | null>(null);
  const served = data?.page;
  useEffect(() => {
    if (served !== undefined && served !== page) setPage(served);
  }, [served, page]);

  return (
    <div className="stack stack-tight">
      <FormTitle title={teamLabel(team)} level={2} onBack={onClose} />
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <section className="team-list" aria-label="팀원">
            <ListHead title={`팀원 ${data.total}명`}>
              <Pager page={data.page} pageCount={data.pageCount} onChange={setPage} label="팀원" disabled={loading} />
            </ListHead>
            <ul className="member-list" data-paged={data.pageCount > 1 || undefined} style={{ '--page-rows': data.pageSize } as CSSProperties}>
              {data.items.map((member, index) => (
                // 이 목록에는 사람을 가리키는 id가 내려오지 않는다: 자리로 구분한다.
                <MemberVersionRow key={`${data.page}:${index}`} member={member} onOpen={() => setOpened(member)} />
              ))}
            </ul>
          </section>
        )}
      </LoadGuard>
      <MemberProfileDialog
        member={opened}
        onClose={() => setOpened(null)}
        extraRows={opened ? clientRows(opened) : []}
      />
    </div>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat-tile">
      <span className="stat-tile-label">{label}</span>
      <span className="stat-tile-value">{value}</span>
    </div>
  );
}

function Overview({ onOpen }: { onOpen: (team: OperatorTeamDto) => void }) {
  const [page, setPage] = useState(1);
  const status = useOperatorLoad(() => window.deeri.operator.status());
  const teams = useOperatorLoad(() => window.deeri.operator.teams({ page }), String(page));
  const served = teams.data?.page;
  useEffect(() => {
    if (served !== undefined && served !== page) setPage(served);
  }, [served, page]);

  return (
    <div className="stack stack-tight">
      <LoadGuard empty={status.data === null} loading={status.loading} error={status.error} onRetry={status.reload}>
        {status.data && (
          <div className="stat-tiles">
            <Tile label="팀" value={status.data.teamCount} />
            <Tile label="가입자" value={status.data.userCount} />
            <Tile label="최신 버전 사용" value={status.data.latestVersionUsers} />
          </div>
        )}
      </LoadGuard>
      <LoadGuard empty={teams.data === null} loading={teams.loading} error={teams.error} onRetry={teams.reload}>
        {teams.data && (
          <section className="welfare-list" aria-label="팀별 인원">
            <ListHead title="팀별 인원" />
            {teams.data.items.length === 0 ? (
              <Notice>아직 팀이 없습니다.</Notice>
            ) : (
              <ul
                className="tx-list"
                data-paged={teams.data.pageCount > 1 || undefined}
                style={{ '--page-rows': teams.data.pageSize } as CSSProperties}
              >
                {teams.data.items.map((team) => (
                  <li className="space-post-item" key={team.id}>
                    <button type="button" className="tx space-post-open" title={teamLabel(team)} onClick={() => onOpen(team)}>
                      <span className="tx-merchant">{teamLabel(team)}</span>
                      <span className="support-row-meta">
                        관리자 {team.adminNickname} · {team.memberCount}명
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="space-pager-row">
              <Pager page={teams.data.page} pageCount={teams.data.pageCount} onChange={setPage} label="팀" disabled={teams.loading} />
            </div>
          </section>
        )}
      </LoadGuard>
    </div>
  );
}

/** 운영 › 현황: 팀·가입자·최신 버전 사용 수와 팀별 인원. 팀을 누르면 팀원 목록이, 팀원을 누르면 팀원 정보가 열린다. */
export function StatusTab() {
  const [team, setTeam] = useState<OperatorTeamDto | null>(null);
  return team ? <TeamMembers team={team} onClose={() => setTeam(null)} /> : <Overview onOpen={setTeam} />;
}
