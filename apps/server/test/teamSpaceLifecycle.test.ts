import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { BoardPostDto } from '@deeri/shared';
import { call, dataOf, PASSWORD, teamInvariantViolations } from './helpers/testApp.js';
import {
  addEntryOk,
  comment,
  countRows,
  createSpaceTeam,
  listPosts,
  month,
  openPost,
  overview,
  tick,
  writePost,
  type SpaceTeam,
} from './helpers/teamSpace.js';

let team: SpaceTeam;

beforeEach(async () => {
  team = await createSpaceTeam();
});
afterEach(async () => {
  await team.ctx.app.close();
});

const markSeen = (token: string) => call(team.ctx, 'POST', '/schedule/seen', { token });
const readMarksOf = (userId: string) => countRows(team, 'SELECT COUNT(*) AS n FROM board_post_reads WHERE user_id = ?', userId);
const entriesOf = (userId: string) => countRows(team, 'SELECT COUNT(*) AS n FROM schedule_entries WHERE user_id = ?', userId);
const seenOf = (userId: string) => countRows(team, 'SELECT COUNT(*) AS n FROM schedule_seen WHERE user_id = ?', userId);

/** 팀원이 글·댓글·일정·읽음·봤음 표시를 모두 남긴다. */
async function leaveTraces(token: string): Promise<{ ownPost: BoardPostDto; adminPost: BoardPostDto }> {
  const adminPost = await writePost(team, team.admin.token);
  const ownPost = await writePost(team, token, { title: '떠날 사람의 글' });
  dataOf(await openPost(team, token, adminPost.id));
  await comment(team, token, adminPost.id, '떠날 사람의 댓글');
  await addEntryOk(team, token, { startDate: '2026-02-03' });
  dataOf(await markSeen(token));
  return { ownPost, adminPost };
}

describe('team space: when people and teams go away', () => {
  test('a member who leaves loses their schedule and marks; their posts and comments stay', async () => {
    const memberId = team.member.user.id;
    const { ownPost, adminPost } = await leaveTraces(team.member.token);
    expect([readMarksOf(memberId), entriesOf(memberId), seenOf(memberId)]).toEqual([2, 1, 1]);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    // 자기 글의 읽음 표시 하나만 남는다(다시 들어왔을 때 예전 댓글이 새 댓글로 보이지 않게).
    expect([readMarksOf(memberId), entriesOf(memberId), seenOf(memberId)]).toEqual([1, 0, 0]);
    expect((await month(team, team.admin.token, '2026-02')).entries).toEqual([]);
    const page = await listPosts(team, team.admin.token);
    expect(page.items.find((item) => item.id === ownPost.id)?.authorNickname).toBe('member_1');
    const opened = dataOf(await openPost(team, team.admin.token, adminPost.id));
    expect(opened.comments.map((c) => [c.authorNickname, c.body])).toEqual([['member_1', '떠날 사람의 댓글']]);
    // 떠난 사람의 글도 팀 관리자는 지울 수 없다: 지우기는 글쓴이만 한다.
    const refused = await call(team.ctx, 'DELETE', `/board/posts/${ownPost.id}`, { token: team.admin.token });
    expect(refused.body.success ? null : refused.body.error.code).toBe('FORBIDDEN');
    // 이제 팀이 없으니 게시판도 못 본다.
    const gone = await call(team.ctx, 'GET', '/board/posts', { token: team.member.token });
    expect(gone.body.success ? null : gone.body.error.code).toBe('NOT_IN_TEAM');
    expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  });

  test('deleting an account removes everything that person wrote, without breaking anything', async () => {
    const memberId = team.member.user.id;
    const { ownPost, adminPost } = await leaveTraces(team.member.token);
    await comment(team, team.third.token, ownPost.id, '남의 글에 단 댓글');

    dataOf(await call(team.ctx, 'POST', '/me/delete', { token: team.member.token, body: { currentPassword: PASSWORD } }));

    expect(countRows(team, 'SELECT COUNT(*) AS n FROM board_posts WHERE author_user_id = ?', memberId)).toBe(0);
    expect(countRows(team, 'SELECT COUNT(*) AS n FROM board_comments WHERE author_user_id = ?', memberId)).toBe(0);
    expect([readMarksOf(memberId), entriesOf(memberId), seenOf(memberId)]).toEqual([0, 0, 0]);
    // 그 사람의 글에 달렸던 남의 댓글도 글과 함께 없어진다.
    expect(countRows(team, 'SELECT COUNT(*) AS n FROM board_comments')).toBe(0);
    expect((await listPosts(team, team.admin.token)).items.map((item) => item.id)).toEqual([adminPost.id]);
    expect(dataOf(await openPost(team, team.admin.token, adminPost.id)).comments).toEqual([]);
    expect(await overview(team, team.admin.token)).toEqual({
      board: { unreadPosts: 0, newCommentPosts: 0 },
      schedule: { newEntries: 0 },
    });
    expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  });

  test('when the last member leaves, the whole board and schedule of that team go away', async () => {
    const outsiderPost = await writePost(team, team.outsider.token);
    await comment(team, team.outsider.token, outsiderPost.id);
    await addEntryOk(team, team.outsider.token);
    dataOf(await markSeen(team.outsider.token));
    // 남아 있는 팀의 자료는 그대로여야 한다.
    const { ownPost } = await leaveTraces(team.member.token);
    const tables = ['board_posts', 'board_comments', 'board_post_reads', 'schedule_entries', 'schedule_seen'];
    const totals = () => tables.map((table) => countRows(team, `SELECT COUNT(*) AS n FROM ${table}`));
    const before = totals();

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.outsider.token }));

    // 지워진 것: 글 1, 댓글 1, 읽음 1(쓴 사람), 일정 1, 봤음 1
    expect(totals()).toEqual(before.map((n) => n - 1));
    expect(countRows(team, 'SELECT COUNT(*) AS n FROM board_posts WHERE id = ?', ownPost.id)).toBe(1);
    expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  });

  test('the new tables hang off teams and users', () => {
    const db = team.ctx.db;
    expect(() =>
      db
        .prepare(
          `INSERT INTO board_posts (id, team_id, author_user_id, title, body, created_at) VALUES ('p', 'nope', ?, 't', 'b', 1)`,
        )
        .run(team.admin.user.id),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO schedule_entries (id, team_id, user_id, title, start_date, end_date, all_day, created_at)
           VALUES ('s', ?, ?, 't', '2026-02-02', '2026-02-01', 1, 1)`,
        )
        .run(team.teamId, team.admin.user.id),
    ).toThrow(/CHECK/);
    expect(() =>
      db.prepare(`INSERT INTO schedule_seen (user_id, team_id, seen_at) VALUES ('nobody', ?, 1)`).run(team.teamId),
    ).toThrow(/FOREIGN KEY/);
  });
  test('rejoining the same team does not turn old comments on my own posts into new ones', async () => {
    const memberId = team.member.user.id;
    const ownPost = await writePost(team, team.member.token, { title: '내 글' });
    tick(team);
    await comment(team, team.third.token, ownPost.id, '이미 읽은 댓글');
    tick(team);
    dataOf(await openPost(team, team.member.token, ownPost.id));
    expect((await overview(team, team.member.token)).board.newCommentPosts).toBe(0);

    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));
    tick(team);
    dataOf(await call(team.ctx, 'POST', '/teams/join', { token: team.member.token, body: { teamId: team.teamId } }));
    dataOf(await call(team.ctx, 'POST', '/teams/mine/requests/approve', { token: team.admin.token, body: { userId: memberId } }));

    expect((await overview(team, team.member.token)).board.newCommentPosts).toBe(0);
  });
});
