import type { CollectedItem } from '@deeri/shared';
import ExcelJS from 'exceljs';
import { PNG } from 'pngjs';
import { SlackApiError } from '../../src/features/verification/sender.js';
import type {
  SlackTestMessage,
  SlackTokenCheck,
  SlackTokenVerifier,
} from '../../src/features/welfare/slackVerifier.js';

/** 단색 PNG. 캡처 대신 쓴다. */
export function solidPng(width = 60, height = 40, gray = 255): Buffer {
  const image = new PNG({ width, height });
  image.data.fill(gray);
  for (let offset = 3; offset < image.data.length; offset += 4) image.data[offset] = 255;
  return PNG.sync.write(image);
}

/** 내용 없이 머리글만 PNG인 것. 크기 한도 검사에 쓴다(이 크기의 이미지를 실제로 만들지 않는다). */
export function pngHeaderOnly(width: number, height: number): Buffer {
  const real = solidPng(1, 1);
  const forged = Buffer.from(real);
  forged.writeUInt32BE(width, 16);
  forged.writeUInt32BE(height, 20);
  return forged;
}

/** 슬랙 대신: 토큰 확인 결과를 정해 두고, 팀 토큰으로 보낸 DM을 토큰과 함께 기록한다. */
export class FakeSlack implements SlackTokenVerifier {
  check: SlackTokenCheck = { ok: true, botName: 'welfare-bot', workspace: '픽셀 워크스페이스' };
  readonly verified: { token: string; testMessage: SlackTestMessage }[] = [];
  /** 팀 토큰으로 보낸 DM */
  readonly sent: { token: string; slackId: string; text: string }[] = [];
  /** 팀 토큰으로 보낼 때 슬랙이 돌려줄 오류 이름 (예: 'token_revoked'). null이면 성공 */
  sendError: string | null = null;

  async verify(token: string, testMessage: SlackTestMessage): Promise<SlackTokenCheck> {
    this.verified.push({ token, testMessage });
    return this.check;
  }

  senderFor(token: string) {
    return {
      notify: async (slackId: string, text: string): Promise<void> => {
        if (this.sendError) throw new SlackApiError('chat.postMessage', this.sendError);
        this.sent.push({ token, slackId, text });
      },
    };
  }
}

export function item(
  approvalNo: string,
  date: string,
  amount: number,
  merchant = '가게',
  category: string | null = null,
): CollectedItem {
  return { approvalNo, date, merchant, amount, category };
}

/** 장부 엑셀(바이트)을 ExcelJS로 다시 읽는다. */
export async function readWorkbook(bytes: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(new Uint8Array(bytes).buffer);
  return workbook;
}
