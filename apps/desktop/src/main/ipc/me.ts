import { accountDeleteSchema, passwordChangeSchema, profileUpdateSchema } from '@deeri/shared';
import { IPC } from '../../common/ipc';
import type { IpcContext } from './context';
import type { IpcRouter } from './router';

/**
 * 내 정보(닉네임, 비밀번호, 탈퇴). 로그인 아이디와 슬랙 아이디는 바꿀 수 없다.
 * 비밀번호는 검증한 뒤 서버로 넘기기만 하고, 어디에도 남기거나 기록하지 않는다.
 */
export function registerMeIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, panel, welfareLocal, asana, mailplug, parking, menuPrefs } = ctx;

  // 바뀐 내 정보가 돌아오면 두 창(펫 포함)에 알린다.
  router.handle(IPC.meProfileUpdate, profileUpdateSchema, async (input) => {
    const result = await session.guard(() => endpoints.updateProfile(input));
    if (result.ok) session.setUser(result.data);
    return result;
  });

  // 지금 세션은 그대로 남는다. 다른 기기의 세션만 서버가 끊는다.
  router.handle(IPC.mePasswordChange, passwordChangeSchema, (input) =>
    session.guard(() => endpoints.changePassword(input)),
  );

  router.handle(IPC.meDelete, accountDeleteSchema, async (input) => {
    const userId = session.getUser()?.id ?? null;
    const result = await session.guard(() => endpoints.deleteAccount(input));
    if (!result.ok) return result;
    // 이 PC에 저장해 둔 우리카드 계정도 함께 지운다.
    if (userId) welfareLocal.forgetUser(userId);
    // 아사나 토큰도 남기지 않는다.
    if (userId) asana.forget(userId);
    // 메일플러그 로그인과 불러온 자료도 지운다.
    if (userId) void mailplug.forget(userId);
    if (userId) void parking.service.forget(userId);
    // 이 PC에 남긴 메뉴 설정도 지운다.
    if (userId) menuPrefs.forget(userId);
    // 서버의 계정과 세션은 이미 없다: 로그아웃과 똑같이 이 기기의 토큰과 인증 보관함을 비우고 패널을 닫는다.
    session.forget();
    panel.hide();
    return result;
  });
}
