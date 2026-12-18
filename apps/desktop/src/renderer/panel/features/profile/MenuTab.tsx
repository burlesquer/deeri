import { WHY } from '../../why';
import type { UserDto } from '@deeri/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_MENU_PREFS,
  isDefaultMenu,
  isMenuHidden,
  MENU_PREFS_SAVE_FAILED_MESSAGE,
  moveMenu,
  orderMenu,
  setMenuHidden,
  type MenuPrefs,
} from '../../../../common/menu-prefs';
import type { ClientError } from '../../../../common/result';
import { customMenuItems, fixedMenuItems } from '../../../pet/menu-items';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import '../../../shared/ui/controls.css';

const SMALL_ICON_SCALE = 2;
const SAVE_FAILED: ClientError = { code: 'INTERNAL', message: MENU_PREFS_SAVE_FAILED_MESSAGE };
const LOAD_FAILED: ClientError = { code: 'INTERNAL', message: '메뉴 설정을 불러오지 못했습니다. 화면을 닫았다가 다시 열어 주세요.' };

type MoveBy = -1 | 1;
const MOVE_LABELS: Readonly<Record<MoveBy, string>> = { [-1]: '위로', 1: '아래로' };
const MOVE_ICONS = { [-1]: 'arrowUp', 1: 'arrowDown' } as const;
const moveKey = (id: string, by: MoveBy): string => `${id}:${by}`;

/**
 * 내 정보 › 메뉴: 처음 메뉴에서 보일 칩을 고르고 순서를 바꾼다. 저장 버튼 없이 바꾸는 즉시 이 PC에 저장되고 펫 메뉴가 따라온다.
 * 숨긴 칩은 확인할 것이 생겨도 보이지 않는다.
 */
export function MenuTab({ user }: { user: UserDto }) {
  const items = useMemo(() => customMenuItems(user), [user]);
  /** 아직 못 받았으면 null: 그동안은 누를 수 없다. */
  const [prefs, setPrefs] = useState<MenuPrefs | null>(null);
  const [error, setError] = useState<ClientError | null>(null);
  /** 방금 옮긴 칩을 읽어 주는 말 */
  const [moved, setMoved] = useState('');
  /** 화면에 보인 가장 새 값. 잇달아 누를 때 다음 변경은 여기서 이어 간다. */
  const latest = useRef<MenuPrefs | null>(null);
  /** 아직 답이 오지 않은 저장의 수. 그동안의 방송은 내가 이미 지나온 옛 값이라 따르지 않는다. */
  const pending = useRef(0);
  /** 옮긴 뒤 초점을 돌려줄 버튼 */
  const refocus = useRef<{ id: string; by: MoveBy } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const show = (next: MenuPrefs | null): void => {
    latest.current = next;
    setPrefs(next);
  };

  useEffect(() => {
    let active = true;
    show(null);
    const unsubscribe = window.deeri.menu.onPrefsChanged((next) => {
      if (active && pending.current === 0) show(next);
    });
    window.deeri.menu.prefs().then(
      (next) => {
        if (active) show(next);
      },
      () => {
        if (active) setError(LOAD_FAILED);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user.id]);

  // 맨 위나 맨 아래에 닿으면 누른 버튼이 잠겨 초점이 사라진다: 같은 칩의 누를 수 있는 버튼으로 돌려준다.
  useEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target || !list.current) return;
    const find = (by: MoveBy): HTMLButtonElement | null =>
      list.current?.querySelector<HTMLButtonElement>(`[data-move="${moveKey(target.id, by)}"]:not(:disabled)`) ?? null;
    (find(target.by) ?? find(target.by === 1 ? -1 : 1))?.focus();
  }, [prefs]);

  const shown = prefs ?? DEFAULT_MENU_PREFS;
  const ordered = orderMenu(items, shown);
  const hiddenCount = ordered.filter((entry) => isMenuHidden(shown, entry.id)).length;

  /** 먼저 화면에 반영하고 저장한다. 저장하지 못했으면 알리고, 실제로 저장돼 있는 값으로 돌아간다. */
  const save = (change: (current: MenuPrefs) => MenuPrefs): void => {
    if (latest.current === null) return;
    const next = change(latest.current);
    show(next);
    setError(null);
    pending.current += 1;
    window.deeri.menu
      .setPrefs(next)
      .then(
        (result) => (result.ok ? null : result.error),
        () => SAVE_FAILED,
      )
      .then((failure) => {
        pending.current -= 1;
        if (!failure) return;
        setError(failure);
        if (pending.current > 0) return;
        window.deeri.menu.prefs().then(
          (stored) => {
            if (pending.current === 0) show(stored);
          },
          () => undefined,
        );
      });
  };

  const move = (id: string, label: string, by: MoveBy): void => {
    refocus.current = { id, by };
    save((current) => {
      const next = moveMenu(items, current, id, by);
      setMoved(`${label}: ${next.order.indexOf(id) + 1}번째`);
      return next;
    });
  };

  const ready = prefs !== null;

  return (
    <div className="stack">
      <p className="menu-note">
        보일 메뉴를 고르고 순서를 바꿉니다. 바꾸면 바로 적용됩니다.
        <br />
        숨긴 메뉴는 확인할 것이 생겨도 보이지 않습니다.
      </p>
      <ul className="menu-rows" aria-label="처음 메뉴" ref={list}>
        {ordered.map((entry, index) => {
          const visible = !isMenuHidden(shown, entry.id);
          const atEnd: Readonly<Record<MoveBy, boolean>> = { [-1]: index === 0, 1: index === ordered.length - 1 };
          return (
            <li key={entry.id} className="menu-row">
              <span className="menu-row-name">
                <PixelIcon name={entry.icon} />
                {entry.label}
              </span>
              {([-1, 1] as const).map((by) => (
                <Button
                  key={by}
                  size="small"
                  className="menu-move"
                  data-move={moveKey(entry.id, by)}
                  aria-label={`${entry.label} ${MOVE_LABELS[by]}`}
                  disabled={!ready || atEnd[by]}
                  onClick={() => move(entry.id, entry.label, by)}
                >
                  <PixelIcon name={MOVE_ICONS[by]} scale={SMALL_ICON_SCALE} />
                </Button>
              ))}
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={visible}
                aria-label={`${entry.label} 보이기`}
                disabled={!ready}
                onClick={() => save((current) => setMenuHidden(items, current, entry.id, !isMenuHidden(current, entry.id)))}
              >
                <span className="switch-state" aria-hidden="true">
                  {visible ? '보임' : '숨김'}
                </span>
                <span className="switch-knob" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <span className="visually-hidden" role="status">
        {moved}
      </span>
      <ErrorNotice error={error} />
      <div className="menu-fixed">
        <span className="menu-note" id="menu-fixed-label">
          항상 맨 아래에 있는 메뉴 (숨기거나 옮길 수 없음)
        </span>
        <ul className="menu-fixed-list" aria-labelledby="menu-fixed-label">
          {fixedMenuItems(user).map((entry) => (
            <li key={entry.id}>
              <PixelIcon name={entry.icon} scale={SMALL_ICON_SCALE} />
              {entry.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="row row-between">
        <span className="menu-note">
          보임 {ordered.length - hiddenCount}개 · 숨김 {hiddenCount}개
        </span>
        <Button disabled={!ready || isDefaultMenu(items, shown)} why={ready ? WHY.menuDefault : WHY.loading} onClick={() => save(() => DEFAULT_MENU_PREFS)}>
          처음대로
        </Button>
      </div>
    </div>
  );
}
