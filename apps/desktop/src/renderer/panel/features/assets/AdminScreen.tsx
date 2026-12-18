import { WHY } from '../../why';
import { ASSET_LIMITS, type AssetOptionsDto } from '@deeri/shared';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import { AutoCollectionTab, type AutoCollectionCopy } from '../collections/AutoCollectionTab';
import { LoadGuard } from '../welfare/parts';
import { ASSET_SLACK_COPY } from '../welfare/slack-copy';
import { SlackTokenTab, type SlackTokenSource } from '../welfare/SlackTokenTab';
import { useAssetsLoad, useAssetsRequest } from './assets-context';
import { OPTION_ROWS } from './assets-layout';
import { addOption, canRemoveOption, removeOption } from './option-lists';
import '../welfare/welfare.css';
import './assets.css';

const KEEP_NOTE = '항목을 지워도 이미 적은 자산은 그대로입니다.';

type OptionKind = keyof AssetOptionsDto;

interface OptionListProps {
  /** 목록 이름: 구분 / 용도 */
  noun: string;
  placeholder: string;
  items: readonly string[];
  busy: boolean;
  /** 새 목록을 저장한다. 저장됐으면 true */
  onSave: (list: readonly string[]) => Promise<boolean>;
}

/** 드롭다운 목록 하나: 줄마다 삭제, 아래에 새 항목 입력칸. 고칠 때마다 목록 전체를 저장한다. */
function OptionList({ noun, placeholder, items, busy, onSave }: OptionListProps) {
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  /** 삭제해도 되는지 묻고 있는 항목 */
  const [removing, setRemoving] = useState<string | null>(null);
  const paged = paginate(items, page, OPTION_ROWS);

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const edit = addOption(items, draft);
    setMessage(edit.ok ? null : edit.message);
    if (!edit.ok || !(await onSave(edit.list))) return;
    setDraft('');
    // 새 항목은 맨 끝에 붙는다: 마지막 쪽으로 간다.
    setPage(Number.MAX_SAFE_INTEGER);
  };

  const remove = async (label: string): Promise<void> => {
    const edit = removeOption(items, label);
    setMessage(edit.ok ? null : edit.message);
    if (edit.ok) await onSave(edit.list);
    setRemoving(null);
  };

  const removable = canRemoveOption(items);

  return (
    <section className="welfare-list" aria-label={noun}>
      <ListHead title={`${noun} ${items.length}개`}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label={noun} disabled={busy} />
      </ListHead>
      <ul
        className="tx-list"
        data-paged={paged.pageCount > 1 || undefined}
        style={{ '--page-rows': OPTION_ROWS } as CSSProperties}
      >
        {paged.items.map((item) => (
          <li className="tx" key={item}>
            <span className="tx-merchant" title={item}>
              {item}
            </span>
            <Button
              variant="link"
              className="assets-option-remove"
              aria-label={`${noun} ${item} 삭제`}
              disabled={busy || !removable}
              why={busy ? undefined : WHY.optionLast}
              onClick={() => setRemoving(item)}
            >
              삭제
            </Button>
          </li>
        ))}
      </ul>
      <form className="assets-option-add" onSubmit={(event) => void add(event)} noValidate>
        <input
          className="field-input assets-option-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={placeholder}
          aria-label={`새 ${noun}`}
          aria-invalid={message ? true : undefined}
          maxLength={ASSET_LIMITS.optionLabelMax}
          disabled={busy}
          spellCheck={false}
        />
        <Button type="submit" size="small" disabled={busy}>
          추가
        </Button>
      </form>
      {message && (
        <p className="field-error" role="alert">
          {message}
        </p>
      )}
      <ConfirmDialog
        open={removing !== null}
        title={`${noun} 삭제`}
        message={removing ? `「${removing}」 항목을 삭제할까요? 이미 적어 둔 자산의 값은 그대로 남습니다.` : undefined}
        confirmLabel="삭제"
        busy={busy && removing !== null}
        onConfirm={() => removing && void remove(removing)}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}

const LISTS: readonly { kind: OptionKind; noun: string; placeholder: string }[] = [
  { kind: 'categories', noun: '구분', placeholder: '예: 태블릿' },
  { kind: 'purposes', noun: '용도', placeholder: '예: 교육용' },
];

const SLACK_SOURCE: SlackTokenSource = {
  save: (input) => window.deeri.assets.setSlackToken(input),
  clear: () => window.deeri.assets.clearSlackToken(),
};

/** 항목 관리: 자산 폼의 구분·용도 드롭다운 항목 */
function OptionsTab() {
  const { data, loading, error, reload, setData } = useAssetsLoad(() => window.deeri.assets.options());
  const saving = useAssetsRequest();

  const save = (current: AssetOptionsDto, kind: OptionKind) => async (list: readonly string[]): Promise<boolean> => {
    const updated = await saving.run(() => window.deeri.assets.setOptions({ ...current, [kind]: [...list] }));
    if (updated) setData(updated);
    return updated !== null;
  };

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <>
          {LISTS.map(({ kind, noun, placeholder }) => (
            <OptionList
              key={kind}
              noun={noun}
              placeholder={placeholder}
              items={data[kind]}
              busy={saving.busy}
              onSave={save(data, kind)}
            />
          ))}
          <ErrorNotice error={saving.error} />
          <p className="welfare-small">{KEEP_NOTE}</p>
        </>
      )}
    </LoadGuard>
  );
}

/** 토큰 관리: 취합 알림을 보내는 슬랙 봇. 복후비의 토큰 관리와 같은 카드를 쓰고, 토큰은 따로 저장된다. */
function TokenTab() {
  const slack = useAssetsLoad(() => window.deeri.assets.slack());
  return <SlackTokenTab slack={slack} source={SLACK_SOURCE} copy={ASSET_SLACK_COPY} useSlackRequest={useAssetsRequest} />;
}

const AUTO_COPY: AutoCollectionCopy = { description: '정한 때마다 자산 취합을 요청합니다.' };

/** 취합: 정한 때마다 자동으로 요청한다. */
function CollectTab() {
  const auto = useAssetsLoad(() => window.deeri.assets.autoCollection());
  return (
    <AutoCollectionTab
      auto={auto}
      save={(input) => window.deeri.assets.saveAutoCollection(input)}
      copy={AUTO_COPY}
      useAutoRequest={useAssetsRequest}
    />
  );
}

type AdminTab = 'options' | 'collect' | 'token';

const TABS: readonly TabItem<AdminTab>[] = [
  { id: 'options', label: '항목 관리' },
  { id: 'collect', label: '취합' },
  { id: 'token', label: '토큰 관리' },
];

/** 관리자 설정 (자산 관리자): 항목 관리 / 취합 / 토큰 관리. 복후비의 관리자 설정과 같은 탭 구성이다. */
export function AdminScreen() {
  const [tab, setTab] = useState<AdminTab>('options');
  return (
    <div className="stack stack-tight">
      <Tabs label="관리자 설정" tabs={TABS} value={tab} onChange={setTab} columns={3} />
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {tab === 'options' && <OptionsTab />}
        {tab === 'collect' && <CollectTab />}
        {tab === 'token' && <TokenTab />}
      </div>
    </div>
  );
}
