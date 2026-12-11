import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { PngSize } from './pngHeader.js';

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const TEMP_SUFFIX = '.tmp';

export interface StoredCapture {
  /** 캡처 폴더 기준 상대 경로 (항상 '/' 구분) */
  filePath: string;
  width: number;
  height: number;
}

/** 월 캡처 PNG 파일 보관소: <root>/<teamId>/<userId>/<YYYY-MM>.png */
export interface CaptureStore {
  /**
   * 같은 달의 파일이 있으면 덮어쓴다. PNG인지와 크기는 부른 쪽이 머리글로 이미 확인했다
   * (여기서 이미지를 풀면 큰 캡처 하나가 서버를 몇 초씩 멈춘다).
   */
  write(teamId: string, userId: string, month: string, png: Buffer, size: PngSize): StoredCapture;
  /** 파일이 없으면 null */
  read(filePath: string): Buffer | null;
  /** 임시 파일에 쓴 뒤 이름을 바꿔 원본을 대신한다. 바꾸고 나면 이전 내용은 남지 않는다. */
  replace(filePath: string, png: Buffer): void;
  remove(filePath: string): void;
  removeUser(teamId: string, userId: string): void;
  removeTeam(teamId: string): void;
}

function assertSafe(value: string, pattern: RegExp, what: string): void {
  if (!pattern.test(value)) throw new Error(`Unsafe ${what} for a capture path`);
}

export function createCaptureStore(rootDir: string): CaptureStore {
  const root = resolve(rootDir);

  /** 상대 경로를 절대 경로로 바꾼다. 캡처 폴더 밖을 가리키면 던진다. */
  const absolute = (filePath: string): string => {
    const target = resolve(root, filePath);
    const inside = relative(root, target);
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
      throw new Error('Capture path escapes the capture directory');
    }
    return target;
  };

  const userDir = (teamId: string, userId: string): string => {
    assertSafe(teamId, SAFE_ID, 'team id');
    assertSafe(userId, SAFE_ID, 'user id');
    return join(root, teamId, userId);
  };

  const writeAtomically = (target: string, content: Buffer): void => {
    mkdirSync(dirname(target), { recursive: true });
    const temp = `${target}${TEMP_SUFFIX}`;
    writeFileSync(temp, content, { mode: 0o600 });
    renameSync(temp, target);
  };

  return {
    write(teamId, userId, month, png, { width, height }) {
      assertSafe(month, MONTH, 'month');
      const target = join(userDir(teamId, userId), `${month}.png`);
      writeAtomically(target, png);
      return { filePath: relative(root, target).split(sep).join('/'), width, height };
    },

    read(filePath) {
      try {
        return readFileSync(absolute(filePath));
      } catch (error) {
        if (isMissingFile(error)) return null;
        throw error;
      }
    },

    replace(filePath, png) {
      writeAtomically(absolute(filePath), png);
    },

    remove(filePath) {
      rmSync(absolute(filePath), { force: true });
    },

    removeUser(teamId, userId) {
      rmSync(userDir(teamId, userId), { recursive: true, force: true });
    },

    removeTeam(teamId) {
      assertSafe(teamId, SAFE_ID, 'team id');
      rmSync(join(root, teamId), { recursive: true, force: true });
    },
  };
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
