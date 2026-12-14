import type {
  MyFeedbackMessageDeleteDto,
  MyFeedbackPageDto,
  MyFeedbackThreadDto,
  NoticeListDto,
  NoticeRequest,
  OperatorFeedbackPageDto,
  OperatorFeedbackMessageDeleteDto,
  OperatorFeedbackThreadDto,
  OperatorNoticeDto,
  OperatorNoticePageDto,
  OperatorStatusDto,
  OperatorTeamMemberPageDto,
  OperatorTeamPageDto,
  SupportOverviewDto,
} from '@deeri/shared';
import type { Done } from './api';
import type { Result } from './result';
import type {
  FeedbackMessageRefInput,
  FeedbackSendInput,
  FeedbackWriteInput,
  NoticeUpdateInput,
  PageInput,
  RefInput,
  TeamMembersInput,
} from './support-payloads';

/** `window.deeri.support`: 공지와 내 의견. 로그인만 하면 쓴다. 엔드포인트는 @deeri/shared operator.ts를 따른다. */
export interface SupportApi {
  /** 메뉴의 「내 정보」 느낌표에 쓰는 요약 */
  overview(): Promise<Result<SupportOverviewDto>>;
  notices(): Promise<Result<NoticeListDto>>;
  /** 눌러 연 공지 하나를 읽은 것으로 한다. */
  markNoticeSeen(input: RefInput): Promise<Result<Done>>;
  /** 내 의견 한 쪽. 범위를 벗어난 쪽은 서버가 마지막 쪽으로 맞춘다. */
  feedbackList(input: PageInput): Promise<Result<MyFeedbackPageDto>>;
  /** 의견 하나의 글타래. 열면 그 답글들은 읽은 것이 된다. */
  feedbackThread(input: RefInput): Promise<Result<MyFeedbackThreadDto>>;
  /** 내용만 보낸다. 운영체제는 메인 프로세스가 붙인다. */
  sendFeedback(input: FeedbackSendInput): Promise<Result<MyFeedbackThreadDto>>;
  appendFeedback(input: FeedbackWriteInput): Promise<Result<MyFeedbackThreadDto>>;
  /** 의견 전체(주고받은 글 모두)를 지운다. */
  deleteFeedback(input: RefInput): Promise<Result<Done>>;
  /** 내 글 하나를 지운다(답글이 달리기 전의 글만). 마지막 글이었으면 의견도 사라지고 thread가 null이다. */
  deleteFeedbackMessage(input: FeedbackMessageRefInput): Promise<Result<MyFeedbackMessageDeleteDto>>;
  /** 공지나 답글의 느낌표가 바뀌었을 수 있다(메인 → 두 창). */
  onChanged(listener: () => void): () => void;
}

/** `window.deeri.operator`: 운영 화면. 운영자만 쓴다(아니면 FORBIDDEN). */
export interface OperatorApi {
  notices(input: PageInput): Promise<Result<OperatorNoticePageDto>>;
  createNotice(input: NoticeRequest): Promise<Result<OperatorNoticeDto>>;
  /** 게시 중인 공지만 고칠 수 있다. */
  updateNotice(input: NoticeUpdateInput): Promise<Result<OperatorNoticeDto>>;
  withdrawNotice(input: RefInput): Promise<Result<OperatorNoticeDto>>;
  /** 내린 공지만 지울 수 있다. */
  deleteNotice(input: RefInput): Promise<Result<Done>>;
  feedback(input: PageInput): Promise<Result<OperatorFeedbackPageDto>>;
  /** 타래를 연다: 열어 본 것이 된다. */
  feedbackThread(input: RefInput): Promise<Result<OperatorFeedbackThreadDto>>;
  replyFeedback(input: FeedbackWriteInput): Promise<Result<OperatorFeedbackThreadDto>>;
  deleteFeedback(input: RefInput): Promise<Result<Done>>;
  /** 내 답글 하나를 지운다. */
  deleteFeedbackMessage(input: FeedbackMessageRefInput): Promise<Result<OperatorFeedbackMessageDeleteDto>>;
  status(): Promise<Result<OperatorStatusDto>>;
  teams(input: PageInput): Promise<Result<OperatorTeamPageDto>>;
  teamMembers(input: TeamMembersInput): Promise<Result<OperatorTeamMemberPageDto>>;
}
