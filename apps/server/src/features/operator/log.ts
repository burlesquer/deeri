import type { Db } from '../../db/connection.js';

export type OperatorAction =
  | 'notice.create'
  | 'notice.update'
  | 'notice.withdraw'
  | 'notice.delete'
  | 'feedback.reply'
  | 'feedback.message-delete'
  | 'feedback.delete';

/** 운영자가 자료를 바꾼 기록. 뒤에 덧붙이기만 한다. */
export interface OperatorLog {
  append(action: OperatorAction, targetId: string, at: number): void;
}

export function createOperatorLog(db: Db): OperatorLog {
  return {
    append: (action, targetId, at) => {
      db.prepare('INSERT INTO operator_log (action, target_id, at) VALUES (?, ?, ?)').run(action, targetId, at);
    },
  };
}
