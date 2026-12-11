import { z } from 'zod';
import { DEFAULT_MENU_PREFS, menuPrefsSchema, type MenuPrefs } from '../common/menu-prefs';
import { logError } from './log';

/** 이 PC를 쓴 계정 수의 상한. 넘으면 새 계정의 것은 저장하지 않는다(파일이 끝없이 커지지 않게). */
const ACCOUNT_LIMIT = 200;
const USER_ID_MAX_LENGTH = 100;
const fileSchema = z.record(z.string(), z.unknown());
const TEMP_SUFFIX = '.tmp';

type PrefsByUser = ReadonlyMap<string, MenuPrefs>;

export interface MenuPrefsFileSystem {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding: 'utf8'): void;
  renameSync(from: string, to: string): void;
}

export interface MenuPrefsStore {
  /** 저장한 적이 없거나 파일을 읽을 수 없으면 기본값 */
  load(userId: string): MenuPrefs;
  /** 저장했으면 true */
  save(userId: string, prefs: MenuPrefs): boolean;
  /** 탈퇴한 계정의 설정을 지운다. */
  forget(userId: string): void;
}

const isUserId = (id: string): boolean => id.length > 0 && id.length <= USER_ID_MAX_LENGTH;

/** 메뉴 개인화를 userData 아래 JSON 파일 하나에 계정별로 기억한다. 서버로는 보내지 않는다. */
export function createMenuPrefsStore(fs: MenuPrefsFileSystem, filePath: string): MenuPrefsStore {
  /** 계정 하나의 값이 깨져 있어도 그 계정만 버린다: 다른 계정의 설정까지 잃지 않는다. */
  const read = (): PrefsByUser => {
    if (!fs.existsSync(filePath)) return new Map();
    try {
      const file = fileSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      if (!file.success) return new Map();
      const entries = Object.entries(file.data).flatMap(([id, value]): [string, MenuPrefs][] => {
        const prefs = menuPrefsSchema.safeParse(value);
        return isUserId(id) && prefs.success ? [[id, prefs.data]] : [];
      });
      return new Map(entries);
    } catch (error) {
      logError('menu-prefs-store', error);
      return new Map();
    }
  };

  /** 쓰다가 꺼져도 반쯤 쓰인 파일이 남지 않도록, 옆에 다 쓴 뒤에 바꿔 끼운다. */
  const write = (prefs: PrefsByUser): boolean => {
    try {
      fs.writeFileSync(filePath + TEMP_SUFFIX, JSON.stringify(Object.fromEntries(prefs)), 'utf8');
      fs.renameSync(filePath + TEMP_SUFFIX, filePath);
      return true;
    } catch (error) {
      logError('menu-prefs-store', error);
      return false;
    }
  };

  return {
    load(userId) {
      return read().get(userId) ?? DEFAULT_MENU_PREFS;
    },
    save(userId, prefs) {
      const checked = menuPrefsSchema.safeParse(prefs);
      if (!isUserId(userId) || !checked.success) return false;
      const saved = read();
      if (!saved.has(userId) && saved.size >= ACCOUNT_LIMIT) return false;
      return write(new Map([...saved, [userId, checked.data]]));
    },
    forget(userId) {
      const saved = read();
      if (!saved.has(userId)) return;
      write(new Map([...saved].filter(([id]) => id !== userId)));
    },
  };
}
