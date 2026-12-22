import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { TEAM_SPACE_LIMITS, type BoardPageDto, type BoardPostDto } from '@deeri/shared';
import { call, dataOf, errorCodeOf, signupAndJoin } from './helpers/testApp.js';
import {
  comment,
  createSpaceTeam,
  listPosts,
  nowIso,
  openPost,
  overview,
  postBody,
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

const createPost = (token: string, body: unknown) =>
  call<BoardPostDto>(team.ctx, 'POST', '/board/posts', { token, body });
const updatePost = (token: string, id: string, overrides: Record<string, unknown> = {}) =>
  call<BoardPostDto>(team.ctx, 'PUT', `/board/posts/${id}`, { token, body: postBody(overrides) });
const deletePost = (token: string, id: string) => call(team.ctx, 'DELETE', `/board/posts/${id}`, { token });
const addComment = (token: string, id: string, body: unknown) =>
  call<BoardPostDto>(team.ctx, 'POST', `/board/posts/${id}/comments`, { token, body });
const deleteComment = (token: string, id: string, commentId: string) =>
  call<BoardPostDto>(team.ctx, 'DELETE', `/board/posts/${id}/comments/${commentId}`, { token });

describe('team board: access', () => {
  test('every route needs a login and a team', async () => {
    const post = await writePost(team, team.admin.token);
    const routes: [method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown][] = [
      ['GET', '/team-space/overview'],
      ['GET', '/board/posts'],
      ['POST', '/board/posts', postBody()],
      ['GET', `/board/posts/${post.id}`],
      ['PUT', `/board/posts/${post.id}`, postBody()],
      ['DELETE', `/board/posts/${post.id}`],
      ['POST', `/board/posts/${post.id}/comments`, { body: '안녕' }],
      ['DELETE', `/board/posts/${post.id}/comments/x`],
    ];
    for (const [method, url, body] of routes) {
      const anonymous = await call(team.ctx, method, url, body === undefined ? {} : { body });
      const loner = await call(team.ctx, method, url, {
        token: team.loner.token,
        ...(body === undefined ? {} : { body }),
      });
      expect([method, url, anonymous.status]).toEqual([method, url, 401]);
      expect([method, url, errorCodeOf(loner)]).toEqual([method, url, 'NOT_IN_TEAM']);
    }
  });
});

describe('team board: validation', () => {
  test('title, body and comment limits come from the shared schema', async () => {
    const L = TEAM_SPACE_LIMITS;
    const bad = [
      postBody({ title: '' }),
      postBody({ title: '   ' }),
      postBody({ title: 'a'.repeat(L.postTitleMax + 1) }),
      postBody({ title: '제목\n둘째 줄' }),
      postBody({ body: '' }),
      postBody({ body: 'a'.repeat(L.postBodyMax + 1) }),
      postBody({ body: Array.from({ length: L.postBodyLinesMax + 1 }, () => '줄').join('\n') }),
      postBody({ notice: 'yes' }),
    ];
    for (const body of bad) {
      expect([body, errorCodeOf(await createPost(team.member.token, body))]).toEqual([body, 'VALIDATION']);
    }

    const okTitle = await createPost(team.member.token, postBody({ title: 'a'.repeat(L.postTitleMax) }));
    expect(okTitle.status).toBe(200);
    // \r\n 은 \n 으로 바뀌고 앞뒤 공백은 잘린다. 줄 수는 정리한 뒤에 센다.
    const lines = Array.from({ length: L.postBodyLinesMax }, (_, i) => `줄${i}`).join('\r\n');
    const created = dataOf(await createPost(team.member.token, { title: '제목', body: `  ${lines}\r\n\r\n` }));
    expect(created.body).toBe(lines.replace(/\r\n/g, '\n'));
    expect(created.notice).toBe(false);

    const post = await writePost(team, team.admin.token);
    for (const body of [{ body: '' }, { body: 'a'.repeat(L.commentMax + 1) }, { body: '한 줄\n두 줄' }, {}]) {
      expect([body, errorCodeOf(await addComment(team.member.token, post.id, body))]).toEqual([body, 'VALIDATION']);
    }
    expect((await addComment(team.member.token, post.id, { body: 'a'.repeat(L.commentMax) })).status).toBe(200);

    const page0 = await call(team.ctx, 'GET', '/board/posts?page=0', { token: team.member.token });
    expect(errorCodeOf(page0)).toBe('VALIDATION');
  });

  test('a post can hold at most commentsPerPostMax comments', async () => {
    const post = await writePost(team, team.admin.token);
    const insert = team.ctx.db.prepare(
      'INSERT INTO board_comments (id, post_id, author_user_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    for (let i = 0; i < TEAM_SPACE_LIMITS.commentsPerPostMax - 1; i += 1) {
      insert.run(randomUUID(), post.id, team.member.user.id, `댓글 ${i}`, team.ctx.clock.now());
    }
    expect((await addComment(team.third.token, post.id, { body: '마지막' })).status).toBe(200);

    const over = await addComment(team.third.token, post.id, { body: '하나 더' });

    expect(errorCodeOf(over)).toBe('VALIDATION');
    expect(over.body.success ? '' : over.body.error.message).toContain(String(TEAM_SPACE_LIMITS.commentsPerPostMax));
  });
});

describe('team board: posts', () => {
  test('creating returns the full post as its author sees it', async () => {
    const createdAt = nowIso(team);
    const post = await writePost(team, team.member.token, { title: '  점심  ', body: '짜장면', notice: true });

    expect(post).toEqual({
      id: expect.any(String),
      title: '점심',
      body: '짜장면',
      notice: true,
      authorId: team.member.user.id,
      authorLabel: `member_1 (${team.member.user.name})`,
      createdAt,
      updatedAt: null,
      mine: true,
      canEdit: true,
      canDelete: true,
      comments: [],
    });
  });

  test('authorLabel is just the nickname when the author has no real name', async () => {
    team.ctx.db.prepare('UPDATE users SET name = NULL WHERE id = ?').run(team.member.user.id);
    const post = await writePost(team, team.member.token);
    expect(post.authorLabel).toBe('member_1');
  });

  test('the list shows notices first, then the rest, each newest first; pages clamp to the last one', async () => {
    const empty = await listPosts(team, team.member.token, 3);
    expect(empty).toMatchObject({ items: [], total: 0, page: 1, pageCount: 1, pageSize: TEAM_SPACE_LIMITS.postsPageSize });

    const titles: string[] = [];
    for (let i = 1; i <= 10; i += 1) {
      const notice = i === 2 || i === 7;
      await writePost(team, team.admin.token, { title: `${notice ? '공지' : '글'}${i}`, notice });
      titles.push(`${i}`);
    }

    const first = await listPosts(team, team.member.token);
    const second = await listPosts(team, team.member.token, 2);
    const clamped = await listPosts(team, team.member.token, 99);

    expect(first.items.map((item) => item.title)).toEqual(['공지7', '공지2', '글10', '글9', '글8', '글6', '글5', '글4']);
    expect(second.items.map((item) => item.title)).toEqual(['글3', '글1']);
    expect(first).toMatchObject({ total: 10, page: 1, pageCount: 2, pageSize: 8 });
    expect(clamped.page).toBe(2);
    expect(clamped.items).toEqual(second.items);
    expect(first.items[0]).toEqual({
      id: expect.any(String),
      title: '공지7',
      notice: true,
      authorId: team.admin.user.id,
      authorNickname: 'admin_1',
      createdAt: expect.any(String),
      commentCount: 0,
      unread: true,
      newComments: false,
    });
  });

  test('only the author can edit; editing sets updatedAt and keeps the read state', async () => {
    const post = await writePost(team, team.admin.token);
    dataOf(await openPost(team, team.member.token, post.id));

    expect(errorCodeOf(await updatePost(team.member.token, post.id))).toBe('FORBIDDEN');
    const asAdminOnOthers = await writePost(team, team.member.token);
    expect(errorCodeOf(await updatePost(team.admin.token, asAdminOnOthers.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await updatePost(team.admin.token, post.id, { title: '' }))).toBe('VALIDATION');

    tick(team);
    const editedAt = nowIso(team);
    const edited = dataOf(await updatePost(team.admin.token, post.id, { title: '바뀐 제목', body: '새 내용', notice: true }));

    expect(edited).toMatchObject({ title: '바뀐 제목', body: '새 내용', notice: true, updatedAt: editedAt, createdAt: post.createdAt });
    const memberView = await listPosts(team, team.member.token);
    expect(memberView.items.find((item) => item.id === post.id)).toMatchObject({ title: '바뀐 제목', unread: false });
  });

  test('only the author can delete a post, not even the team admin', async () => {
    const byMember = await writePost(team, team.member.token);
    const byAdmin = await writePost(team, team.admin.token);
    const another = await writePost(team, team.member.token);

    expect(errorCodeOf(await deletePost(team.third.token, byMember.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await deletePost(team.member.token, byAdmin.id))).toBe('FORBIDDEN');
    expect(errorCodeOf(await deletePost(team.admin.token, byMember.id))).toBe('FORBIDDEN');
    expect(dataOf(await deletePost(team.member.token, byMember.id))).toEqual({ ok: true });
    expect(dataOf(await deletePost(team.member.token, another.id))).toEqual({ ok: true });
    expect(errorCodeOf(await deletePost(team.member.token, another.id))).toBe('BOARD_POST_NOT_FOUND');

    expect((await listPosts(team, team.third.token)).items.map((item) => item.id)).toEqual([byAdmin.id]);
    expect(errorCodeOf(await openPost(team, team.third.token, byMember.id))).toBe('BOARD_POST_NOT_FOUND');
  });

  test('canEdit / canDelete / mine reflect who is looking', async () => {
    const post = await writePost(team, team.member.token);
    const asAdmin = dataOf(await openPost(team, team.admin.token, post.id));
    const asThird = dataOf(await openPost(team, team.third.token, post.id));

    expect([asAdmin.mine, asAdmin.canEdit, asAdmin.canDelete]).toEqual([false, false, false]);
    expect([asThird.mine, asThird.canEdit, asThird.canDelete]).toEqual([false, false, false]);
  });

  test('posts and comments of another team look like they do not exist', async () => {
    const post = await writePost(team, team.admin.token);
    const withComment = await comment(team, team.member.token, post.id);
    const commentId = withComment.comments[0]?.id ?? '';
    const theirs = await writePost(team, team.outsider.token);

    const outsider = team.outsider.token;
    expect(errorCodeOf(await openPost(team, outsider, post.id))).toBe('BOARD_POST_NOT_FOUND');
    expect(errorCodeOf(await updatePost(outsider, post.id))).toBe('BOARD_POST_NOT_FOUND');
    expect(errorCodeOf(await deletePost(outsider, post.id))).toBe('BOARD_POST_NOT_FOUND');
    expect(errorCodeOf(await addComment(outsider, post.id, { body: '몰래' }))).toBe('BOARD_POST_NOT_FOUND');
    expect(errorCodeOf(await deleteComment(outsider, post.id, commentId))).toBe('BOARD_POST_NOT_FOUND');
    // 팀 관리자라도 남의 팀 댓글은 다른 글 경로로 지울 수 없다.
    expect(errorCodeOf(await deleteComment(outsider, theirs.id, commentId))).toBe('BOARD_COMMENT_NOT_FOUND');
    expect(errorCodeOf(await openPost(team, team.member.token, 'no-such-post'))).toBe('BOARD_POST_NOT_FOUND');
    expect(errorCodeOf(await deleteComment(team.admin.token, post.id, 'no-such-comment'))).toBe('BOARD_COMMENT_NOT_FOUND');

    expect((await listPosts(team, outsider)).items.map((item) => item.id)).toEqual([theirs.id]);
    expect((await listPosts(team, team.member.token)).items.map((item) => item.id)).toEqual([post.id]);
    expect(dataOf(await openPost(team, team.admin.token, post.id)).comments).toHaveLength(1);
  });
});

describe('team board: comments', () => {
  test('comments come oldest first with the author, character and delete rights', async () => {
    const post = await writePost(team, team.admin.token);
    await comment(team, team.member.token, post.id, '첫 댓글');
    const after = await comment(team, team.third.token, post.id, '  둘째  ');

    expect(after.comments.map((c) => [c.body, c.authorNickname, c.mine, c.canDelete])).toEqual([
      ['첫 댓글', 'member_1', false, false],
      ['둘째', 'member_2', true, true],
    ]);
    expect(after.comments[0]).toEqual({
      id: expect.any(String),
      authorId: team.member.user.id,
      authorNickname: 'member_1',
      character: team.member.user.character,
      body: '첫 댓글',
      createdAt: expect.any(String),
      mine: false,
      canDelete: false,
      isNew: false,
    });
    const asAdmin = dataOf(await openPost(team, team.admin.token, post.id));
    expect(asAdmin.comments.map((c) => c.canDelete)).toEqual([false, false]);
    expect((await listPosts(team, team.member.token)).items[0]?.commentCount).toBe(2);
  });

  test('only the comment author can delete a comment, not even the team admin', async () => {
    const post = await writePost(team, team.member.token);
    const withTwo = await comment(team, team.third.token, post.id, '하나');
    await comment(team, team.third.token, post.id, '둘');
    const [first, second] = dataOf(await openPost(team, team.third.token, post.id)).comments;

    // 글쓴이라도 남의 댓글은 지울 수 없다.
    expect(errorCodeOf(await deleteComment(team.member.token, post.id, first?.id ?? ''))).toBe('FORBIDDEN');
    expect(errorCodeOf(await deleteComment(team.admin.token, post.id, first?.id ?? ''))).toBe('FORBIDDEN');
    const afterFirst = dataOf(await deleteComment(team.third.token, post.id, first?.id ?? ''));
    const afterOwner = dataOf(await deleteComment(team.third.token, post.id, second?.id ?? ''));

    expect(withTwo.comments).toHaveLength(1);
    expect(afterFirst.comments.map((c) => c.body)).toEqual(['둘']);
    expect(afterOwner.comments).toEqual([]);
    expect(errorCodeOf(await deleteComment(team.third.token, post.id, second?.id ?? ''))).toBe('BOARD_COMMENT_NOT_FOUND');
  });
});

describe('team board: unread marks', () => {
  const itemOf = (page: BoardPageDto, id: string) => page.items.find((item) => item.id === id);

  test("someone else's new post is unread until I open it; my own posts never are", async () => {
    const post = await writePost(team, team.admin.token);

    const before = await listPosts(team, team.member.token);
    expect(itemOf(before, post.id)?.unread).toBe(true);
    expect([before.unreadPosts, before.newCommentPosts]).toEqual([1, 0]);
    expect((await overview(team, team.member.token)).board).toEqual({ unreadPosts: 1, newCommentPosts: 0 });
    expect(itemOf(await listPosts(team, team.admin.token), post.id)?.unread).toBe(false);
    expect((await overview(team, team.admin.token)).board.unreadPosts).toBe(0);

    dataOf(await openPost(team, team.member.token, post.id));

    const after = await listPosts(team, team.member.token);
    expect(itemOf(after, post.id)?.unread).toBe(false);
    expect(after.unreadPosts).toBe(0);
    expect((await overview(team, team.member.token)).board.unreadPosts).toBe(0);
    // 다른 팀원에게는 여전히 안 읽음이다.
    expect((await overview(team, team.third.token)).board.unreadPosts).toBe(1);
  });

  test('posts written before I joined are not unread for me', async () => {
    const old = await writePost(team, team.admin.token);
    const newcomer = await signupAndJoin(team.ctx, 'U0000FFFF', 'newcomer_1', team.code, team.admin.token);
    tick(team);
    const fresh = await writePost(team, team.member.token);

    const page = await listPosts(team, newcomer.token);
    expect([itemOf(page, old.id)?.unread, itemOf(page, fresh.id)?.unread]).toEqual([false, true]);
    expect(page.unreadPosts).toBe(1);
  });

  test("new comments by others light up my post until I open it; isNew marks them once", async () => {
    const post = await writePost(team, team.admin.token);
    await comment(team, team.admin.token, post.id, '내 댓글');
    expect((await overview(team, team.admin.token)).board.newCommentPosts).toBe(0);

    await comment(team, team.member.token, post.id, '팀원 댓글');

    const page = await listPosts(team, team.admin.token);
    expect(itemOf(page, post.id)).toMatchObject({ newComments: true, unread: false, commentCount: 2 });
    expect(page.newCommentPosts).toBe(1);
    expect((await overview(team, team.admin.token)).board.newCommentPosts).toBe(1);
    // 글쓴이가 아닌 사람에게는 새 댓글 표시가 없다.
    expect(itemOf(await listPosts(team, team.third.token), post.id)?.newComments).toBe(false);

    const opened = dataOf(await openPost(team, team.admin.token, post.id));
    expect(opened.comments.map((c) => [c.body, c.isNew])).toEqual([
      ['내 댓글', false],
      ['팀원 댓글', true],
    ]);
    tick(team);
    const reopened = dataOf(await openPost(team, team.admin.token, post.id));
    expect(reopened.comments.map((c) => c.isNew)).toEqual([false, false]);
    expect(itemOf(await listPosts(team, team.admin.token), post.id)?.newComments).toBe(false);

    // 남의 글에 달린 댓글은 그 글을 연 사람에게 isNew가 아니다.
    const memberView = dataOf(await openPost(team, team.third.token, post.id));
    expect(memberView.comments.map((c) => c.isNew)).toEqual([false, false]);
  });

  test('commenting counts as reading: the reply still shows what was new, then nothing is', async () => {
    const post = await writePost(team, team.admin.token);
    await comment(team, team.member.token, post.id, '질문');

    const replied = await comment(team, team.admin.token, post.id, '답변');

    expect(replied.comments.map((c) => [c.body, c.isNew])).toEqual([
      ['질문', true],
      ['답변', false],
    ]);
    expect((await overview(team, team.admin.token)).board.newCommentPosts).toBe(0);

    // 남의 글에 댓글을 달면 그 글도 읽은 것이 된다.
    const memberPost = await writePost(team, team.member.token);
    await comment(team, team.third.token, memberPost.id);
    expect(itemOf(await listPosts(team, team.third.token), memberPost.id)?.unread).toBe(false);
  });
});
