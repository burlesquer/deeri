import fs from 'node:fs/promises';
import { basename, join } from 'node:path';
import { app, dialog } from 'electron';
import { logError } from '../log';
import type { PanelWindow } from '../windows/panel';

export interface SaveXlsxOptions {
  panel: PanelWindow;
  /** 저장 창의 제목 */
  title: string;
  /** 저장 창에 미리 넣어 둘 파일 이름. 이미 걸러 낸(sanitizeFileName) 이름이어야 한다. */
  fileName: string;
  base64: string;
  /** 쓰기에 실패했을 때 로그에 남길 이름 */
  logTag: string;
}

/** cancelled: 저장 창에서 취소했다 / failed: 고른 자리에 쓰지 못했다 */
export type SaveXlsxOutcome = { kind: 'saved'; fileName: string } | { kind: 'cancelled' } | { kind: 'failed' };

export const SAVE_FAILED_MESSAGE = '파일을 저장하지 못했습니다. 저장할 자리를 다시 골라 주세요.';

/**
 * 서버에서 받은 엑셀을 저장 창에서 고른 자리에 쓴다. 파일은 메인 프로세스만 쓰고, 렌더러는 파일에 닿지 않는다.
 * 저장 창은 패널이 떠 있으면 그 창에 붙는다.
 */
export async function saveXlsx({ panel, title, fileName, base64, logTag }: SaveXlsxOptions): Promise<SaveXlsxOutcome> {
  const options = {
    title,
    defaultPath: join(app.getPath('downloads'), fileName),
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  };
  const owner = panel.current();
  const choice =
    owner && !owner.isDestroyed() ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
  if (choice.canceled || !choice.filePath) return { kind: 'cancelled' };
  try {
    await fs.writeFile(choice.filePath, Buffer.from(base64, 'base64'));
  } catch (error) {
    logError(logTag, error);
    return { kind: 'failed' };
  }
  return { kind: 'saved', fileName: basename(choice.filePath) };
}
