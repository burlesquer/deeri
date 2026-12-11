import { teamSearchQuerySchema, type TeamSummaryDto } from '@deeri/shared';
import { useReducer, useState, type FormEvent } from 'react';
import { teamLabel } from '../../../../common/team-info';
import { firstError } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import { TextField } from '../../../shared/ui/TextField';
import { maskedCodeLabel } from './team-choice';
import { INITIAL_TEAM_SEARCH, teamSearchReducer } from './team-search';
import './team.css';

const SEARCH_FALLBACK = '찾을 부서명이나 팀명을 입력해 주세요.';
const FIRST_PAGE = 1;

interface ResultRowProps {
  team: TeamSummaryDto;
  picked: boolean;
  disabled: boolean;
  joining: boolean;
  onPick: (id: string) => void;
  onJoin: () => void;
}

function ResultRow({ team, picked, disabled, joining, onPick, onJoin }: ResultRowProps) {
  const label = teamLabel(team);
  return (
    <li className="team-result-row" data-picked={picked || undefined}>
      <button
        type="button"
        className="team-result"
        aria-pressed={picked}
        disabled={disabled}
        onClick={() => onPick(team.id)}
      >
        {/* 부서명 · 팀명. 길면 줄여 보여 주고, 전체는 마우스를 올리면 보인다. */}
        <span className="team-result-name" title={label}>
          {label}
        </span>
        <span className="team-result-meta">{team.memberCount}명</span>
        {/* 팀 코드는 팀원만 볼 수 있다: 서버가 가려서 준 값을 그대로 보여 준다. */}
        <span className="team-result-code" role="img" aria-label={maskedCodeLabel(team.maskedCode)}>
          {team.maskedCode}
        </span>
      </button>
      {/* 고른 줄 안에서 바로 요청해, 버튼 때문에 화면이 한 줄 더 길어지지 않게 한다. */}
      {picked && (
        <Button size="small" className="team-result-join" busy={joining} busyLabel="보내는 중" onClick={onJoin}>
          가입 요청 보내기
        </Button>
      )}
    </li>
  );
}

/**
 * 팀을 부서명이나 팀명으로만 찾아(코드로는 찾지 않는다) 한 쪽씩 보여 주고, 고른 팀에 가입을 요청한다.
 * 요청이 받아들여지면 메인 프로세스가 내 정보를 방송해 화면이 대기 상태로 바뀐다.
 */
export function TeamFinder() {
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [search, dispatch] = useReducer(teamSearchReducer, INITIAL_TEAM_SEARCH);
  const loading = useRequest();
  const joining = useRequest();
  const busy = loading.busy || joining.busy;
  const { result } = search;

  const load = async (query: string, page: number): Promise<void> => {
    joining.clearError();
    const found = await loading.run(() => window.deeri.team.search({ q: query, page }));
    if (found) dispatch({ type: 'loaded', query, result: found });
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const query = input.trim();
    const invalid = firstError(teamSearchQuerySchema, { q: query, page: FIRST_PAGE }, SEARCH_FALLBACK);
    setInputError(invalid);
    // 새로 찾으면 언제나 첫 쪽부터 본다.
    if (!invalid) void load(query, FIRST_PAGE);
  };

  return (
    <div className="stack">
      <form className="stack stack-tight" onSubmit={submit} noValidate>
        <TextField
          label="부서명 또는 팀명"
          placeholder="부서명이나 팀명의 일부로 찾습니다"
          value={input}
          onChange={setInput}
          error={inputError}
          disabled={busy}
          autoFocus
          addon={
            <Button type="submit" busy={loading.busy} busyLabel="찾는 중" disabled={joining.busy}>
              검색
            </Button>
          }
        />
        <ErrorNotice error={loading.error} />
      </form>
      {result && result.total === 0 && <Notice>찾은 팀이 없습니다.</Notice>}
      {result && result.total > 0 && (
        <section className="team-list" aria-label="검색 결과">
          <ListHead title={`검색 결과 ${result.total}개`} live>
            <Pager
              page={result.page}
              pageCount={result.pageCount}
              onChange={(page) => {
                if (search.query !== null) void load(search.query, page);
              }}
              label="검색 결과"
              disabled={busy}
            />
          </ListHead>
          {/* 여러 쪽이면 마지막 쪽에 팀이 적어도 목록 높이를 한 쪽 분량으로 유지한다. */}
          <ul className="team-results" data-paged={result.pageCount > 1 || undefined}>
            {result.items.map((team) => (
              <ResultRow
                key={team.id}
                team={team}
                picked={team.id === search.pickedId}
                disabled={busy}
                joining={joining.busy}
                onPick={(id) => dispatch({ type: 'pick', id })}
                onJoin={() => void joining.run(() => window.deeri.team.join({ teamId: team.id }))}
              />
            ))}
          </ul>
        </section>
      )}
      <ErrorNotice error={joining.error} />
    </div>
  );
}
