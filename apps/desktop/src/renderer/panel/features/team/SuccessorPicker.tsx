import type { TeamMemberDto } from '@deeri/shared';
import { useState, type CSSProperties } from 'react';
import { paginate } from '../../../shared/paginate';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import './team.css';

const DEFAULT_PAGE_SIZE = 5;
const FIRST_PAGE = 1;

export interface SuccessorPickerProps {
  candidates: readonly TeamMemberDto[];
  /** 고른 팀원의 id */
  value: string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
  /** 한 쪽에 보여 줄 팀원 수 */
  pageSize?: number;
}

/** 관리자를 넘겨받을 팀원을 한 명 고른다. 팀 나가기와 회원 탈퇴가 함께 쓴다. */
export function SuccessorPicker({ candidates, value, onChange, disabled = false, pageSize = DEFAULT_PAGE_SIZE }: SuccessorPickerProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  const paged = paginate(candidates, page, pageSize);
  // 고른 사람이 다른 쪽에 있어도 누구인지 제목 줄에 보이게 한다.
  const chosen = candidates.find((member) => member.id === value) ?? null;

  return (
    <div className="team-list">
      <ListHead title={chosen ? `${chosen.nickname}님에게 넘깁니다.` : '넘겨받을 팀원을 고르세요.'} live>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="넘겨받을 팀원" disabled={disabled} />
      </ListHead>
      <fieldset
        className="successor-list"
        aria-label="넘겨받을 팀원"
        data-paged={paged.pageCount > 1 || undefined}
        style={{ '--page-rows': pageSize } as CSSProperties}
        disabled={disabled}
      >
        {paged.items.map((member) => (
          <label className="successor" key={member.id}>
            <input
              type="radio"
              name="successor"
              value={member.id}
              checked={value === member.id}
              onChange={() => onChange(member.id)}
            />
            <span className="successor-name">{member.nickname}</span>
            <span className="successor-meta">{member.slackId}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
