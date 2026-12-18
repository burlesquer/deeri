import type { TeamDto, UserDto } from '@deeri/shared';

/** 팀 목록에서 내 역할을 찾아 사용자 정보에 소속을 채운다. 목록에 내가 없으면 그대로 둔다. */
export function withTeam(user: UserDto, team: TeamDto): UserDto {
  const me = team.members.find((member) => member.id === user.id);
  if (!me) return user;
  // 팀이 생기면 대기 중이던 가입 요청은 없어진다.
  return {
    ...user,
    team: {
      id: team.id,
      department: team.department,
      name: team.name,
      code: team.code,
      role: me.role,
      welfareManager: me.welfareManager,
      assetManager: me.assetManager,
      parkingManager: me.parkingManager,
      weeklyReportManager: me.weeklyReportManager,
    },
    pendingJoin: null,
  };
}
