import { useEffect, useState, type ReactNode } from 'react';
import { releaseDateLabel, type AppUpdateState, type PastRelease } from '../../../../common/app-update';
import { Button } from '../../../shared/ui/Button';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import './update.css';

function useAppUpdate(): AppUpdateState | null {
  const [state, setState] = useState<AppUpdateState | null>(null);
  useEffect(() => {
    let active = true;
    const apply = (next: AppUpdateState): void => {
      if (active) setState(next);
    };
    const unsubscribe = window.deeri.update.onChanged(apply);
    window.deeri.update.get().then(apply, () => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return state;
}

interface ActionProps {
  state: AppUpdateState;
  /** 내 정보 탭 안에서는 창을 닫는 '나중에'를 두지 않는다. */
  embedded: boolean;
}

function Action({ state, embedded }: ActionProps) {
  const manual = state.mode === 'manual';
  if (state.phase === 'downloading') {
    return (
      <p className="update-progress" role="status">
        받는 중 {state.percent ?? 0}%
      </p>
    );
  }
  if (state.phase === 'installing') {
    return (
      <p className="update-progress" role="status">
        설치하고 있습니다. 곧 Deeri가 다시 켜집니다.
      </p>
    );
  }
  return (
    <>
      {state.phase === 'failed' && (
        <Notice tone="error">업데이트를 받지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.</Notice>
      )}
      <div className="update-actions">
        {/* 다른 화면과 같은 순서: 그만두는 쪽이 왼쪽, 주 동작이 오른쪽 */}
        {!embedded && <Button onClick={() => window.deeri.panel.close()}>나중에</Button>}
        <Button variant="primary" onClick={() => window.deeri.update.start()}>
          {state.phase === 'failed' ? '다시 시도' : manual ? '설치 파일 받기' : '업데이트'}
        </Button>
      </div>
      <p className="update-hint">
        {manual
          ? '받은 파일을 열어 Deeri를 응용 프로그램 폴더로 옮기면 새 버전으로 바뀝니다. 로그인과 설정은 그대로 남습니다.'
          : 'Deeri가 잠깐 꺼졌다가 새 버전으로 다시 켜집니다. 로그인과 설정은 그대로 남습니다.'}
      </p>
    </>
  );
}

/** 지난 버전의 패치노트를 한 버전씩 넘겨 본다(목록은 스크롤 대신 쪽 넘김). 이력이 없으면 그리지 않는다. */
function History({ releases }: { releases: readonly PastRelease[] }) {
  const [page, setPage] = useState(1);
  const release = releases[Math.min(page, releases.length) - 1];
  if (!release) return null;
  return (
    <div className="update-notes">
      <div className="update-history-head">
        <h3 className="update-notes-title">지난 업데이트</h3>
        <Pager page={Math.min(page, releases.length)} pageCount={releases.length} onChange={setPage} label="지난 업데이트" />
      </div>
      <p className="update-versions update-history-version">
        {release.version} · {releaseDateLabel(release.date)}
      </p>
      <p className="update-notes-text">{release.notes}</p>
    </div>
  );
}

interface UpdateScreenProps {
  /** 내 정보의 앱 정보 탭에 넣어 쓸 때 */
  embedded?: boolean;
  /** 맨 아래 버튼 줄에 함께 놓을 버튼(앱 정보 탭의 「의견」). 혼자 뜨는 업데이트 창에는 없다: 로그인하지 않아도 열리기 때문이다. */
  extraActions?: ReactNode;
}

/**
 * 앱 업데이트 화면: 지금 버전, 새 버전과 패치노트, 업데이트 버튼. 로그인하지 않아도 볼 수 있다.
 * 새 버전 알림으로 혼자 열리기도 하고, 내 정보의 앱 정보 탭에도 들어간다.
 */
export function UpdateScreen({ embedded = false, extraActions }: UpdateScreenProps) {
  const state = useAppUpdate();
  if (!state) return null;

  if (state.phase === 'none' || !state.version) {
    return (
      <section className="update" aria-labelledby="update-title">
        <h2 className="update-title" id="update-title">
          최신 버전입니다
        </h2>
        <p className="update-versions">지금 버전 {state.currentVersion}</p>
        {state.currentNotes && (
          <div className="update-notes">
            <h3 className="update-notes-title">이번 버전에서 바뀐 점</h3>
            {/* 설치본에 든 글이지만 새 버전의 패치노트와 같은 방식으로, 글자로만 그린다. */}
            <p className="update-notes-text">{state.currentNotes}</p>
          </div>
        )}
        <History releases={state.history} />
        {!state.checkable && <Notice tone="dev">개발 실행에서는 새 버전을 확인하지 않습니다.</Notice>}
        <div className="update-actions">
          {state.checkable && <Button onClick={() => window.deeri.update.check()}>다시 확인</Button>}
          {extraActions}
        </div>
      </section>
    );
  }

  return (
    <section className="update" aria-labelledby="update-title">
      <h2 className="update-title" id="update-title">
        새 버전 {state.version}
      </h2>
      <p className="update-versions">지금 버전 {state.currentVersion}</p>
      {state.notes && (
        <div className="update-notes">
          <h3 className="update-notes-title">바뀐 점</h3>
          {/* 릴리스 서버에서 온 글이라 글자로만 그린다. */}
          <p className="update-notes-text">{state.notes}</p>
        </div>
      )}
      <Action state={state} embedded={embedded} />
      {extraActions && <div className="update-actions">{extraActions}</div>}
    </section>
  );
}
