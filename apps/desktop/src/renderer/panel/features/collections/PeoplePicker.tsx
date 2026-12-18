import { WHY, whyProps } from '../../why';
import { useState, type CSSProperties } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { paginate } from '../../../shared/paginate';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Pager } from '../../../shared/ui/Pager';
import {
  filterOptions,
  filterPeople,
  isBlocked,
  isPicked,
  personState,
  pickAllLabel,
  type PeopleFilter,
  type Picks,
  type RequestPerson,
} from './request-people';

const PAGE_ROWS = 5;

export interface PeoplePickerProps {
  people: readonly RequestPerson[];
  picks: Picks;
  /** 열려 있는 취합에 더하는 요청인지 */
  ongoing: boolean;
  disabled: boolean;
  onPick: (userIds: readonly string[], picked: boolean) => void;
  /** 줄의 오른쪽 글을 바꾼다(자동 요청: 지금 캡처가 있는지). 생략하면 취합에서의 상태 */
  stateOf?: (person: RequestPerson) => string | null;
}

/** 서명을 요청할 사람 고르기. 「모두 선택」은 지금 거른 사람 모두(다른 쪽에 있는 사람까지)를 고른다. 거르기를 바꿔도 고른 것은 남는다. */
export function PeoplePicker({ people, picks, ongoing, disabled, onPick, stateOf }: PeoplePickerProps) {
  const [chosenFilter, setFilter] = useState<PeopleFilter>('all');
  const [page, setPage] = useState(1);
  const options = filterOptions(people, ongoing);
  // 보고 있던 칸이 그사이 없어졌으면(모두 캡처가 생겼다) 전체를 보여 준다.
  const filter = options.some(({ id }) => id === chosenFilter) ? chosenFilter : 'all';
  const shown = filterPeople(people, filter);
  const paged = paginate(shown, page, PAGE_ROWS);
  const askable = shown.filter((person) => !isBlocked(person));
  const count = askable.filter((person) => isPicked(person, picks, ongoing)).length;
  const isAll = askable.length > 0 && count === askable.length;
  const isPaged = paged.pageCount > 1 || options.length > 0;

  return (
    <section aria-label="서명을 요청할 사람">
      {options.length > 0 && (
        <div className="ask-filters" role="group" aria-label="상태로 거르기">
          {options.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === filter}
              onClick={() => {
                setFilter(id);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="list-head">
        {filter === 'noCapture' ? (
          <p className="welfare-small ask-none">
            <AlertMark label="확인해 주세요" />
            {`${shown.length}명에게는 요청할 수 없습니다`}
          </p>
        ) : (
          <label className="check-row ask-all">
            <input
              type="checkbox"
              checked={isAll}
              disabled={disabled}
              {...whyProps(!disabled && askable.length === 0, WHY.nobodyToAsk)}
              onChange={() =>
                onPick(
                  askable.map(({ userId }) => userId),
                  !isAll,
                )
              }
            />
            <span className="welfare-small">{pickAllLabel(shown, count)}</span>
          </label>
        )}
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="서명을 요청할 사람" />
      </div>
      <ul className="ask-rows" data-paged={isPaged || undefined} style={{ '--page-rows': PAGE_ROWS } as CSSProperties}>
        {paged.items.map((person) => (
          <li key={person.userId}>
            <PersonRow person={person} picked={isPicked(person, picks, ongoing)} ongoing={ongoing} disabled={disabled} onPick={onPick} stateOf={stateOf} />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface PersonRowProps extends Pick<PeoplePickerProps, 'ongoing' | 'disabled' | 'onPick' | 'stateOf'> {
  person: RequestPerson;
  picked: boolean;
}

function PersonRow({ person, picked, ongoing, disabled, onPick, stateOf }: PersonRowProps) {
  const text = (
    <>
      <span className="ask-name" title={memberLabel(person)}>
        {memberLabel(person)}
      </span>
      <span className="welfare-small ask-state">{stateOf ? stateOf(person) : personState(person, ongoing)}</span>
    </>
  );
  if (isBlocked(person)) {
    return (
      <div className="check-row ask-blocked">
        <span className="welfare-small ask-cross" aria-hidden="true">
          X
        </span>
        {text}
      </div>
    );
  }
  return (
    <label className="check-row">
      <input type="checkbox" checked={picked} disabled={disabled} onChange={() => onPick([person.userId], !picked)} />
      {text}
    </label>
  );
}
