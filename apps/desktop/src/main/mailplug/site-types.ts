import type { MailplugAnnual, MailplugApplyInput, MailplugDoc, MailplugForm, MailplugLeave, MailplugPerson } from '../../common/mailplug';
import type { MailplugMe } from './mapping';

/** 메일플러그 화면에서 한 일의 결과. logged-out이면 로그인이 풀린 것이다. */
export type SiteResult<T> = { kind: 'ok'; data: T } | { kind: 'logged-out' } | { kind: 'failed'; message: string };

export const siteOk = <T>(data: T): SiteResult<T> => ({ kind: 'ok', data });
export const siteFailed = (message: string): SiteResult<never> => ({ kind: 'failed', message });
export const LOGGED_OUT: SiteResult<never> = { kind: 'logged-out' };

export const BROWSER_MISSING_MESSAGE = 'Chrome을 찾지 못했습니다. Chrome을 설치한 뒤 다시 시도해 주세요.';
export const BROWSER_BUSY_MESSAGE = '메일플러그 브라우저를 열지 못했습니다. 로그인 창이 열려 있으면 닫고 다시 시도해 주세요.';
export const SITE_ERROR_MESSAGE = '메일플러그에서 자료를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.';

/** 근태 화면을 한 번 열면 함께 오는 자료 */
export interface CoreData {
  me: MailplugMe;
  annuals: readonly MailplugAnnual[];
  /** 신청할 수 있는 휴가 종류. 신청 창의 종류 목록과 같은 순서 */
  forms: readonly MailplugForm[];
  people: readonly MailplugPerson[];
  /** 화면이 처음 보여 준 달 'YYYY-MM' */
  month: string;
  leaves: readonly MailplugLeave[];
}

/** 신청 창의 "종류" 목록에서 고를 자리 */
export interface FormChoice {
  /** 목록에서 몇 번째인지 (0부터) */
  index: number;
  /** 목록에 있어야 할 종류의 수. 다르면 목록이 바뀐 것이라 고르지 않는다. */
  count: number;
  /** 그 자리에 적혀 있어야 할 이름 */
  name: string;
}

/** 사용자가 직접 로그인하는 브라우저 창 */
export interface LoginWindow {
  /** 창이 닫히면(브라우저가 끝나면) 풀린다. */
  closed: Promise<void>;
  /** 로그인을 그만둔다: 브라우저를 바로 끝낸다. */
  cancel(): void;
  /** 로그인을 마쳤다: 로그인 정보가 저장될 시간을 두고 브라우저를 정상 종료한다. 끝나면 closed가 풀린다. */
  finish(): void;
}

/**
 * 메일플러그 화면을 다루는 손. 사용자마다 전용 브라우저 프로필을 쓰고, 한 번에 한 가지 일만 한다.
 * 조회는 화면이 스스로 부르는 API의 응답을 읽고, 신청과 철회는 화면의 버튼을 누른다.
 */
export interface MailplugSite {
  core(userId: string): Promise<SiteResult<CoreData>>;
  month(userId: string, month: string, me: MailplugMe): Promise<SiteResult<readonly MailplugLeave[]>>;
  docs(userId: string): Promise<SiteResult<readonly MailplugDoc[]>>;
  apply(userId: string, input: MailplugApplyInput, form: FormChoice): Promise<SiteResult<null>>;
  /** 결재 대기 문서를 철회한다. 철회한 문서는 메일플러그에서 바로 지워진다. */
  withdraw(userId: string, doc: MailplugDoc): Promise<SiteResult<null>>;
  /** 자동화가 붙지 않은 브라우저 창을 로그인 화면으로 띄운다. 브라우저를 찾지 못하면 null */
  openLogin(userId: string): Promise<LoginWindow | null>;
  /** 그 사람의 브라우저 프로필(로그인)을 지운다. 지우지 못했으면 false */
  forget(userId: string): Promise<boolean>;
  /** 돌던 브라우저를 닫는다. */
  close(): Promise<void>;
}
