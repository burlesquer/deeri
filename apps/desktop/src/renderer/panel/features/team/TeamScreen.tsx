import type { TeamDto, UserDto } from '@deeri/shared';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { DEPARTMENT_MISSING_NOTICE, memberLabel, needsDepartment, teamLabel } from '../../../../common/team-info';
import { joinRequestCount } from '../../../../common/team-rules';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useRequest } from '../../../shared/hooks/useRequest';
import { paginate } from '../../../shared/paginate';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import type { ScreenProps } from '../../router';
import { JoinRequests } from './JoinRequests';
import { LeaveTeam } from './LeaveTeam';
import { isTeamAdmin, type MemberActionKind } from './member-actions';
import { MemberProfile } from './MemberProfile';
import { MemberRow } from './MemberRow';
import { TeamEmpty } from './TeamEmpty';
import { TeamInfoForm } from './TeamInfoForm';
import { TeamPending } from './TeamPending';
import { teamPageSizes } from './team-layout';
import './team.css';

const COPIED_NOTICE_MS = 2000;
const FIRST_PAGE = 1;
const EDIT_TEAM_LABEL = '부서명과 팀명 수정';
const TEAM_CODE_NOTE = '팀 코드는 팀원에게만 보입니다.';
const EDIT_TITLE_ID = 'team-info-title';

const refreshMe = (): void => {
  // 실패해도 지금 화면을 그대로 둔다: 세션이 끊겼다면 메인 프로세스가 따로 알린다.
  void window.deeri.me.refresh().catch(() => null);
};

/** 팀 관리는 로그인한 누구에게나 열린다. 팀이 없으면 가입을 요청하거나 만드는 길을 보여 준다. */
export function TeamScreen({ user, notice }: ScreenProps) {
  // 이 화면이 열릴 때마다 내 정보를 새로 받아, 가입이 승인됐으면 다시 켜지 않아도 바로 보인다.
  useEffect(refreshMe, []);
  usePanelShown(refreshMe);

  if (!user) return null;
  // 팀이 생기거나 바뀌면 목록을 새로 불러오도록 팀 id를 key로 쓴다.
  if (user.team) return <TeamMembers key={user.team.id} user={user} />;
  return (
    <div className="stack">
      {/* 다른 화면에서 돌려보낸 이유 (예: 팀에 들어가야 복리후생비를 쓸 수 있다) */}
      {notice && <Notice>{notice}</Notice>}
      {user.pendingJoin ? <TeamPending pending={user.pendingJoin} /> : <TeamEmpty />}
    </div>
  );
}

function TeamMembers({ user }: { user: UserDto }) {
  const [team, setTeam] = useState<TeamDto | null>(null);
  /** 정보 창을 열어 둔 팀원의 id */
  const [profileId, setProfileId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [page, setPage] = useState(FIRST_PAGE);
  const [editingInfo, setEditingInfo] = useState(false);
  const updating = useRequest();
  const { run: runLoad, busy: loading, error: loadError } = useRequest();

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const load = useCallback(async () => {
    const loaded = await runLoad(() => window.deeri.team.mine());
    if (loaded) setTeam(loaded);
  }, [runLoad]);

  useEffect(() => {
    void load();
  }, [load]);
  // 패널을 다시 열면 그사이 들어온 가입 요청과 팀원 변화가 보이게 한다.
  usePanelShown(() => void load());

  // 양도 직후에도 맞도록, 내가 관리자인지는 방금 받은 팀 목록에서 판단한다.
  const iAmAdmin = team ? isTeamAdmin(team, user.id) : false;

  const copyCode = async (): Promise<void> => {
    if (!team) return;
    const result = await window.deeri.clipboard.copy(team.code).catch(() => null);
    setCopied(result?.ok === true);
  };

  /** 팀원 정보 창에서 지정을 마쳤다. 창은 열린 채로 바뀐 역할을 보여 준다. */
  const applyAction = (updated: TeamDto, kind: MemberActionKind): void => {
    // 메인 프로세스가 내 정보도 새로 받아, 내가 맡거나 내려놓은 완장이 펫에서 바로 바뀐다.
    setTeam(updated);
    // 새 관리자는 목록 맨 앞에 온다.
    if (kind === 'transfer') setPage(FIRST_PAGE);
  };

  const saveInfo = async (values: { department: string; name: string }): Promise<void> => {
    // 메인 프로세스가 내 정보도 새로 받아, 다른 화면의 팀 이름(장부 파일 이름 등)이 함께 바뀐다.
    const updated = await updating.run(() => window.deeri.team.update(values));
    if (!updated) return;
    setTeam(updated);
    setEditingInfo(false);
  };

  const closeInfo = (): void => {
    updating.clearError();
    setEditingInfo(false);
  };

  if (!team) {
    return (
      <div className="stack">
        {loading && <Notice>팀 정보를 불러오는 중입니다.</Notice>}
        <ErrorNotice error={loadError} />
        {loadError && <Button onClick={() => void load()}>다시 시도</Button>}
      </div>
    );
  }

  // 팀 정보를 수정하는 동안에는 목록을 접어, 화면이 창 높이를 넘지 않게 한다.
  if (editingInfo && iAmAdmin) {
    return (
      <div className="team-screen">
        <section className="team-head" aria-labelledby={EDIT_TITLE_ID}>
          <FormTitle title="팀 정보 수정" id={EDIT_TITLE_ID} level={2} />
          <TeamInfoForm
            current={{ department: team.department, name: team.name }}
            submitLabel="저장"
            busyLabel="저장 중"
            compact
            onCancel={closeInfo}
            onSubmit={(values) => void saveInfo(values)}
            busy={updating.busy}
            error={updating.error}
          />
        </section>
      </div>
    );
  }

  const title = teamLabel(team);
  const headNote = needsDepartment(team, iAmAdmin) ? DEPARTMENT_MISSING_NOTICE : TEAM_CODE_NOTE;
  const requestCount = joinRequestCount(team, user.id);
  // 한 쪽의 줄 수는 화면 전체가 창 안에 들어가도록 정해져 있다. 서버가 주는 순서(관리자 먼저, 그다음 가입 순)를 그대로 나눈다.
  const sizes = teamPageSizes(requestCount > 0);
  // 팀원이 줄어 보던 쪽이 없어지면 마지막 쪽으로 맞춰진다.
  const paged = paginate(team.members, page, sizes.members);

  return (
    <div className="team-screen">
      <section className="team-head" aria-label="팀 정보">
        <div className="team-title">
          <div className="team-title-row">
            {/* 부서명 · 팀명. 긴 이름은 한 줄로 줄여 보여 주고, 전체는 마우스를 올리면 보인다. */}
            <h2 className="team-name" title={title}>
              {title}
            </h2>
            {iAmAdmin && (
              <Button
                size="small"
                className="team-edit"
                aria-label={EDIT_TEAM_LABEL}
                title={EDIT_TEAM_LABEL}
                onClick={() => setEditingInfo(true)}
              >
                <PixelIcon name="pencil" scale={2} />
              </Button>
            )}
          </div>
          <p className="team-code-note">{headNote}</p>
        </div>
        <div className="team-code">
          <span className="visually-hidden">팀 코드</span>
          <span className="team-code-value">{team.code}</span>
          <Button size="small" onClick={() => void copyCode()}>
            복사
          </Button>
          {/* 늘 자리를 차지하고 있어, 글자가 나타나도 줄이 밀리지 않는다. */}
          <span className="team-code-copied" role="status">
            {copied ? '복사했습니다' : ''}
          </span>
        </div>
      </section>
      <ErrorNotice error={loadError} />
      {requestCount > 0 && (
        <JoinRequests
          requests={team.joinRequests}
          pageSize={sizes.requests}
          onTeam={setTeam}
          onStale={() => void load()}
        />
      )}
      <section className="team-list" aria-label="팀원">
        <ListHead title={`팀원 ${team.members.length}명`}>
          <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="팀원" />
        </ListHead>
        {/* 여러 쪽이면 마지막 쪽에 사람이 적어도 목록 높이를 한 쪽 분량으로 유지한다. */}
        <ul
          className="member-list"
          data-paged={paged.pageCount > 1 || undefined}
          style={{ '--page-rows': sizes.members } as CSSProperties}
        >
          {paged.items.map((member) => (
            <MemberRow key={member.id} member={member} isMe={member.id === user.id} onOpen={(opened) => setProfileId(opened.id)} />
          ))}
        </ul>
      </section>
      <LeaveTeam team={team} userId={user.id} onStale={load} />
      <MemberProfile
        team={team}
        viewerId={user.id}
        memberId={profileId}
        onClose={() => setProfileId(null)}
        onChanged={applyAction}
      />
    </div>
  );
}
