import { WHY, whyProps } from '../../why';
import { useState } from 'react';
import type { MailplugLine, MailplugPerson } from '../../../../common/mailplug';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { TextField } from '../../../shared/ui/TextField';
import { filterPeople, inRole, personLabel, roleFull, toggleRole, type LineRole } from './leave-view';

const FIRST_PAGE = 1;
const PEOPLE_ROWS = 6;
const QUERY_MAX = 20;
const ROLE_LABELS: Readonly<Record<LineRole, string>> = { approvers: '결재', references: '참조' };
const ROLES: readonly LineRole[] = ['approvers', 'references'];

interface LineBoxProps {
  line: MailplugLine;
  /** 주면 칩을 눌러 뺄 수 있다. */
  onRemove?: (person: MailplugPerson, role: LineRole) => void;
}

/** 결재선 두 줄: 결재(순서대로)와 참조 */
export function LineBox({ line, onRemove }: LineBoxProps) {
  const chip = (person: MailplugPerson, role: LineRole, index: number) => {
    const text = `${role === 'approvers' ? `${index + 1} ` : ''}${personLabel(person)}`;
    return onRemove ? (
      <button
        type="button"
        className="mp-chip"
        data-on={role === 'approvers' || undefined}
        aria-label={`${ROLE_LABELS[role]}에서 ${personLabel(person)} 빼기`}
        onClick={() => onRemove(person, role)}
      >
        {text} ✕
      </button>
    ) : (
      <span className="mp-chip" data-on={role === 'approvers' || undefined}>
        {text}
      </span>
    );
  };
  return (
    <div className="mp-line">
      {ROLES.map((role) => (
        <div className="mp-line-row" key={role}>
          <span className="mp-line-label">{ROLE_LABELS[role]}</span>
          <div className="mp-chips">
            {line[role].length === 0 && <span className="mp-small">없음</span>}
            {line[role].map((person, index) => (
              <span className="mp-chips" key={person.userid}>
                {role === 'approvers' && index > 0 && (
                  <span className="mp-small" aria-hidden="true">
                    →
                  </span>
                )}
                {chip(person, role, index)}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export interface LinePickerProps {
  line: MailplugLine;
  people: readonly MailplugPerson[];
  onChange: (line: MailplugLine) => void;
  onClose: () => void;
}

/** 결재선 고르기: 구성원을 찾아 결재나 참조로 넣는다. 한 사람을 두 자리에 다 넣을 수 있다. */
export function LinePicker({ line, people, onChange, onClose }: LinePickerProps) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(FIRST_PAGE);
  const found = filterPeople(people, query);
  const paged = paginate(found, page, PEOPLE_ROWS);
  // 고른 것은 바로 반영되므로 버려지는 입력이 없다. Esc가 패널이 아니라 이 화면을 닫게만 한다.
  useDiscardGuard({ dirty: false, onClose });

  return (
    <div className="stack stack-tight">
      <FormTitle title="결재선 고르기" level={2} />
      <LineBox line={line} onRemove={(person, role) => onChange(toggleRole(line, person, role))} />
      <TextField
        label="구성원 찾기"
        value={query}
        onChange={(value) => {
          setQuery(value);
          setPage(FIRST_PAGE);
        }}
        placeholder="이름, 직위, 소속으로 찾기"
        maxLength={QUERY_MAX}
        autoComplete="off"
      />
      <ListHead title={`구성원 ${found.length}명`} live>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="구성원" />
      </ListHead>
      <ul className="mp-rows" style={{ minHeight: PEOPLE_ROWS * 35 + 5 }}>
        {paged.items.map((person) => (
          <li className="mp-person" key={person.userid}>
            <span className="mp-row-main">{personLabel(person)}</span>
            <span className="mp-row-side">{person.department}</span>
            {ROLES.map((role) => {
              const on = inRole(line, person, role);
              return (
                <button
                  type="button"
                  className="mp-chip"
                  key={role}
                  data-on={on || undefined}
                  aria-pressed={on}
                  aria-label={`${personLabel(person)} ${ROLE_LABELS[role]}`}
                  {...whyProps(!on && roleFull(line, role), role === 'approvers' ? WHY.lineFull : WHY.referenceFull)}
                  onClick={() => onChange(toggleRole(line, person, role))}
                >
                  {ROLE_LABELS[role]}
                </button>
              );
            })}
          </li>
        ))}
        {paged.items.length === 0 && <li className="mp-person mp-small">찾는 구성원이 없습니다.</li>}
      </ul>
      <div className="verify-actions">
        <p className="verify-stored">결재는 고른 순서대로 올라갑니다</p>
        <Button variant="primary" onClick={onClose}>
          완료
        </Button>
      </div>
    </div>
  );
}
