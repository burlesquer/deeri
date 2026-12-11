import {
  loginSchema,
  passwordResetSchema,
  signupSchema,
  verificationConfirmSchema,
  verificationRequestSchema,
} from '@deeri/shared';
import { app } from 'electron';
import { IPC } from '../../common/ipc';
import {
  loginIdCheckInputSchema,
  noPayloadSchema,
  passwordResetInputSchema,
  unknownRecordSchema,
} from '../../common/payloads';
import { fail, ok } from '../../common/result';
import { issueMessage } from '../../common/validation';
import { VERIFICATION_REQUIRED_MESSAGE, type IpcContext } from './context';
import type { IpcRouter } from './router';

export function registerAuthIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, vault } = ctx;

  router.query(IPC.sessionGet, () => session.getUser());
  router.query(IPC.sessionRefresh, () => session.restore());

  router.handle(IPC.authVerificationRequest, verificationRequestSchema, async (input) => {
    const result = await endpoints.requestVerification(input);
    if (!result.ok || !app.isPackaged) return result;
    // 배포본에서는 서버가 실수로 devCode를 내려도 화면에 전달하지 않는다.
    return ok({ expiresInSeconds: result.data.expiresInSeconds });
  });

  router.handle(IPC.authVerificationConfirm, verificationConfirmSchema, async (input) => {
    const result = await endpoints.confirmVerification(input);
    if (!result.ok) return result;
    vault.put(input.purpose, result.data.verificationToken, result.data.expiresInSeconds);
    return ok({ expiresInSeconds: result.data.expiresInSeconds });
  });

  router.handle(IPC.authLogin, loginSchema, async (input) => {
    const result = await endpoints.login(input);
    return result.ok ? ok(session.establish(result.data)) : result;
  });

  // 아이디 중복 확인: 렌더러는 아이디만 보낸다. 인증 토큰은 보관함에서 꺼내 붙이며, 이 확인으로 소모되지 않는다.
  router.handle(IPC.authLoginIdCheck, loginIdCheckInputSchema, async (input) => {
    const verificationToken = vault.get('signup');
    if (!verificationToken) return fail('VERIFICATION_TOKEN_INVALID', VERIFICATION_REQUIRED_MESSAGE);
    return endpoints.checkLoginId({ ...input, verificationToken });
  });

  // 인증 토큰은 메인이 붙인 뒤 공유 스키마 전체로 검증한다.
  router.handle(IPC.authSignup, unknownRecordSchema, async (input) => {
    const verificationToken = vault.get('signup');
    if (!verificationToken) return fail('VERIFICATION_TOKEN_INVALID', VERIFICATION_REQUIRED_MESSAGE);
    const parsed = signupSchema.safeParse({ ...input, verificationToken });
    if (!parsed.success) return fail('VALIDATION', issueMessage(parsed.error.issues[0]));
    const result = await endpoints.signup(parsed.data);
    if (!result.ok) return result;
    vault.clear('signup');
    return ok(session.establish(result.data));
  });

  router.handle(IPC.authPasswordReset, passwordResetInputSchema, async (input) => {
    const verificationToken = vault.get('reset');
    if (!verificationToken) return fail('VERIFICATION_TOKEN_INVALID', VERIFICATION_REQUIRED_MESSAGE);
    const result = await endpoints.resetPassword(
      passwordResetSchema.parse({ ...input, verificationToken }),
    );
    if (result.ok) vault.clear('reset');
    return result;
  });

  router.handle(IPC.authLogout, noPayloadSchema, async () => {
    await session.logout();
    ctx.panel.hide();
    return ok({ ok: true as const });
  });
}
