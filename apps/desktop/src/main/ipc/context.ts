import type { ClientOs, UserDto } from '@deeri/shared';
import type { Result } from '../../common/result';
import type { AsanaNewsService } from '../asana/news';
import type { AsanaAccountSync } from '../asana/account-sync';
import type { AsanaService } from '../asana/service';
import type { Endpoints } from '../api/endpoints';
import type { HolidayService } from '../holidays/service';
import type { MailplugService } from '../mailplug/service';
import type { ParkingService } from '../parking/service';
import type { MenuPrefsStore } from '../menu-prefs-store';
import type { SessionManager } from '../session/manager';
import type { VerificationVault } from '../session/verification-vault';
import type { WelfareHub } from '../welfare-hub';
import type { WelfareLocal } from '../welfare/local';
import type { PanelWindow } from '../windows/panel';
import type { PetWindow } from '../windows/pet';

/** IPC 핸들러들이 공유하는 의존성 */
export interface IpcContext {
  endpoints: Endpoints;
  session: SessionManager;
  vault: VerificationVault;
  pet: PetWindow;
  panel: PanelWindow;
  welfare: WelfareHub;
  /** 팀 자산 상태가 바뀌었다: 두 창에 요약을 다시 받으라고 알린다(assets:changed). */
  assets: { changed(): void };
  /** 주간보고서 상태가 바뀌었다: 두 창에 요약을 다시 받으라고 알린다(weekly-report:changed). */
  weeklyReport: { changed(): void };
  /** 팀 게시판·일정의 느낌표가 바뀌었을 수 있다: 두 창에 요약을 다시 받으라고 알린다(team-space:changed). */
  teamSpace: { changed(): void };
  /** 공지와 내 의견. os는 의견에 함께 보내는 이 PC의 운영체제, changed는 두 창에 support:changed를 알린다. */
  support: { os: ClientOs; changed(): void };
  /** 이 PC에서 하는 복후비 일(우리카드 인증, 계정 보관, 자동 수집) */
  welfareLocal: WelfareLocal;
  /** 아사나 회의실 예약. 토큰은 이 PC에만 있다. */
  asana: AsanaService;
  /** 아사나 느낌표: 새로 참석하게 된 회의. 본 기록은 Deeri 서버에 계정별로 둔다. */
  asanaNews: AsanaNewsService;
  /** 아사나 계정 번호를 서버에 올리고, 회의를 잡으면 참석자에게 알리게 한다. */
  asanaAccountSync: AsanaAccountSync;
  /** 메일플러그 연차. 로그인은 이 PC의 전용 브라우저 프로필에만 있다. */
  mailplug: MailplugService;
  /** 주차 할인권. 아이파킹 로그인은 주차 관리자 PC의 전용 브라우저 프로필에만 있다. changed는 두 창에 parking:changed를 알린다. */
  parking: { service: ParkingService; changed(): void };
  /** 쉬는 날(공휴일). 해마다 받아 둔 목록을 돌려주고 뒤에서 새로 받는다. */
  holidays: HolidayService;
  /** 처음 메뉴 개인화. 이 PC에 계정별로 저장한다. */
  menuPrefs: MenuPrefsStore;
}

/** /me를 다시 받아 두 창(펫의 완장 포함)에 알린다. */
export async function refreshMe(ctx: Pick<IpcContext, 'endpoints' | 'session'>): Promise<Result<UserDto>> {
  const me = await ctx.session.guard(() => ctx.endpoints.me());
  if (me.ok) ctx.session.setUser(me.data);
  return me;
}

export const VERIFICATION_REQUIRED_MESSAGE = 'Slack 인증이 만료되었습니다. 다시 인증해 주세요.';
