import { DEFAULT_CHARACTER } from '@deeri/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { menuOffsetOf, petAnchorAt } from '../../common/pet-layout';
import { petScaleOf } from '../../common/pet-zoom';
import { useSession } from '../shared/hooks/useSession';
import { CharacterSprite } from '../shared/sprite/CharacterSprite';
import { PetAlertMark } from './PetAlertMark';
import { armbandsFor } from '../shared/sprite/compose';
import { askedItemId } from './bubble-state';
import { MenuChip } from './MenuChip';
import { effectiveLevel, hasMenuAlert, menuItems, menuStep, type MenuItem, type MenuLevel, type MenuState } from './menu-items';
import type { PetSignal } from '../../common/api';
import {
  NO_MENU_MEMORY,
  panelHiddenStep,
  reduceMenuMemory,
  type MenuMemory,
  type MenuMemoryEvent,
} from './menu-memory';
import { pinnedMenuLevel, shouldOpenPinnedMenu } from './menu-pin';
import { SleepGlyphs } from './SleepGlyphs';
import { SpeechBubble } from './SpeechBubble';
import { useBubbleSide } from './useBubbleSide';
import { useMenuSide } from './useMenuSide';
import { usePetCut } from './usePetCut';
import { usePetDrag } from './usePetDrag';
import { usePetPin } from './usePetPin';
import { usePetVisibility } from './usePetVisibility';
import { usePetZoom } from './usePetZoom';
import { usePointerPassthrough } from './usePointerPassthrough';
import { useSpeechBubble } from './useSpeechBubble';
import { useAsanaStatus } from './useAsanaStatus';
import { useMailplugStatus } from './useMailplugStatus';
import { useAssetsOverview } from './useAssetsOverview';
import { useWeeklyReportOverview } from './useWeeklyReportOverview';
import { useParkingOverview } from './useParkingOverview';
import { useMenuPrefs } from './useMenuPrefs';
import { useSupportOverview } from './useSupportOverview';
import { useTeamSpaceOverview } from './useTeamSpaceOverview';
import { useWelfareOverview } from './useWelfareOverview';

const PET_SCALE = 6;
const CHIP_STAGGER_MS = 40;

export function PetApp() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<MenuLevel>('main');
  /** 칩을 눌러 단계를 바꿨을 때만 첫 칩으로 초점을 옮긴다. (메뉴를 처음 열 때는 옮기지 않는다) */
  const [focusFirst, setFocusFirst] = useState(false);
  const [requestCount, setRequestCount] = useState(0);
  const welfare = useWelfareOverview(user);
  const refreshWelfare = welfare.refresh;
  const asana = useAsanaStatus(user);
  const refreshAsana = asana.refresh;
  const mailplug = useMailplugStatus(user);
  const refreshMailplug = mailplug.refresh;
  const assets = useAssetsOverview(user);
  const refreshAssets = assets.refresh;
  const weeklyReport = useWeeklyReportOverview(user);
  const refreshWeeklyReport = weeklyReport.refresh;
  const parking = useParkingOverview(user);
  const refreshParking = parking.refresh;
  const teamSpace = useTeamSpaceOverview(user);
  const refreshTeamSpace = teamSpace.refresh;
  const support = useSupportOverview(user);
  const refreshSupport = support.refresh;
  const prefs = useMenuPrefs(user);
  const { phase } = usePetVisibility();
  const zooms = usePetZoom();
  /** 캐릭터와 메뉴(말풍선 포함)에 따로 거는 배율. 메인 프로세스의 자리 계산과 같은 값이어야 한다. */
  const scale = useMemo(() => petScaleOf(zooms), [zooms]);
  const cut = usePetCut();
  /** 창 안에서 캐릭터의 발이 놓이는 점. 메인 프로세스의 자리 계산과 같은 값이어야 한다. 배율은 pet.css가 받아 쓴다. */
  const originStyle = useMemo(() => {
    const anchor = petAnchorAt(cut);
    return {
      left: anchor.x,
      top: anchor.y,
      '--pet-character-zoom': String(scale.character),
      '--pet-menu-zoom': String(scale.menu),
    } as CSSProperties;
  }, [cut, scale]);
  // 잠드는 중, 숨은 동안, 깨어나는 중에는 누르기도 끌기도 받지 않는다.
  const awake = phase === 'visible';
  const shownLevel = effectiveLevel(level, user);
  // 잠긴 칩을 누르면 캐릭터가 이유를 말한다. 메뉴가 닫히거나 단계가 바뀌거나 펫이 숨으면 거둔다.
  const bubble = useSpeechBubble({ open, level: shownLevel, awake });
  const bubbleSide = useBubbleSide(awake);
  // 고정(Ctrl/Cmd + L 은 캐릭터, Alt/Option을 더하면 메뉴, Ctrl/Cmd + U 는 모두 풀기). 크기 조절처럼 말없이 바뀐다: 캐릭터를 고정한 동안에는 그 위의 커서가 달라질 뿐이다.
  const pins = usePetPin();
  const menuPinned = pins.menu;
  const pinnedLevelName = pins.menuLevel;
  // 끌기 시작하면 말풍선을 거둔다. 캐릭터를 고정한 동안에는 끌리지 않는다.
  const drag = usePetDrag(bubble.dismiss, pins.character);
  usePointerPassthrough(drag.isDragging, awake);
  /** 칩으로 패널을 열 때 보고 있던 단계. 패널이 닫히면 그 단계로 메뉴를 다시 펼친다. (규칙은 menu-memory.ts) */
  const memory = useRef<MenuMemory>(NO_MENU_MEMORY);
  const remember = useCallback((event: MenuMemoryEvent): void => {
    memory.current = reduceMenuMemory(memory.current, event);
  }, []);

  // 숨을 때는 메뉴부터 닫고, 돌아올 때도 닫힌 채로 시작한다.
  useEffect(() => {
    if (awake) return;
    setOpen(false);
    remember({ type: 'asleep' });
  }, [awake, remember]);

  // 닫힌 메뉴는 다음에 항상 처음 단계에서 열린다. (고정한 메뉴만은 기억해 둔 단계로 다시 펼친다)
  useEffect(() => {
    if (open) return;
    setLevel('main');
    setFocusFirst(false);
  }, [open]);

  const menuState = useMemo<MenuState>(
    () => ({
      user,
      level: shownLevel,
      requestCount,
      overview: welfare.overview,
      asana: asana.status,
      asanaNews: asana.newMeetings,
      mailplug: mailplug.status,
      assets: assets.overview,
      weeklyReport: weeklyReport.overview,
      parking: parking.overview,
      teamSpace: teamSpace.overview,
      support: support.overview,
      prefs,
    }),
    [user, shownLevel, requestCount, welfare.overview, asana.status, asana.newMeetings, mailplug.status, assets.overview, weeklyReport.overview, parking.overview, teamSpace.overview, support.overview, prefs],
  );
  const items = useMemo(() => menuItems(menuState), [menuState]);
  // 메뉴를 접어 둔 동안 알림이 있으면 캐릭터 위에 느낌표를 띄운다. 메뉴를 펼치면 칩의 느낌표가 대신한다.
  // 잠들 때는 z가 떠오르는 자리와 겹치고, 말하는 동안에는 말풍선 꼬리에 붙으므로 그때는 거둔다.
  const hasAlert = useMemo(() => hasMenuAlert(menuState), [menuState]);
  const showAlert = hasAlert && !open && awake && bubble.state.phase === 'hidden';

  /** 내 소속과 역할, 승인을 기다리는 가입 요청 수 */
  const refreshTeam = useCallback(async (): Promise<void> => {
    // 서버가 늦게 켜진 경우를 위해, 세션 복원을 다시 시도한다.
    await window.deeri.session.refresh().catch(() => null);
    const count = await window.deeri.team.requestCount().catch(() => null);
    if (count?.ok) setRequestCount(count.data);
  }, []);

  /** 메뉴를 열 때 묻는다. 뒤에서 주기적으로 묻지 않는다: 그사이 바뀐 것은 서버가 신호로 알린다(아래). */
  const refreshOnOpen = useCallback(async (): Promise<void> => {
    await refreshTeam();
    refreshWelfare();
    refreshAsana();
    refreshMailplug();
    refreshAssets();
    refreshWeeklyReport();
    refreshParking();
    refreshTeamSpace();
    refreshSupport();
  }, [refreshTeam, refreshWelfare, refreshAsana, refreshMailplug, refreshAssets, refreshWeeklyReport, refreshParking, refreshTeamSpace, refreshSupport]);

  // 서버가 무언가 바뀌었다고 알리면 그 기능의 요약만 다시 받는다. 메뉴를 접어 둔 동안에도 캐릭터 위 느낌표가 제때 뜬다.
  useEffect(() => {
    const byTopic: Record<PetSignal, () => void> = {
      all: () => void refreshOnOpen(),
      // 가입이 승인됐거나 역할이 바뀌었을 수 있다: 내 소속부터 다시 받는다(메뉴를 펼칠 때는 하지 않는 일이다).
      team: () => void window.deeri.me.refresh().catch(() => null).then(refreshTeam),
      'team-space': refreshTeamSpace,
      support: refreshSupport,
      parking: refreshParking,
      'weekly-report': refreshWeeklyReport,
      assets: refreshAssets,
      welfare: refreshWelfare,
      asana: refreshAsana,
    };
    return window.deeri.pet.onSignal((topic) => byTopic[topic]?.());
  }, [refreshOnOpen, refreshTeam, refreshWelfare, refreshAsana, refreshAssets, refreshWeeklyReport, refreshParking, refreshTeamSpace, refreshSupport]);

  // 패널이 닫히면(X, Esc, 로그인 뒤 앱이 닫은 경우 모두) 메뉴를 보던 단계로 다시 펼친다.
  // 펼칠 때는 평소 메뉴를 열 때처럼 배지와 잠금을 새로 받고, 초점은 옮기지 않는다(focusFirst는 false인 채다).
  const moment = useRef({ awake, open });
  moment.current = { awake, open };
  const isDragging = drag.isDragging;
  useEffect(
    () =>
      window.deeri.pet.onPanelHidden(() => {
        const step = panelHiddenStep(memory.current, { ...moment.current, dragging: isDragging() });
        remember({ type: 'panel-hidden' });
        if (step.kind !== 'reopen') return;
        setLevel(step.level);
        setOpen(true);
        void refreshOnOpen();
      }),
    [isDragging, remember, refreshOnOpen],
  );

  // 고정한 메뉴는 깨어 있는 동안 늘 펼쳐 둔다: 고정한 순간, 숨었다 돌아왔을 때, 앱을 다시 켰을 때 보고 있던 단계로 펼친다.
  useEffect(() => {
    if (!shouldOpenPinnedMenu({ pinned: menuPinned, awake, open })) return;
    setLevel(pinnedMenuLevel(pinnedLevelName));
    setOpen(true);
    void refreshOnOpen();
  }, [menuPinned, awake, open, pinnedLevelName, refreshOnOpen]);

  // 고정한 메뉴가 보고 있는 단계를 메인 프로세스가 기억하게 알린다.
  // 고른 단계(level)를 보낸다: 로그인이 풀려 잠깐 처음 메뉴로 가려져 있어도 기억은 그대로 둔다.
  useEffect(() => {
    if (menuPinned && open && level !== pinnedLevelName) window.deeri.pet.rememberMenuLevel(level);
  }, [menuPinned, open, level, pinnedLevelName]);

  const toggle = (): void => {
    if (drag.consumeDragged() || !awake) return;
    // 고정한 메뉴는 캐릭터를 눌러도 접히지 않는다.
    if (open && menuPinned) return;
    // 사용자가 직접 여닫았으면 패널이 닫혀도 메뉴를 다시 펼치지 않는다.
    remember({ type: 'user-toggled' });
    if (!open) void refreshOnOpen();
    setOpen(!open);
  };

  const { say, dismiss } = bubble;
  const choose = useCallback(
    (item: MenuItem) => {
      const step = menuStep(item);
      // 잠긴 칩: 메뉴는 그대로 두고 이유를 말한다. 초점은 누른 칩에 남는다.
      if (step.kind === 'say') return say(step.itemId, step.reason);
      // 열린 칩을 골랐으면 하던 말은 거둔다.
      dismiss();
      if (step.kind === 'level') {
        setLevel(step.level);
        setFocusFirst(true);
        // 하위 메뉴로 들어갈 때마다 느낌표와 잠금을 새로 받는다.
        if (step.level === 'welfare') refreshWelfare();
        if (step.level === 'asana') refreshAsana();
        if (step.level === 'mailplug') refreshMailplug();
        if (step.level === 'assets') refreshAssets();
        if (step.level === 'weeklyReport') refreshWeeklyReport();
        if (step.level === 'parking') refreshParking();
        if (step.level === 'team') refreshTeamSpace();
        return;
      }
      // 고정한 메뉴는 접지 않는다. 숨기기를 골랐으면 펫이 숨으면서 함께 닫힌다.
      if (!menuPinned) setOpen(false);
      if (step.action.kind === 'panel') {
        // 패널을 닫으면 지금 보던 단계로 돌아오도록 기억해 둔다.
        remember({ type: 'panel-chosen', level: shownLevel });
        window.deeri.pet.openPanel(step.action.route);
        return;
      }
      remember({ type: 'left' });
      if (step.action.kind === 'hide') window.deeri.pet.hide();
    },
    [refreshWelfare, refreshAsana, refreshMailplug, refreshAssets, refreshWeeklyReport, refreshParking, refreshTeamSpace, say, dismiss, remember, shownLevel, menuPinned],
  );

  const menuSide = useMenuSide(open, items.length);
  /** 메뉴가 붙는 자리: 캐릭터의 발에서 떨어진 만큼. 캐릭터와 메뉴의 크기가 달라도 메인 프로세스가 잰 자리와 맞는다. */
  const menuSeatStyle = useMemo<CSSProperties>(() => {
    const offset = menuOffsetOf(scale);
    return menuSide === 'down' ? { top: offset.down } : { bottom: offset.up };
  }, [menuSide, scale]);
  const asked = askedItemId(bubble.state);
  // 말할 때마다 캐릭터가 한 칸 폴짝 뛴다. 같은 애니메이션을 다시 틀려고 이름을 번갈아 쓴다.
  const hop = bubble.state.phase === 'showing' ? (bubble.state.seq % 2 === 0 ? 'a' : 'b') : undefined;

  // Esc로 메뉴를 닫는다. 고정한 메뉴는 닫지 않는다.
  useEffect(() => {
    if (!open || menuPinned) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      remember({ type: 'escape' });
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, menuPinned, remember]);

  return (
    <main className="pet-stage" data-phase={phase} data-pinned={pins.character ? '' : undefined}>
      <div className="pet-origin" style={originStyle}>
        {/* 어느 쪽으로 펼칠지 정해진 뒤에 그린다. */}
        {open && menuSide && (
          <div className="pet-menu-seat" style={menuSeatStyle}>
            <nav className="pet-menu" id="pet-menu" aria-label="Deeri 메뉴" data-side={menuSide}>
              <ul className="pet-menu-list">
                {items.map((item, index) => (
                  // 단계가 바뀌면 칩을 새로 만들어 튀어나오는 움직임과 초점을 다시 시작한다.
                  <li key={`${shownLevel}:${item.id}`}>
                    <MenuChip
                      item={item}
                      delayMs={index * CHIP_STAGGER_MS}
                      autoFocus={focusFirst && index === 0}
                      asked={item.id === asked}
                      onChoose={choose}
                    />
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        )}
        {/* 말풍선은 캐릭터 상자를 기준으로 옆에 떠서, 메뉴와 캐릭터의 자리를 밀지 않는다. */}
        <div className="pet-anchor" data-hop={hop}>
          <button
            type="button"
            className="pet-button"
            data-hit
            // 캐릭터는 마우스로만 다룬다: Tab으로 초점이 오지 않고 초점 테두리도 그리지 않는다.
            tabIndex={-1}
            aria-label={`${pins.character ? 'Deeri 비서: 누르면 메뉴 (자리 고정됨)' : 'Deeri 비서: 누르면 메뉴, 끌면 이동'}${showAlert ? ' · 확인할 알림이 있습니다' : ''}`}
            aria-expanded={open}
            aria-controls="pet-menu"
            disabled={!awake}
            onClick={toggle}
            {...drag.handlers}
          >
            <SleepGlyphs />
            <CharacterSprite
              character={user?.character ?? DEFAULT_CHARACTER}
              armbands={armbandsFor(user?.team)}
              scale={PET_SCALE}
              float={awake}
            >
              {showAlert && <PetAlertMark />}
            </CharacterSprite>
          </button>
          <SpeechBubble state={bubble.state} side={bubbleSide} onDismiss={bubble.dismiss} />
        </div>
      </div>
    </main>
  );
}
