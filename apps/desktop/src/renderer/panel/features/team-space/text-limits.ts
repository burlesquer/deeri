import { boardCommentSchema, boardPostSchema, TEAM_SPACE_LIMITS, type BoardPostRequest } from '@deeri/shared';
import { fieldErrors, firstError } from '../../../../common/validation';

/**
 * 게시판 입력의 글자 수·줄 수 제한. (순수 계산)
 * 화면에 스크롤이 생기지 않도록 서버와 같은 제한(TEAM_SPACE_LIMITS, 공유 스키마)을 입력하는 동안에도 지킨다.
 */
const L = TEAM_SPACE_LIMITS;

/** 입력칸 아래의 글자 수 (예: 12 / 30) */
export const counterText = (value: string, max: number): string => `${value.length} / ${max}`;

/** 한 줄 입력칸: 탭과 줄바꿈은 빈칸으로 바꾸고(붙여 넣기), max가 있으면 거기서 자른다. */
export function cleanLineInput(text: string, max?: number): string {
  const line = text.replace(/\r\n?|\n|\t/g, ' ');
  return max === undefined ? line : line.slice(0, max);
}

/**
 * 글 내용 입력칸: 줄바꿈을 \n으로, 탭을 빈칸으로 바꾸고(탭은 화면에서 폭이 정해지지 않는다),
 * 줄 수와 글자 수(줄바꿈 포함) 제한을 넘는 부분은 받지 않는다.
 */
export function cleanBodyInput(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  return normalized.split('\n').slice(0, L.postBodyLinesMax).join('\n').slice(0, L.postBodyMax);
}

export interface PostFormValues {
  title: string;
  body: string;
  notice: boolean;
}

export type PostFormErrors = Partial<Record<'title' | 'body', string>>;

/** 보내기 전 검사: 서버와 같은 스키마로 필드별 첫 메시지 */
export const postFormErrors = (values: PostFormValues): PostFormErrors => fieldErrors(boardPostSchema, values);

/** 보낼 요청. 정리(앞뒤 공백, 줄 끝)는 스키마가 서버와 똑같이 한다. 맞지 않으면 null */
export function postFormRequest(values: PostFormValues): BoardPostRequest | null {
  const parsed = boardPostSchema.safeParse(values);
  return parsed.success ? parsed.data : null;
}

/** 댓글 검사: 통과하면 null, 아니면 화면에 보여 줄 메시지 */
export const commentError = (body: string): string | null => firstError(boardCommentSchema, { body });
