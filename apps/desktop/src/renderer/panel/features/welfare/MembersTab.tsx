import { WHY } from '../../why';
import type { WelfareAdminMemberDto, WelfareAdminMembersDto } from '@deeri/shared';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { NETWORK_ERROR_MESSAGE, type ClientError } from '../../../../common/result';
import { useRequest } from '../../../shared/hooks/useRequest';
import { paginate } from '../../../shared/paginate';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import {
  ADMIN_MEMBERS_PAGE_SIZE,
  ZERO_BALANCES_CONFIRM,
  ZERO_BALANCES_DETAILS,
  ZERO_BALANCES_LABEL,
  ZERO_BALANCES_TITLE,
  canZeroBalances,
  memberVerifyLabel,
  needsPrevBalance,
} from './labels';
import { SIGNED_AMOUNT_INVALID_MESSAGE, amountInputText, parseSignedAmount } from './money';
import { LoadGuard } from './parts';
import { useWelfare, useWelfareLoad } from './welfare-context';
// 닉네임 줄(.member-info 등)은 팀 관리의 팀원 줄과 같은 모양을 쓴다.
import '../team/team.css';

const SPRITE_SCALE = 2;
const FIRST_PAGE = 1;
const UNVERIFIED_HINT = '우리카드 인증을 마친 팀원에게만 입력할 수 있습니다.';
/** 입력칸에 마우스를 올리면 보이는 안내. 줄 높이가 고정이라 화면에 따로 적지 않는다. */
const OVERSPENT_HINT = '지난달에 초과해서 썼다면 -12,300처럼 음수로 입력합니다.';

interface MemberRowProps {
  member: WelfareAdminMemberDto;
  onSaved: (members: WelfareAdminMembersDto) => void;
  onError: (error: ClientError | null) => void;
}

function MemberRow({ member, onSaved, onError }: MemberRowProps) {
  const { reportError } = useWelfare();
  const [draft, setDraft] = useState(() => amountInputText(member.prevBalance));
  const saving = useRequest();
  // 지난달에 초과해서 쓴 팀원은 전월 잔액이 음수다: 맨 앞의 '-'를 받는다.
  const amount = parseSignedAmount(draft);
  const unchanged = amount !== null && amount === member.prevBalance;

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    // 꺼진 「저장」은 제출 버튼이 아니어서, 입력칸에서 Enter를 누르면 여기로 온다.
    if (!member.verified || unchanged) return;
    if (amount === null) return onError({ code: 'VALIDATION', message: SIGNED_AMOUNT_INVALID_MESSAGE });
    onError(null);
    const outcome: { error: ClientError } = { error: { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE } };
    const updated = await saving.run(async () => {
      const result = await window.deeri.welfare.setPrevBalance({ userId: member.userId, amount });
      if (!result.ok) outcome.error = result.error;
      return result;
    });
    if (updated) return onSaved(updated);
    // 줄 높이가 고정이라 오류는 목록 아래에 한 줄로 보여 준다.
    onError(outcome.error);
    // 여기서의 WELFARE_NOT_VERIFIED는 "그 팀원이 아직 인증하지 않았다"는 뜻이라 내 화면을 옮기지 않는다.
    if (outcome.error.code !== 'WELFARE_NOT_VERIFIED') reportError(outcome.error.code);
  };

  return (
    <li className="admin-member">
      <CharacterSprite character={member.character} scale={SPRITE_SCALE} blink={false} />
      <div className="member-info">
        <p className="member-name">
          <span className="member-nick" title={member.nickname}>
            {member.nickname}
          </span>
          {needsPrevBalance(member) && <AlertMark label="전월 잔액을 입력해야 합니다" />}
        </p>
        <p className="member-meta">{memberVerifyLabel(member)}</p>
      </div>
      <form className="admin-balance" onSubmit={(event) => void save(event)} noValidate>
        <input
          className="field-input admin-balance-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          // 숫자 자판(numeric)에는 '-'가 없을 수 있어 글자 자판을 그대로 둔다.
          inputMode="text"
          placeholder={member.verified ? '전월 잔액' : '인증 전'}
          aria-label={`${member.nickname}님의 전월 잔액(원)`}
          title={member.verified ? OVERSPENT_HINT : UNVERIFIED_HINT}
          disabled={!member.verified || saving.busy}
        />
        <Button type="submit" size="small" busy={saving.busy} busyLabel="저장" disabled={!member.verified || unchanged} why={member.verified ? WHY.unchanged : undefined}>
          저장
        </Button>
      </form>
    </li>
  );
}

interface ZeroBalancesProps {
  disabled: boolean;
  onDone: (members: WelfareAdminMembersDto) => void;
}

/** 인증한 팀원 모두의 전월 잔액을 0원으로 맞춘다. 넣어 둔 값을 덮어쓰므로 먼저 묻는다. */
function ZeroBalances({ disabled, onDone }: ZeroBalancesProps) {
  const { reportError } = useWelfare();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRequest();

  const close = (): void => {
    setOpen(false);
    setError(null);
  };
  const confirm = async (): Promise<void> => {
    setError(null);
    const outcome: { error: ClientError } = { error: { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE } };
    const updated = await request.run(async () => {
      const result = await window.deeri.welfare.zeroPrevBalances();
      if (!result.ok) outcome.error = result.error;
      return result;
    });
    if (!updated) {
      setError(outcome.error.message);
      reportError(outcome.error.code);
      return;
    }
    close();
    onDone(updated);
  };

  return (
    <>
      <Button size="small" disabled={disabled} why={WHY.noVerifiedMember} onClick={() => setOpen(true)}>
        {ZERO_BALANCES_LABEL}
      </Button>
      <ConfirmDialog
        open={open}
        title={ZERO_BALANCES_TITLE}
        confirmLabel={ZERO_BALANCES_CONFIRM}
        busy={request.busy}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={close}
      >
        <ul className="verify-details-list welfare-small">
          {ZERO_BALANCES_DETAILS.map((line) => (
            <li key={line}>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </>
  );
}

/** 팀원 관리: 인증 상태를 보고, 인증된 팀원의 전월 잔액을 한 사람씩 기입한다. */
export function MembersTab() {
  const [page, setPage] = useState(FIRST_PAGE);
  const [rowError, setRowError] = useState<ClientError | null>(null);
  const { data, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.adminMembers());
  const paged = paginate(data?.members ?? [], page, ADMIN_MEMBERS_PAGE_SIZE);

  const saved = (members: WelfareAdminMembersDto): void => {
    // 메인 프로세스가 복후비 메뉴도 새로 맞춘다: 내 전월 잔액을 넣었다면 사용내역과 알림이 바로 열린다.
    setData(members);
    setRowError(null);
  };

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <section className="welfare-list" aria-label="팀원">
          <ListHead title={`팀원 ${data.members.length}명`}>
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="팀원" />
          </ListHead>
          <ul
            className="admin-members"
            data-paged={paged.pageCount > 1 || undefined}
            style={{ '--page-rows': ADMIN_MEMBERS_PAGE_SIZE } as CSSProperties}
          >
            {paged.items.map((member) => (
              // 저장된 값이 바뀌면 입력칸도 새 값에서 다시 시작한다.
              <MemberRow
                key={`${member.userId}:${member.prevBalance ?? 'none'}:${member.verified}`}
                member={member}
                onSaved={saved}
                onError={setRowError}
              />
            ))}
          </ul>
          <ErrorNotice error={rowError} />
          <div className="admin-members-foot">
            <p className="welfare-small">{UNVERIFIED_HINT}</p>
            <ZeroBalances disabled={!canZeroBalances(data.members)} onDone={saved} />
          </div>
        </section>
      )}
    </LoadGuard>
  );
}
