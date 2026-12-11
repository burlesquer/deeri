import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const IN_MEMORY = ':memory:';

export function openDatabase(path: string): Db {
  if (path !== IN_MEMORY) {
    mkdirSync(dirname(resolve(path)), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== IN_MEMORY) {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  return db;
}

/**
 * 동기 작업 묶음을 하나의 트랜잭션으로 실행한다.
 * node:sqlite는 동기 API라서 fn 안에서 await를 쓰면 안 된다.
 */
export function inTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
