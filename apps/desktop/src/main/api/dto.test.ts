import { describe, expect, it } from 'vitest';
import { teamDtoSchema, teamSearchResultSchema, userDtoSchema } from './dto';

const CHARACTER = { body: 0, hat: 0, face: 0, neck: 0 };
const AT = '2026-12-08T00:00:00.000Z';
const USER = {
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: CHARACTER,
  team: { id: 't1', department: '보안연구소', name: '플랫폼팀', code: 'ABC234', role: 'admin', welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false },
  pendingJoin: null,
  operator: false,
};
const MEMBER = {
  id: 'u1',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  role: 'admin',
  welfareManager: false,
  assetManager: false, parkingManager: false, weeklyReportManager: false,
  character: CHARACTER,
  joinedAt: AT,
};
const TEAM = { id: 't1', department: '보안연구소', name: '플랫폼팀', code: 'ABC234', members: [MEMBER], joinRequests: [] };
const without = <T extends object>(value: T, key: keyof T): Partial<T> => {
  const { [key]: _dropped, ...rest } = value;
  return rest as Partial<T>;
};

describe('userDtoSchema', () => {
  it('parses a user with a real name and a team with a department', () => {
    expect(userDtoSchema.parse(USER)).toEqual(USER);
  });

  it('accepts a user who has not entered a name yet (null) but not a missing field', () => {
    expect(userDtoSchema.safeParse({ ...USER, name: null }).success).toBe(true);
    expect(userDtoSchema.safeParse(without(USER, 'name')).success).toBe(false);
  });

  it('accepts an empty department (team created before departments) but requires the field', () => {
    expect(userDtoSchema.safeParse({ ...USER, team: { ...USER.team, department: '' } }).success).toBe(true);
    expect(userDtoSchema.safeParse({ ...USER, team: without(USER.team, 'department') }).success).toBe(false);
  });

  it('reads the operator flag, and treats a server that does not send it yet as not an operator', () => {
    expect(userDtoSchema.parse({ ...USER, operator: true }).operator).toBe(true);
    expect(userDtoSchema.parse(without(USER, 'operator')).operator).toBe(false);
    expect(userDtoSchema.safeParse({ ...USER, operator: 'yes' }).success).toBe(false);
  });

  it('reads the weekly report manager flag, and treats a server that does not send it yet as not holding the role', () => {
    const teamWith = (team: object) => userDtoSchema.safeParse({ ...USER, team }).data?.team?.weeklyReportManager;

    expect(teamWith({ ...USER.team, weeklyReportManager: true })).toBe(true);
    expect(teamWith(without(USER.team, 'weeklyReportManager'))).toBe(false);
    expect(userDtoSchema.safeParse({ ...USER, team: { ...USER.team, weeklyReportManager: 'yes' } }).success).toBe(false);
  });

  it('carries the department of the team a join request is waiting on', () => {
    const pendingJoin = { teamId: 't9', teamDepartment: '보안연구소', teamName: '플랫폼팀', requestedAt: AT };

    expect(userDtoSchema.parse({ ...USER, team: null, pendingJoin }).pendingJoin).toEqual(pendingJoin);
    expect(
      userDtoSchema.safeParse({ ...USER, team: null, pendingJoin: without(pendingJoin, 'teamDepartment') }).success,
    ).toBe(false);
  });
});

describe('teamDtoSchema', () => {
  it('parses the department and each member’s real name', () => {
    expect(teamDtoSchema.parse(TEAM)).toEqual(TEAM);
    expect(teamDtoSchema.safeParse({ ...TEAM, members: [{ ...MEMBER, name: null }] }).success).toBe(true);
  });

  it('reads a member from a server that does not send the weekly report manager yet', () => {
    const legacy = { ...TEAM, members: [without(MEMBER, 'weeklyReportManager')] };

    expect(teamDtoSchema.parse(legacy)).toEqual(TEAM);
  });

  it('rejects a team without a department or a member without the name field', () => {
    expect(teamDtoSchema.safeParse(without(TEAM, 'department')).success).toBe(false);
    expect(teamDtoSchema.safeParse({ ...TEAM, members: [without(MEMBER, 'name')] }).success).toBe(false);
  });
});

describe('teamSearchResultSchema', () => {
  const item = { id: 't1', department: '보안연구소', name: '플랫폼팀', maskedCode: 'AB****', memberCount: 3 };
  const page = { items: [item], total: 1, page: 1, pageSize: 6, pageCount: 1 };

  it('parses the department of each found team', () => {
    expect(teamSearchResultSchema.parse(page)).toEqual(page);
  });

  it('rejects a found team without a department', () => {
    expect(teamSearchResultSchema.safeParse({ ...page, items: [without(item, 'department')] }).success).toBe(false);
  });
});
