import { attendeesFullWhy, whyProps } from '../../why';
import { useMemo, useState } from "react";
import { ASANA_LIMITS, type AsanaPerson } from "../../../../common/asana";
import { paginate } from "../../../shared/paginate";
import { ListHead } from "../../../shared/ui/ListHead";
import { Pager } from "../../../shared/ui/Pager";
import { TextField } from "../../../shared/ui/TextField";

export interface AttendeePickerProps {
  /** 고를 수 있는 사람들. 아직 못 받았으면 null */
  people: readonly AsanaPerson[] | null;
  selected: readonly AsanaPerson[];
  onChange: (selected: readonly AsanaPerson[]) => void;
  disabled: boolean;
  /** 목록에 한 번에 보여 줄 사람 수. 오류 안내가 떠 자리가 모자랄 때 줄인다. */
  rows?: number;
}

const PAGE_ROWS = 4;

/** 이름 찾기: 띄어쓰기와 대소문자를 가리지 않는다. */
export function filterPeople(
  people: readonly AsanaPerson[],
  query: string,
): readonly AsanaPerson[] {
  const needle = query.replace(/\s+/g, "").toLowerCase();
  if (!needle) return people;
  return people.filter((person) =>
    person.name.replace(/\s+/g, "").toLowerCase().includes(needle),
  );
}

/** 참석자 고르기: 고른 사람은 위에 꼬리표로, 목록은 이름으로 찾아 쪽으로 넘긴다. */
export function AttendeePicker({
  people,
  selected,
  onChange,
  disabled,
  rows = PAGE_ROWS,
}: AttendeePickerProps) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const found = useMemo(
    () => filterPeople(people ?? [], query),
    [people, query],
  );
  const shown = paginate(found, page, rows);
  const chosen = new Set(selected.map((person) => person.gid));
  const full = selected.length >= ASANA_LIMITS.attendeesMax;

  const toggle = (person: AsanaPerson): void =>
    onChange(
      chosen.has(person.gid)
        ? selected.filter((entry) => entry.gid !== person.gid)
        : [...selected, person],
    );

  return (
    <section className="stack stack-tight" aria-label="참석자">
      <ListHead title={`참석자 · ${selected.length}명 고름`} live>
        <Pager
          page={shown.page}
          pageCount={shown.pageCount}
          onChange={setPage}
          label="참석자"
          disabled={disabled}
        />
      </ListHead>
      {selected.length > 0 && (
        <ul className="asana-tags">
          {selected.map((person) => (
            <li key={person.gid}>
              <button
                type="button"
                className="asana-tag"
                disabled={disabled}
                onClick={() => toggle(person)}
              >
                {person.name} <span aria-hidden="true">✕</span>
                <span className="visually-hidden">빼기</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* 찾기 칸의 이름표는 화면에는 그리지 않는다(자리 표시 글이 같은 말을 한다). */}
      <div className="asana-people-search">
        <TextField
          label="참석자 찾기"
          placeholder="이름으로 찾기"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
          disabled={disabled}
        />
      </div>
      <ul
        className="asana-people"
        style={{ minHeight: `calc(${rows} * var(--asana-person-row))` }}
      >
        {people === null && (
          <li className="asana-people-empty">불러오는 중입니다.</li>
        )}
        {people !== null && found.length === 0 && (
          <li className="asana-people-empty">찾는 사람이 없습니다.</li>
        )}
        {shown.items.map((person) => {
          const on = chosen.has(person.gid);
          return (
            <li key={person.gid}>
              <button
                type="button"
                className="asana-person"
                role="checkbox"
                aria-checked={on}
                disabled={disabled}
                {...whyProps(!disabled && !on && full, attendeesFullWhy(ASANA_LIMITS.attendeesMax))}
                onClick={() => toggle(person)}
              >
                <span className="asana-person-box" aria-hidden="true" />
                {person.name}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
