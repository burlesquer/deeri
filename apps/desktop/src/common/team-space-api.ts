import type {
  BoardPageDto,
  BoardPostDto,
  BoardPostRequest,
  ScheduleEntryDto,
  ScheduleEntryRequest,
  ScheduleMonthDto,
  TeamSpaceOverviewDto,
} from '@deeri/shared';
import type { Done } from './api';
import type {
  BoardCommentCreateInput,
  BoardCommentRefInput,
  BoardPageInput,
  BoardPostRefInput,
  BoardPostUpdateInput,
  ScheduleMonthInput,
  ScheduleRefInput,
  ScheduleUpdateInput,
} from './team-space-payloads';
import type { Result } from './result';

/** `window.deeri.teamSpace`: 팀 게시판과 팀 일정. 팀이 있어야 쓸 수 있다. 엔드포인트는 @deeri/shared team-space.ts를 따른다. */
export interface TeamSpaceApi {
  /** 메뉴의 느낌표에 쓰는 요약 */
  overview(): Promise<Result<TeamSpaceOverviewDto>>;
  /** 게시판 한 쪽. 범위를 벗어난 쪽은 서버가 마지막 쪽으로 맞춘다. */
  posts(input: BoardPageInput): Promise<Result<BoardPageDto>>;
  /** 글을 연다: 그 글은 읽은 것이 된다. */
  post(input: BoardPostRefInput): Promise<Result<BoardPostDto>>;
  createPost(input: BoardPostRequest): Promise<Result<BoardPostDto>>;
  updatePost(input: BoardPostUpdateInput): Promise<Result<BoardPostDto>>;
  removePost(input: BoardPostRefInput): Promise<Result<Done>>;
  /** 댓글을 달고 지운다. 응답은 바뀐 글 전체다. */
  addComment(input: BoardCommentCreateInput): Promise<Result<BoardPostDto>>;
  removeComment(input: BoardCommentRefInput): Promise<Result<BoardPostDto>>;
  /** 그 달과 하루라도 겹치는 일정 */
  month(input: ScheduleMonthInput): Promise<Result<ScheduleMonthDto>>;
  createEntry(input: ScheduleEntryRequest): Promise<Result<ScheduleEntryDto>>;
  updateEntry(input: ScheduleUpdateInput): Promise<Result<ScheduleEntryDto>>;
  removeEntry(input: ScheduleRefInput): Promise<Result<Done>>;
  /** 일정 화면을 봤다고 알린다: 다음에 열 때 새 일정 표시가 사라진다. */
  markScheduleSeen(): Promise<Result<Done>>;
  /** 게시판·일정의 느낌표가 바뀌었을 수 있다(메인 → 두 창). */
  onChanged(listener: () => void): () => void;
}
