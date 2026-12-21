import { z } from 'zod';
import { ASANA_FLOORS, ASANA_WORKSPACE_GID, ATTENDEES_FIELD_NAME } from '../../common/asana';
import { weekdayOf } from '../../common/asana-repeat';
import { kstToday, shiftDay, taskName, toIso } from '../../common/asana-time';
import { fail, ok, type Result } from '../../common/result';
import {
  ASANA_FORBIDDEN_MESSAGE,
  ASANA_TOKEN_INVALID_MESSAGE,
  ASANA_UNAVAILABLE_MESSAGE,
  type AsanaClient,
  type AsanaRequest,
} from './client';
import type { AsanaTokenVault, StoredAsanaAccount } from './token-vault';

/**
 * 개발용 가짜 아사나. (DEERI_ASANA_DRIVER=fake, 배포본에서는 켜지지 않는다: env.ts)
 * 아사나에도 네트워크에도 닿지 않고, 회의실과 예약을 메모리에만 둔다: 앱을 끄면 처음 상태로 돌아간다.
 * 진짜 클라이언트와 같은 자리(AsanaClient)에 끼우므로 겹침 확인, 옮기기, 담당자 확인 같은 규칙은 service.ts의 것이 그대로 돈다.
 */
interface Ref {
  gid: string;
  name: string;
}

interface Membership {
  project: string;
  section: string;
}

interface FakeTask {
  gid: string;
  name: string;
  startAt: string;
  dueAt: string;
  assignee: Ref;
  memberships: readonly Membership[];
  attendees: readonly Ref[];
  /** 「반복으로 설정」. 받은 모양 그대로 둔다(읽는 것은 recurrence.ts). */
  recurrence: unknown;
  createdAt: string;
}

const WORKSPACE_NAME = '목업 워크스페이스';

/**
 * 토큰이 막힌 상황을 보려고 둔 두 글자. 그 밖의 토큰은 무엇이든 받는다.
 * - 'invalid': 인증부터 거절된다(잘못 넣은 토큰).
 * - 'expired': 인증은 되지만 그다음 호출부터 거절된다(쓰다가 만료된 토큰 → "재인증 필요").
 */
export const FAKE_REJECTED_TOKEN = 'invalid';
export const FAKE_EXPIRED_TOKEN = 'expired';
/**
 * 가짜 id도 진짜 아사나처럼 숫자로만 쓴다: 화면에서 온 입력은 숫자 id만 통과한다(common/asana.ts).
 * 종류마다 앞자리를 달리해 서로 겹치지 않게 한다.
 */
const GID = {
  person: (index: number): string => `9100${index}`,
  section: (floorId: string, index: number): string => `92${floorId}0${index}`,
  seedTask: (index: number): string => `9300${index}`,
  madeTask: (serial: number): string => `94${serial}`,
  attendeesField: '95001',
  roomField: '95002',
  roomOption: (index: number): string => `9600${index}`,
} as const;

const ME = { gid: GID.person(0), name: '목업 사용자', email: 'mock@deeri.invalid' } as const;
const PEOPLE: readonly Ref[] = [
  { gid: ME.gid, name: ME.name },
  ...['김하늘', '박서준', '이도윤', '최지우', '정민서', '한지호'].map((name, index): Ref => ({ gid: GID.person(index + 1), name })),
];

const ROOM_NAMES = ['NAVY ROOM', 'GREEN ROOM', 'ORANGE ROOM', 'PINK ROOM'] as const;
/** 룸이 아닌 섹션: 진짜 프로젝트처럼 끝난 회의를 모아 두는 곳도 둔다. */
const DONE_SECTION_NAME = '완료된 회의';
const ATTENDEES_FIELD_GID = GID.attendeesField;
const ROOM_FIELD_GID = GID.roomField;

const FLOORS = ASANA_FLOORS.map((floor) => ({
  projectGid: floor.projectGid,
  label: floor.label,
  sections: [
    ...ROOM_NAMES.map((name, index): Ref => ({ gid: GID.section(floor.id, index + 1), name })),
    { gid: GID.section(floor.id, 0), name: DONE_SECTION_NAME },
  ],
}));

const floorOfProject = (projectGid: string) => FLOORS.find((floor) => floor.projectGid === projectGid) ?? null;
const floorOfSection = (gid: string) =>
  FLOORS.find((floor) => floor.sections.some((section) => section.gid === gid)) ?? null;
const personOf = (gid: string): Ref => PEOPLE.find((person) => person.gid === gid) ?? { gid, name: gid };

interface Seed {
  floor: number;
  room: number;
  /** 오늘에서 며칠 뒤 */
  dayOffset: number;
  startMin: number;
  endMin: number;
  title: string;
  owner: number;
  attendees: readonly number[];
  /** 매주 그 요일에 반복하는 회의 */
  weekly?: boolean;
}

/** 처음부터 들어 있는 예약: 내 것과 남의 것, 붙어 있는 회의와 빈 시간이 함께 보이게 한다. */
const SEEDS: readonly Seed[] = [
  { floor: 0, room: 0, dayOffset: 0, startMin: 600, endMin: 660, title: '주간 회의', owner: 1, attendees: [2, 3], weekly: true },
  { floor: 0, room: 0, dayOffset: 0, startMin: 840, endMin: 930, title: '기획 리뷰', owner: 0, attendees: [1, 4] },
  { floor: 0, room: 1, dayOffset: 0, startMin: 570, endMin: 630, title: '면접', owner: 2, attendees: [] },
  { floor: 0, room: 2, dayOffset: 0, startMin: 780, endMin: 840, title: '디자인 싱크', owner: 3, attendees: [5] },
  { floor: 0, room: 2, dayOffset: 0, startMin: 840, endMin: 900, title: '외부 미팅', owner: 4, attendees: [] },
  { floor: 0, room: 0, dayOffset: 1, startMin: 660, endMin: 720, title: '스프린트 회고', owner: 5, attendees: [0, 6] },
  { floor: 1, room: 0, dayOffset: 0, startMin: 900, endMin: 960, title: '팀 점심 후 회의', owner: 6, attendees: [] },
  { floor: 2, room: 1, dayOffset: 0, startMin: 960, endMin: 1080, title: '분기 계획', owner: 0, attendees: [2, 5, 6] },
];

/** 처음부터 있던 예약은 앱을 켜기 한참 전에 만든 것으로 둔다: 새로 만든 예약보다 먼저다. */
const SEED_CREATED_AT = '2020-01-01T00:00:00.000Z';

function seedTasks(today: string): readonly FakeTask[] {
  return SEEDS.flatMap((seed, index): FakeTask[] => {
    const floor = FLOORS[seed.floor];
    const section = floor?.sections[seed.room];
    const owner = PEOPLE[seed.owner];
    if (!floor || !section || !owner) return [];
    const day = shiftDay(today, seed.dayOffset);
    return [
      {
        gid: GID.seedTask(index + 1),
        name: taskName(seed.title, seed.startMin, seed.endMin),
        startAt: toIso(day, seed.startMin),
        dueAt: toIso(day, seed.endMin),
        assignee: owner,
        memberships: [{ project: floor.projectGid, section: section.gid }],
        attendees: seed.attendees.flatMap((person) => PEOPLE[person] ?? []),
        recurrence: seed.weekly ? { type: 'weekly', data: { days_of_week: [weekdayOf(day)], frequency: 1 } } : null,
        createdAt: SEED_CREATED_AT,
      },
    ];
  });
}

/** 아사나가 돌려주는 작업의 모양(mapping.ts의 taskSchema가 읽는 필드) */
const toWire = (task: FakeTask): Record<string, unknown> => ({
  gid: task.gid,
  name: task.name,
  completed: false,
  start_at: task.startAt,
  due_at: task.dueAt,
  created_at: task.createdAt,
  recurrence: task.recurrence,
  assignee: task.assignee,
  memberships: task.memberships.map((entry) => ({ project: { gid: entry.project }, section: { gid: entry.section } })),
  custom_fields: [
    { gid: ATTENDEES_FIELD_GID, name: ATTENDEES_FIELD_NAME, resource_subtype: 'people', people_value: task.attendees },
  ],
});

const fieldSettings = (label: string): readonly unknown[] => [
  { custom_field: { gid: ATTENDEES_FIELD_GID, name: ATTENDEES_FIELD_NAME, resource_subtype: 'people' } },
  {
    custom_field: {
      gid: ROOM_FIELD_GID,
      name: '회의실',
      resource_subtype: 'enum',
      enum_options: ROOM_NAMES.map((name, index) => ({
        gid: GID.roomOption(index + 1),
        name: `[${label}] ${name}`,
        enabled: true,
      })),
    },
  },
];

/** service.ts가 작업을 만들고 고칠 때 보내는 값 */
const taskBodySchema = z.object({
  name: z.string().optional(),
  start_at: z.string().optional(),
  due_at: z.string().optional(),
  assignee: z.string().optional(),
  custom_fields: z.record(z.unknown()).optional(),
  recurrence: z.unknown(),
  memberships: z.array(z.object({ project: z.string(), section: z.string() })).optional(),
});
type TaskBody = z.infer<typeof taskBodySchema>;
const addTaskSchema = z.object({ task: z.string() });
const addProjectSchema = z.object({ project: z.string(), section: z.string() });
const removeProjectSchema = z.object({ project: z.string() });

/** 진짜 아사나의 404와 같은 답 */
const missing = (): Result<never> => fail('ASANA_FORBIDDEN', ASANA_FORBIDDEN_MESSAGE);
/** 읽을 수 없는 요청(진짜 아사나의 400): service.ts가 보내는 모양이 바뀌었는데 가짜가 따라가지 못한 것이다. */
const malformed = (): Result<never> => fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
const rejected = (): Result<never> => fail('ASANA_TOKEN_INVALID', ASANA_TOKEN_INVALID_MESSAGE);

const ME_PATH = '/users/me';
const tokenRefused = (token: string, path: string): boolean =>
  token === FAKE_REJECTED_TOKEN || (token === FAKE_EXPIRED_TOKEN && path !== ME_PATH);

const ROOM_OPTION_GIDS: readonly string[] = ROOM_NAMES.map((_, index) => GID.roomOption(index + 1));

/** 작업에 쓸 값을 읽는다. 모양이 다르거나 회의실 필드에 없는 선택지가 오면 null */
function readTaskBody(raw: unknown): TaskBody | null {
  const body = taskBodySchema.safeParse(raw);
  if (!body.success) return null;
  const roomOption = body.data.custom_fields?.[ROOM_FIELD_GID];
  const known = roomOption === undefined || (typeof roomOption === 'string' && ROOM_OPTION_GIDS.includes(roomOption));
  return known ? body.data : null;
}

/** 받은 값에 있는 것만 바꾼 새 작업 */
function applyBody(task: FakeTask, body: TaskBody): FakeTask {
  const attendees = body.custom_fields?.[ATTENDEES_FIELD_GID];
  return {
    ...task,
    name: body.name ?? task.name,
    startAt: body.start_at ?? task.startAt,
    dueAt: body.due_at ?? task.dueAt,
    attendees: Array.isArray(attendees)
      ? attendees.filter((gid): gid is string => typeof gid === 'string').map(personOf)
      : task.attendees,
    // 진짜 아사나처럼 { type: 'never' }는 반복을 끈다.
    recurrence: body.recurrence === undefined ? task.recurrence : body.recurrence,
  };
}

const TASK_PATH = /^\/tasks\/([^/]+)$/;
const TASK_ACTION_PATH = /^\/tasks\/([^/]+)\/(addProject|removeProject)$/;
const SECTION_ADD_PATH = /^\/sections\/([^/]+)\/addTask$/;
const PROJECT_LIST_PATH = /^\/projects\/([^/]+)\/(sections|custom_field_settings|tasks)$/;
const USERS_PATH = `/workspaces/${ASANA_WORKSPACE_GID}/users`;

export function createFakeAsanaClient(now: () => Date = () => new Date()): AsanaClient {
  let tasks: readonly FakeTask[] = seedTasks(kstToday(now()));
  let serial = 0;

  const find = (gid: string): FakeTask | null => tasks.find((task) => task.gid === gid) ?? null;
  const put = (next: FakeTask): void => {
    tasks = tasks.map((task) => (task.gid === next.gid ? next : task));
  };

  const create = (raw: unknown): Result<unknown> => {
    const body = readTaskBody(raw);
    if (!body) return malformed();
    const membership = body.memberships?.[0];
    if (!membership || !floorOfSection(membership.section)) return missing();
    serial += 1;
    const made = applyBody(
      {
        gid: GID.madeTask(serial),
        name: '',
        startAt: '',
        dueAt: '',
        assignee: personOf(body.assignee ?? ME.gid),
        memberships: [membership],
        attendees: [],
        recurrence: null,
        createdAt: now().toISOString(),
      },
      body,
    );
    tasks = [...tasks, made];
    return ok(toWire(made));
  };

  const update = (task: FakeTask, raw: unknown): Result<unknown> => {
    const body = readTaskBody(raw);
    if (!body) return malformed();
    const next = applyBody(task, body);
    put(next);
    return ok(toWire(next));
  };

  /** 같은 프로젝트 안에서 룸(섹션)을 옮긴다. */
  const moveToSection = (section: string, raw: unknown): Result<unknown> => {
    const body = addTaskSchema.safeParse(raw);
    if (!body.success) return malformed();
    const floor = floorOfSection(section);
    const task = find(body.data.task);
    if (!floor || !task) return missing();
    const others = task.memberships.filter((entry) => entry.project !== floor.projectGid);
    put({ ...task, memberships: [...others, { project: floor.projectGid, section }] });
    return ok({});
  };

  const changeProject = (task: FakeTask, action: string, raw: unknown): Result<unknown> => {
    if (action === 'addProject') {
      const body = addProjectSchema.safeParse(raw);
      if (!body.success) return malformed();
      if (floorOfSection(body.data.section)?.projectGid !== body.data.project) return missing();
      const others = task.memberships.filter((entry) => entry.project !== body.data.project);
      put({ ...task, memberships: [...others, body.data] });
      return ok({});
    }
    const body = removeProjectSchema.safeParse(raw);
    if (!body.success) return malformed();
    put({ ...task, memberships: task.memberships.filter((entry) => entry.project !== body.data.project) });
    return ok({});
  };

  const request = (input: AsanaRequest): Result<unknown> => {
    const { method, path, body } = input;
    if (method === 'GET' && path === ME_PATH) {
      return ok({ ...ME, workspaces: [{ gid: ASANA_WORKSPACE_GID, name: WORKSPACE_NAME }] });
    }
    if (method === 'POST' && path === '/tasks') return create(body);
    const section = SECTION_ADD_PATH.exec(path);
    if (method === 'POST' && section?.[1]) return moveToSection(section[1], body);
    const action = TASK_ACTION_PATH.exec(path);
    if (method === 'POST' && action?.[1] && action[2]) {
      const task = find(action[1]);
      return task ? changeProject(task, action[2], body) : missing();
    }
    const task = find(TASK_PATH.exec(path)?.[1] ?? '');
    if (!task) return missing();
    if (method === 'GET') return ok(toWire(task));
    if (method === 'PUT') return update(task, body);
    if (method === 'DELETE') {
      tasks = tasks.filter((entry) => entry.gid !== task.gid);
      return ok({});
    }
    return missing();
  };

  const list = (path: string): Result<readonly unknown[]> => {
    if (path === USERS_PATH) return ok(PEOPLE);
    const match = PROJECT_LIST_PATH.exec(path);
    const floor = match?.[1] ? floorOfProject(match[1]) : null;
    if (!floor || !match) return missing();
    if (match[2] === 'sections') return ok(floor.sections);
    if (match[2] === 'custom_field_settings') return ok(fieldSettings(floor.label));
    return ok(tasks.filter((task) => task.memberships.some((entry) => entry.project === floor.projectGid)).map(toWire));
  };

  return {
    request: async (input) => (tokenRefused(input.token, input.path) ? rejected() : request(input)),
    list: async (input) => (tokenRefused(input.token, input.path) ? rejected() : list(input.path)),
  };
}

/**
 * 가짜 아사나의 토큰 보관함: 디스크에 아무것도 쓰지 않는다.
 * 처음부터 인증된 계정이 들어 있어 토큰을 넣지 않아도 회의실이 열린다. 인증 해제와 다시 인증(아무 글자나)도 해 볼 수 있다.
 * 다시 인증할 때 'invalid'나 'expired'를 넣으면 토큰이 막힌 화면을 볼 수 있다(위의 FAKE_*_TOKEN).
 */
export function createFakeAsanaVault(now: () => Date = () => new Date()): AsanaTokenVault {
  const initial: StoredAsanaAccount = {
    // 진짜 토큰이 아니다: 가짜 아사나는 토큰을 보지 않는다.
    token: 'not-a-real-token',
    userGid: ME.gid,
    name: ME.name,
    email: ME.email,
    workspaceName: WORKSPACE_NAME,
    verifiedAt: now().toISOString(),
    invalid: false,
  };
  /** 손대지 않은 사용자는 여기에 없고(처음 계정을 쓴다), 인증을 해제한 사용자는 null이다. */
  let accounts: ReadonlyMap<string, StoredAsanaAccount | null> = new Map();

  return {
    load: async (userId) => (accounts.has(userId) ? (accounts.get(userId) ?? null) : initial),
    save: async (userId, account) => {
      accounts = new Map(accounts).set(userId, account);
      return true;
    },
    remove: (userId) => {
      accounts = new Map(accounts).set(userId, null);
    },
  };
}
