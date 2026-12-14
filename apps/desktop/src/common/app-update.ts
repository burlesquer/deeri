/** 앱 업데이트의 상태와 규칙. 메인과 두 창이 함께 쓴다. (순수 계산) */

/**
 * none: 새 버전이 없다(또는 아직 모른다) → available: 새 버전이 있다 → downloading: 받는 중
 * → installing: 설치하고 다시 켜는 중. failed: 받거나 설치하지 못했다(다시 시도할 수 있다).
 */
export type AppUpdatePhase = 'none' | 'available' | 'downloading' | 'installing' | 'failed';

/**
 * 사용자가 「다시 확인」을 누른 뒤의 상태. idle: 누른 적이 없다(또는 새 버전을 찾아 화면이 바뀌었다)
 * checking: 확인하는 중 / latest: 방금 확인했고 새 버전이 없다 / failed: 확인하지 못했다.
 * 앱이 스스로 하는 주기적인 확인은 이 값을 바꾸지 않는다.
 */
export type AppUpdateCheck = 'idle' | 'checking' | 'latest' | 'failed';

/** auto: 앱이 받아서 스스로 설치한다(Windows, 서명된 macOS). manual: 설치 파일만 받아 주고 설치는 사용자가 한다(그 밖의 OS). */
export type AppUpdateMode = 'auto' | 'manual';

export interface AppUpdateState {
  currentVersion: string;
  phase: AppUpdatePhase;
  /** 새 버전. none이면 null */
  version: string | null;
  /** 패치노트(글자만). 없으면 null */
  notes: string | null;
  /** 지금 버전의 패치노트(설치본에 들어 있는 것, 글자만). 없으면 null */
  currentNotes: string | null;
  /** 지난 버전들의 패치노트(설치본에 들어 있는 이력, 최신순). 지금 버전은 들어 있지 않다. */
  history: readonly PastRelease[];
  mode: AppUpdateMode;
  /** 받은 비율(0~100). 받는 중이 아니면 null */
  percent: number | null;
  /** 새 버전을 확인할 수 있는 실행인지. 개발 실행은 확인하지 않는다. */
  checkable: boolean;
  /** 「다시 확인」을 누른 결과 */
  check: AppUpdateCheck;
}

/** 지난 버전 하나의 패치노트 */
export interface PastRelease {
  version: string;
  /** 릴리스한 날 (YYYY-MM-DD) */
  date: string;
  /** 글자만 */
  notes: string;
}

export const updateModeFor = (platform: string): AppUpdateMode => (platform === 'win32' || platform === 'darwin' ? 'auto' : 'manual');

/** 패치노트가 창 높이를 넘기지 않게 이 길이에서 자른다. */
export const MAX_NOTES_LENGTH = 1200;

const noteOf = (entry: unknown): string => {
  if (typeof entry === 'string') return entry;
  if (typeof entry === 'object' && entry !== null && 'note' in entry && typeof entry.note === 'string') return entry.note;
  return '';
};

/**
 * 릴리스 정보의 패치노트를 화면에 쓸 글자로 바꾼다. 문자열이거나 버전별 목록일 수 있다.
 * 릴리스 서버에서 온 값이므로 태그는 걷어 내고 글자만 남긴다(화면에서도 글자로만 그린다).
 */
export function releaseNotesText(raw: unknown): string | null {
  const parts = (Array.isArray(raw) ? raw : [raw]).map(noteOf).map((note) => note.replace(/<[^>]*>/g, '').trim());
  const text = parts.filter((part) => part !== '').join('\n\n');
  if (text === '') return null;
  return text.length > MAX_NOTES_LENGTH ? `${text.slice(0, MAX_NOTES_LENGTH)}…` : text;
}

/** 이력이 아무리 쌓여도 화면에 넘기는 것은 이만큼까지다. */
export const MAX_PAST_RELEASES = 50;

const VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 설치본에 든 릴리스 이력(release-history.json)에서 지난 버전들의 패치노트를 고른다. 적힌 순서(최신순)를 지킨다.
 * 모양이 맞지 않는 항목, 지금 버전, 같은 버전이 두 번 나온 것은 뺀다. 파일이 통째로 이상하면 빈 목록이다.
 */
export function pastReleases(raw: unknown, currentVersion: string): PastRelease[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>([currentVersion]);
  const releases: PastRelease[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { version, date, notes } = entry as Record<string, unknown>;
    if (typeof version !== 'string' || !VERSION_PATTERN.test(version) || seen.has(version)) continue;
    if (typeof date !== 'string' || !DATE_PATTERN.test(date)) continue;
    const text = releaseNotesText(notes);
    if (text === null) continue;
    seen.add(version);
    releases.push({ version, date, notes: text });
    if (releases.length >= MAX_PAST_RELEASES) break;
  }
  return releases;
}

/** 지난 업데이트 목록 한 쪽의 줄 수 */
export const PAST_RELEASES_PAGE_SIZE = 4;

/**
 * 지난 업데이트 목록의 한 줄: 패치노트의 첫 항목, 항목이 더 있으면 "외 N건".
 * 릴리스할 때 요약을 따로 쓰지 않아도 되게 패치노트에서 뽑는다.
 */
export function releaseSummary(notes: string): string {
  const items = notes
    .split('\n')
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((line) => line !== '');
  const [first, ...rest] = items;
  if (first === undefined) return '';
  return rest.length > 0 ? `${first} 외 ${rest.length}건` : first;
}

/** '2026-12-14' -> '12.14' (목록의 좁은 칸) */
export const releaseShortDate = (date: string): string => date.slice(5).replace('-', '.');

/** '2026-12-14' -> '2026.12.14' */
export const releaseDateLabel = (date: string): string => date.replaceAll('-', '.');

/**
 * 직접 설치할 때 받을 설치 파일(.dmg)의 주소. 릴리스 주소(feedUrl) 아래의 https 파일만 인정한다:
 * 릴리스 정보가 다른 곳의 파일을 가리켜도 그것을 열어 주지 않는다.
 */
export function manualDownloadUrl(feedUrl: string, files: readonly { url: string }[]): string | null {
  const base = new URL(feedUrl.endsWith('/') ? feedUrl : `${feedUrl}/`);
  for (const file of files) {
    let url: URL;
    try {
      url = new URL(file.url, base);
    } catch {
      continue;
    }
    if (!url.pathname.toLowerCase().endsWith('.dmg')) continue;
    if (url.protocol !== 'https:' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) continue;
    return url.href;
  }
  return null;
}

/** 트레이 메뉴의 업데이트 항목에 쓸 글자 */
export function trayUpdateLabel(state: Pick<AppUpdateState, 'phase' | 'version'>): string {
  if (state.phase === 'none' || !state.version) return '업데이트 확인';
  if (state.phase === 'downloading' || state.phase === 'installing') return `새 버전 ${state.version} 받는 중`;
  return `새 버전 ${state.version} 업데이트`;
}

/** 「다시 확인」 버튼 옆에 보여 줄 말. 보여 줄 것이 없으면 null */
export function updateCheckMessage(check: AppUpdateCheck): string | null {
  if (check === 'latest') return '방금 확인했습니다. 최신 버전입니다.';
  if (check === 'failed') return '확인하지 못했습니다. 인터넷 연결을 확인해 주세요.';
  return null;
}
