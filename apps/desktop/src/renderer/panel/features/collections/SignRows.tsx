import type { Character } from '@deeri/shared';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import type { SignMark } from './collection-text';
import '../team/team.css';
import '../welfare/welfare.css';
import './collections.css';

const SPRITE_SCALE = 2;

export interface SignRow {
  userId: string;
  nickname: string;
  name: string | null;
  character: Character;
  meta: string;
  mark: SignMark | null;
  /** 느낌표를 읽어 줄 글. 기본은 서명하지 않음 */
  alertLabel?: string;
  /** 눌러도 열 것이 없는 줄이면 false. 기본은 열린다 */
  openable?: boolean;
}

export interface SignRowsProps {
  title: string;
  rows: readonly SignRow[];
  pageRows: number;
  /** 나 */
  userId: string;
  /** 줄을 누르면 여는 것의 이름(화면 낭독기)과 여는 일. 볼 것이 없는 목록이면 생략 */
  open?: { label: string; onOpen: (userId: string) => void };
  /** 목록 아래 오른쪽에 놓을 것(엑셀·정리 버튼) */
  foot?: ReactNode;
}

function RowBody({ row, isMe }: { row: SignRow; isMe: boolean }) {
  const label = memberLabel(row);
  return (
    <>
      <CharacterSprite character={row.character} scale={SPRITE_SCALE} blink={false} />
      <span className="member-info">
        <span className="member-name">
          <span className="member-nick" title={label}>
            {label}
          </span>
          {isMe && <span className="member-me">나</span>}
        </span>
        <span className="member-meta">
          <span title={row.meta}>{row.meta}</span>
        </span>
      </span>
      {row.mark === 'ok' && (
        <span className="capture-mark" aria-hidden="true">
          OK
        </span>
      )}
      {row.mark === 'alert' && <AlertMark label={row.alertLabel ?? '서명하지 않음'} />}
    </>
  );
}

/** 팀원과 서명 상태 목록. 서명했으면 OK, 아니면 느낌표가 붙는다. */
export function SignRows({ title, rows, pageRows, userId, open, foot }: SignRowsProps) {
  const [page, setPage] = useState(1);
  const paged = paginate(rows, page, pageRows);
  return (
    <section className="team-list" aria-label="팀원">
      <ListHead title={title}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="팀원" />
      </ListHead>
      {rows.length > 0 && (
        <ul className="member-list" data-paged={paged.pageCount > 1 || undefined} style={{ '--page-rows': pageRows } as CSSProperties}>
          {paged.items.map((row) => (
            <li className="member-item" key={row.userId}>
              {open && row.openable !== false ? (
                <button type="button" className="member member-open" aria-haspopup="dialog" onClick={() => open.onOpen(row.userId)}>
                  <RowBody row={row} isMe={row.userId === userId} />
                  <span className="visually-hidden">{open.label}</span>
                </button>
              ) : (
                <div className="member">
                  <RowBody row={row} isMe={row.userId === userId} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {foot && <div className="sign-rows-foot">{foot}</div>}
    </section>
  );
}
