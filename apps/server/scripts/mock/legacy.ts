/**
 * 예전 프로젝트(복리후생비)의 실제 자료를 읽어 목업을 그럴듯하게 만든다.
 *
 * 그 자료는 진짜다(사람 이름, 결제내역, 캡처). 그래서:
 *  - 읽은 값은 git에 올라가지 않는 목업 DB와 목업 캡처 폴더에만 들어간다. 로그에는 건수만 찍는다.
 *  - 사람 이름(폴더 이름)은 자료를 짝짓는 데만 쓰고 어디에도 넣지 않는다.
 *  - config.json(계정·비밀번호·카드번호)과 장부 엑셀은 열지 않는다. 여기서 읽는 것은
 *    state/<사람>/<YYYY-MM>.json 의 items(날짜·가맹점·금액·업종)와 captures/<사람>/<YYYY-MM>.png 뿐이다.
 *  - 승인번호·사업자번호·주소·전화번호는 읽어도 버린다.
 * 폴더나 파일이 없거나 모양이 다르면 그만큼은 건너뛰고, 목업은 지어낸 자료로 채워진다.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const MONTH_FILE = /^(\d{4}-(?:0[1-9]|1[0-2]))\.(json|png)$/;
const MERCHANT_MAX = 200;
const CATEGORY_MAX = 100;
const AMOUNT_MAX = 100_000_000;

export interface LegacyItem {
  /** 1~31 (달은 파일 이름이 정한다) */
  day: number;
  merchant: string;
  amount: number;
  category: string | null;
}

export interface LegacyPerson {
  /** 달(YYYY-MM)별 내역 */
  months: Map<string, LegacyItem[]>;
  /** 달(YYYY-MM)별 캡처 PNG 파일 경로 */
  captures: Map<string, string>;
}

const itemSchema = z.object({
  date: z.string().regex(/^\d{2}\.\d{2}$/),
  merchant: z.string().min(1),
  amount: z.number().int().positive().max(AMOUNT_MAX),
  category: z.string().optional(),
});
const monthFileSchema = z.object({ items: z.array(z.unknown()) });

const isDirectory = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

function subdirectories(dir: string): string[] {
  if (!isDirectory(dir)) return [];
  return readdirSync(dir).filter((name) => isDirectory(join(dir, name)));
}

/** 그 폴더 안의 `YYYY-MM.<ext>` 파일을 달 → 경로로 */
function monthFiles(dir: string, extension: 'json' | 'png'): Map<string, string> {
  const files = new Map<string, string>();
  if (!isDirectory(dir)) return files;
  for (const name of readdirSync(dir)) {
    const match = MONTH_FILE.exec(name);
    if (match?.[1] && match[2] === extension) files.set(match[1], join(dir, name));
  }
  return files;
}

function readItems(path: string): LegacyItem[] {
  try {
    const parsed = monthFileSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) return [];
    return parsed.data.items.flatMap((raw) => {
      const item = itemSchema.safeParse(raw);
      if (!item.success) return [];
      const category = item.data.category?.trim() ?? '';
      return [
        {
          day: Number(item.data.date.slice(3, 5)),
          merchant: item.data.merchant.trim().slice(0, MERCHANT_MAX),
          amount: item.data.amount,
          category: category === '' ? null : category.slice(0, CATEGORY_MAX),
        },
      ];
    });
  } catch {
    // 읽을 수 없거나 JSON이 아닌 파일은 없는 것으로 친다(목업은 지어낸 자료로 채워진다).
    return [];
  }
}

/** 예전 프로젝트 폴더에서 사람별 자료를 읽는다. 내역이 많은 사람부터. 폴더가 없으면 빈 배열. */
export function readLegacy(dir: string): LegacyPerson[] {
  const stateDir = join(dir, 'state');
  const people = subdirectories(stateDir).flatMap((person) => {
    const months = new Map<string, LegacyItem[]>();
    for (const [month, path] of monthFiles(join(stateDir, person), 'json')) {
      const items = readItems(path);
      if (items.length > 0) months.set(month, items);
    }
    if (months.size === 0) return [];
    return [{ months, captures: monthFiles(join(dir, 'captures', person), 'png') }];
  });
  const sizeOf = (person: LegacyPerson): number =>
    [...person.months.values()].reduce((sum, items) => sum + items.length, 0);
  return people.sort((a, b) => sizeOf(b) - sizeOf(a));
}

/** 자료가 있는 가장 최근 달. 없으면 null */
export function latestLegacyMonth(people: readonly LegacyPerson[]): string | null {
  const months = people.flatMap((person) => [...person.months.keys()]);
  return months.length === 0 ? null : months.reduce((latest, month) => (month > latest ? month : latest));
}
