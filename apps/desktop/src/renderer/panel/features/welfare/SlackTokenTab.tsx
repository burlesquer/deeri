import { WELFARE_LIMITS, type WelfareSlackDto, type WelfareSlackTokenRequest } from '@deeri/shared';
import { useCallback, useState, type FormEvent } from 'react';
import type { Result } from '../../../../common/result';
import type { LoadState } from '../../../shared/hooks/useLoad';
import { usePanelHidden } from '../../../shared/hooks/usePanelVisibility';
import type { RequestState } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { CancelButton } from '../../../shared/ui/CancelButton';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import { kstDate } from './dates';
import { validateSlackToken } from './forms';
import { SLACK_CLEARED_NOTICE, SLACK_TEST_DM_NOTICE, SLACK_VERIFY_NOTE, slackModeLabel } from './labels';
import { InfoRows, LoadGuard } from './parts';
import type { SlackCopy } from './slack-copy';
import './welfare-manage.css';

/** 토큰을 어디에 저장하는지. 복리후생비와 팀 자산이 같은 화면을 쓰고 저장만 따로 한다. */
export interface SlackTokenSource {
  save(input: WelfareSlackTokenRequest): Promise<Result<WelfareSlackDto>>;
  clear(): Promise<Result<WelfareSlackDto>>;
}

export interface SlackTokenTabProps {
  /** 지금 설정을 불러온 상태 (기능마다 자기 관문을 거친 useLoad로 불러온다) */
  slack: LoadState<WelfareSlackDto>;
  source: SlackTokenSource;
  copy: SlackCopy;
  /** 저장·삭제 요청에 쓸 훅. 권한 오류를 알맞은 화면으로 돌려보내는 일은 이쪽이 맡는다. */
  useSlackRequest: () => RequestState;
}

type ChannelProps = Pick<SlackTokenTabProps, 'source' | 'copy' | 'useSlackRequest'>;

interface SlackTokenFormProps extends Pick<ChannelProps, 'source' | 'useSlackRequest'> {
  onSaved: (slack: WelfareSlackDto) => void;
  /** 토큰 입력을 그만둔다. */
  onCancel: () => void;
  onHidden: () => void;
}

/**
 * 팀 봇 토큰 입력. "팀 봇 등록"이나 "재인증"을 눌렀을 때만 나온다. 「취소」로 그만둔다.
 * 토큰은 이 폼의 상태에만 있고, 보내는 순간 지운다. 닫거나 패널을 닫으면 폼째 사라진다.
 */
function SlackTokenForm({ source, useSlackRequest, onSaved, onCancel, onHidden }: SlackTokenFormProps) {
  const [token, setToken] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const saving = useSlackRequest();
  usePanelHidden(onHidden);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const checked = validateSlackToken(token);
    // 보내든 못 보내든 토큰은 화면 상태에 남기지 않는다.
    setToken('');
    if (!checked.ok) return setFieldError(checked.message);
    setFieldError(null);
    // 실패하면(WELFARE_SLACK_TOKEN_INVALID 등) 서버의 설명을 보여 주고 폼을 연 채로 둔다. 이전 설정은 그대로다.
    const saved = await saving.run(() => source.save(checked.data));
    if (saved) onSaved(saved);
  };

  return (
    <form className="stack stack-tight" onSubmit={(event) => void save(event)} noValidate>
      <TextField
        label="팀 봇 토큰"
        type="password"
        value={token}
        onChange={setToken}
        error={fieldError}
        placeholder="xoxb-…"
        maxLength={WELFARE_LIMITS.slackBotTokenMax}
        autoComplete="off"
        disabled={saving.busy}
        autoFocus
      />
      <p className="welfare-small">{SLACK_VERIFY_NOTE}</p>
      <ErrorNotice error={saving.error} />
      <div className="row row-end">
        <CancelButton size="small" dirty={token !== ''} busy={saving.busy} onCancel={onCancel} />
        <Button type="submit" size="small" variant="primary" busy={saving.busy} busyLabel="슬랙 확인 중">
          인증 후 저장
        </Button>
      </div>
    </form>
  );
}

interface SlackChannelProps extends ChannelProps {
  slack: WelfareSlackDto;
  onChange: (slack: WelfareSlackDto) => void;
}

/** 채널 하나(슬랙): 평소에는 지금 쓰는 봇만 보이고, 토큰 입력칸은 등록·재인증을 누른 뒤에만 나온다. */
function SlackChannel({ slack, onChange, source, copy, useSlackRequest }: SlackChannelProps) {
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const clearing = useSlackRequest();
  const custom = slack.mode === 'custom' ? slack.custom : null;
  const failed = Boolean(custom?.lastError);

  const startEditing = (): void => {
    setDone(null);
    setEditing(true);
  };
  const stopEditing = useCallback(() => {
    setEditing(false);
  }, []);

  const saved = (next: WelfareSlackDto): void => {
    setEditing(false);
    onChange(next);
    setDone(SLACK_TEST_DM_NOTICE);
  };

  const clear = async (): Promise<void> => {
    const cleared = await clearing.run(() => source.clear());
    if (!cleared) return;
    setConfirming(false);
    onChange(cleared);
    setDone(SLACK_CLEARED_NOTICE);
  };

  const closeConfirm = (): void => {
    clearing.clearError();
    setConfirming(false);
  };

  return (
    <li className="welfare-card channel">
      <h3 className="channel-title">
        슬랙
        <span className="channel-title-side" data-editing={editing || undefined}>
          <span className="channel-mode">{slackModeLabel(slack)}</span>
        </span>
      </h3>
      {custom && (
        <InfoRows
          rows={[
            { label: '봇', value: custom.botName },
            { label: '워크스페이스', value: custom.workspace },
            { label: '토큰', value: custom.tokenMasked },
            { label: '인증한 날', value: kstDate(custom.verifiedAt) },
          ]}
        />
      )}
      {custom?.lastError && <Notice tone="error">{copy.errorWarning(custom.lastError)}</Notice>}
      {editing ? (
        <SlackTokenForm
          source={source}
          useSlackRequest={useSlackRequest}
          onSaved={saved}
          onCancel={stopEditing}
          onHidden={stopEditing}
        />
      ) : (
        <>
          {!custom && <p className="welfare-small">{copy.defaultBotNote}</p>}
          {done && <Notice>{done}</Notice>}
          <div className="row row-end">
            {custom && (
              <Button size="small" onClick={() => setConfirming(true)}>
                기본 봇으로 되돌리기
              </Button>
            )}
            <Button size="small" variant={!custom || failed ? 'primary' : 'default'} onClick={startEditing}>
              {custom ? '재인증' : '팀 봇 등록'}
            </Button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={confirming}
        title="기본 봇으로 되돌리기"
        message={copy.clearConfirm}
        confirmLabel="되돌리기"
        busy={clearing.busy}
        error={clearing.error?.message}
        onConfirm={() => void clear()}
        onCancel={closeConfirm}
      />
    </li>
  );
}

/**
 * 토큰 관리: 알림을 보내는 채널의 목록. 지금은 슬랙 하나뿐이다.
 * 복리후생비(알림)와 팀 자산(취합 알림)이 함께 쓴다: 어디에 저장하는지(source)와 문구(copy)만 다르다.
 */
export function SlackTokenTab({ slack, source, copy, useSlackRequest }: SlackTokenTabProps) {
  const { data, loading, error, reload, setData } = slack;

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <ul className="channel-list" aria-label={copy.listLabel}>
          <SlackChannel slack={data} onChange={setData} source={source} copy={copy} useSlackRequest={useSlackRequest} />
        </ul>
      )}
    </LoadGuard>
  );
}
