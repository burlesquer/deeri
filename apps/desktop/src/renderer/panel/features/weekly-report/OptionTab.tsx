import { useState, type CSSProperties, type ReactNode } from 'react';
import { paginate } from '../../../shared/paginate';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { TextField } from '../../../shared/ui/TextField';
import type { RequestState } from '../../../shared/hooks/useRequest';
import { checkName, moveItem, upsertItem } from './option-edits';

const OPTION_ROWS = 7;

export interface NamedOption {
  /** 새로 더하는 것은 null */
  id: string | null;
  name: string;
}

export interface OptionTabProps<T extends NamedOption> {
  /** 목록 이름과 이름칸의 이름: 프로젝트 / 프로젝트 이름 */
  noun: string;
  nameLabel: string;
  placeholder: string;
  addLabel: string;
  nameMax: number;
  /** 둘 수 있는 수. 없으면 제한이 없다. */
  itemsMax?: number;
  /** 하나도 없을 때의 안내 */
  emptyNote: string;
  items: readonly T[];
  /** 새 항목의 처음 값 */
  blank: T;
  /** 줄의 둘째 줄 */
  metaOf?: (item: T) => string;
  /** 목록 아래의 안내 */
  note: string;
  removeMessage: (item: T) => string;
  saving: RequestState;
  /** 새 목록을 저장한다. 저장됐으면 true */
  onSave: (items: readonly T[]) => Promise<boolean>;
  /** 추가·수정 창에서 이름 아래에 놓는 것 */
  extra?: (item: T, change: (patch: Partial<T>) => void) => ReactNode;
}

const GONE_MESSAGE = '그사이 목록이 바뀌었습니다. 닫고 다시 열어 주세요.';

/** 추가하거나 고치고 있는 항목. 창을 띄운 사이 목록을 새로 받아도 다른 줄을 고치지 않게, 순번이 아니라 id로 기억한다. null이면 새 항목 */
interface Draft<T> {
  id: string | null;
  item: T;
  message: string | null;
}

/** 순서가 있는 이름 목록 하나: 줄마다 위아래로 옮기기, 수정, 삭제. 고칠 때마다 목록 전체를 저장한다. */
export function OptionTab<T extends NamedOption>(props: OptionTabProps<T>) {
  const { noun, nameLabel, placeholder, addLabel, nameMax, itemsMax, emptyNote, items, blank, metaOf, note, saving } = props;
  const { removeMessage, onSave, extra } = props;
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<Draft<T> | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const paged = paginate(items, page, OPTION_ROWS);
  const offset = (paged.page - 1) * OPTION_ROWS;
  const { busy } = saving;
  // 지우려던 항목이 그사이 없어졌으면 확인 창도 닫힌다.
  const target = removing === null ? undefined : items.find((item) => item.id === removing);
  const dialogOpen = draft !== null || target !== undefined;

  const indexOf = (id: string): number => items.findIndex((item) => item.id === id);

  const open = (item: T): void => {
    saving.clearError();
    setDraft({ id: item.id, item, message: null });
  };
  const change = (patch: Partial<T>): void =>
    setDraft((current) => current && { ...current, item: { ...current.item, ...patch }, message: null });
  const closeDialogs = (): void => {
    saving.clearError();
    setDraft(null);
    setRemoving(null);
  };

  const save = async (): Promise<void> => {
    if (!draft) return;
    const index = draft.id === null ? null : indexOf(draft.id);
    if (index === -1) return setDraft({ ...draft, message: GONE_MESSAGE });
    const message = checkName(draft.item.name, items, index, { noun: nameLabel, max: nameMax });
    if (message) return setDraft({ ...draft, message });
    const item = { ...draft.item, name: draft.item.name.trim() };
    if (!(await onSave(upsertItem(items, index, item)))) return;
    // 새 항목은 맨 끝에 붙는다: 마지막 쪽으로 간다.
    if (index === null) setPage(Number.MAX_SAFE_INTEGER);
    setDraft(null);
  };
  const remove = async (): Promise<void> => {
    if (target && (await onSave(items.filter((item) => item.id !== target.id)))) setRemoving(null);
  };
  const move = async (index: number, step: -1 | 1): Promise<void> => {
    if (await onSave(moveItem(items, index, step))) setPage(Math.floor((index + step) / OPTION_ROWS) + 1);
  };

  return (
    <section className="welfare-list" aria-label={noun}>
      <ListHead title={`${noun} ${items.length}개`}>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label={noun} disabled={busy} />
      </ListHead>
      {items.length === 0 ? (
        <p className="weekly-empty welfare-small">{emptyNote}</p>
      ) : (
        <ul className="weekly-rows" data-paged={paged.pageCount > 1 || undefined} style={{ '--page-rows': OPTION_ROWS } as CSSProperties}>
          {paged.items.map((item, at) => {
            const index = offset + at;
            return (
              <li className="weekly-row" key={item.id ?? item.name}>
                <span className="weekly-row-text">
                  <span className="weekly-row-name">{item.name}</span>
                  {metaOf && <span className="weekly-row-meta">{metaOf(item)}</span>}
                </span>
                <span className="weekly-moves">
                  <button type="button" className="pager-btn" aria-label={`${item.name} 위로`} disabled={busy || index === 0} onClick={() => void move(index, -1)}>
                    <PixelIcon name="prev" scale={1} />
                  </button>
                  <button
                    type="button"
                    className="pager-btn"
                    aria-label={`${item.name} 아래로`}
                    disabled={busy || index === items.length - 1}
                    onClick={() => void move(index, 1)}
                  >
                    <PixelIcon name="next" scale={1} />
                  </button>
                </span>
                <Button size="small" aria-label={`${item.name} 수정`} disabled={busy} onClick={() => open(item)}>
                  수정
                </Button>
                <Button
                  size="small"
                  aria-label={`${item.name} 삭제`}
                  disabled={busy}
                  onClick={() => {
                    saving.clearError();
                    setRemoving(item.id);
                  }}
                >
                  삭제
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {!dialogOpen && <ErrorNotice error={saving.error} />}
      <p className="welfare-small">{note}</p>
      <div className="row row-end weekly-list-foot-end">
        <Button size="small" disabled={busy || (itemsMax !== undefined && items.length >= itemsMax)} onClick={() => open(blank)}>
          {addLabel}
        </Button>
      </div>
      <ConfirmDialog
        open={draft !== null}
        title={draft?.id === null ? addLabel : `${noun} 수정`}
        confirmLabel={draft?.id === null ? '추가' : '저장'}
        busy={busy && draft !== null}
        error={draft?.message ? null : saving.error?.message}
        onConfirm={() => void save()}
        onCancel={closeDialogs}
      >
        {draft && (
          <>
            <TextField
              label={nameLabel}
              value={draft.item.name}
              onChange={(name) => change({ name } as Partial<T>)}
              placeholder={placeholder}
              maxLength={nameMax}
              error={draft.message}
              disabled={busy}
            />
            {extra?.(draft.item, change)}
          </>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={target !== undefined}
        title={`${noun} 삭제`}
        message={target && removeMessage(target)}
        confirmLabel="삭제"
        busy={busy && target !== undefined}
        error={saving.error?.message}
        onConfirm={() => void remove()}
        onCancel={closeDialogs}
      />
    </section>
  );
}
