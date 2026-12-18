import {
  loginIdCheckSchema,
  passwordResetSchema,
  type SignupRequest,
  type teamSearchQuerySchema,
  welfareMonthSchema,
  welfarePrevBalanceSchema,
  welfareSignSchema,
} from '@deeri/shared';
import { z } from 'zod';
import { PET_MENU_LEVEL_MAX_LENGTH } from './pet-pin';

/**
 * 렌더러가 보내는 요청 모양.
 * 슬랙 인증 토큰은 메인 프로세스만 보관하므로, 렌더러 쪽 입력에서는 빠져 있다.
 */
export type SignupInput = Omit<SignupRequest, 'verificationToken'>;

export const passwordResetInputSchema = passwordResetSchema.omit({ verificationToken: true });
export type PasswordResetInput = z.infer<typeof passwordResetInputSchema>;

/** 가입 중 아이디 중복 확인: 렌더러는 아이디만 보내고, 인증 토큰은 메인이 붙인다. */
export const loginIdCheckInputSchema = loginIdCheckSchema.omit({ verificationToken: true });
export type LoginIdCheckInput = z.infer<typeof loginIdCheckInputSchema>;

export interface LoginIdAvailability {
  available: boolean;
}

/** 인증 확인 결과. 토큰 자체는 렌더러로 내려가지 않는다. */
export interface VerificationConfirmed {
  expiresInSeconds: number;
}

/** 팀 찾기 요청: 팀 이름과 쪽 번호(1부터). 메인이 teamSearchQuerySchema로 검증한다. */
export type TeamSearchInput = z.output<typeof teamSearchQuerySchema>;

export const unknownRecordSchema = z.record(z.unknown());

export const interactiveSchema = z.boolean();

const CLIPBOARD_MAX_LENGTH = 200;
export const clipboardTextSchema = z.string().min(1).max(CLIPBOARD_MAX_LENGTH);

/** 패널이 알려 주는 내용 높이(CSS px). 실제 창 높이는 메인이 범위 안으로 맞춘다. */
const PANEL_HEIGHT_LIMIT = 10_000;
export const panelHeightSchema = z.number().finite().positive().max(PANEL_HEIGHT_LIMIT);

/** 펫 창이 끝났다고 알리는 전환의 번호 */
export const petSeqSchema = z.number().int().nonnegative();

/** 펼치려는 메뉴의 칩 개수. 자리 계산(common/pet-layout.ts)은 메뉴가 담을 수 있는 개수까지만 본다. */
const PET_MENU_CHIPS_LIMIT = 50;
export const petMenuChipsSchema = z.number().int().nonnegative().max(PET_MENU_CHIPS_LIMIT);

/** 고정한 메뉴가 보고 있는 단계의 이름(common/pet-pin.ts). 아는 단계인지는 펫 창이 읽을 때 가린다. */
export const petMenuLevelSchema = z.string().min(1).max(PET_MENU_LEVEL_MAX_LENGTH);

/** 넓은 화면을 쓰는 동안 패널을 넓고 높게 할지. 높이를 따로 정할 수 있다(실제 크기는 메인이 작업 영역 안으로 맞춘다). */
export const panelViewerSchema = z.union([
  z.boolean(),
  // narrow: 폭은 그대로 두고 높이만 맞춘다 (자산 확인서)
  z.object({ height: z.number().int().min(320).max(900), narrow: z.literal(true).optional() }),
]);
export type PanelViewerInput = z.infer<typeof panelViewerSchema>;

/** 월 캡처 서명: 어느 달인지와 획들. (서버에는 month가 쿼리로, 획이 본문으로 간다.) */
export const welfareSignInputSchema = welfareSignSchema.extend({ month: welfareMonthSchema });
export type WelfareSignInput = z.infer<typeof welfareSignInputSchema>;

/** 전월 잔액 기입: 어느 팀원인지와 금액 */
export const welfarePrevBalanceInputSchema = welfarePrevBalanceSchema.extend({ userId: z.string().min(1) });
export type WelfarePrevBalanceInput = z.infer<typeof welfarePrevBalanceInputSchema>;

/** 장부 엑셀 저장 결과. 저장 창에서 취소하면 saved가 false다. 파일은 메인 프로세스만 쓴다. */
export interface LedgerSaveResult {
  saved: boolean;
  /** 저장한 파일 이름(경로 없이). 취소했으면 null */
  fileName: string | null;
  /** 장부에 들어간 사람 수 (취소했으면 0) */
  includedCount: number;
  /** 인증은 됐지만 전월 잔액이 없어 장부에서 빠진 팀원의 닉네임 */
  excludedNicknames: readonly string[];
}

export const noPayloadSchema = z.undefined().or(z.null());
