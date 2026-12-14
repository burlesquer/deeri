import type { ReactNode } from 'react';
import { updateCheckMessage, type AppUpdateState } from '../../../../common/app-update';
import { Button } from '../../../shared/ui/Button';
import { Notice } from '../../../shared/ui/Notice';
import { useAppUpdate } from './useAppUpdate';
import './update.css';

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

interface UpdateScreenProps {
  /** 내 정보의 앱 정보 탭에 넣어 쓸 때 */
  embedded?: boolean;
  /** 패치노트와 버튼 줄 사이에 놓을 것(앱 정보 탭의 공지 · 지난 업데이트 줄) */
  middle?: ReactNode;
  /** 버튼 줄에 함께 놓을 버튼(앱 정보 탭의 「의견」). 혼자 뜨는 업데이트 창에는 없다: 로그인하지 않아도 열리기 때문이다. */
  extraActions?: ReactNode;
}

/**
 * 앱 업데이트 화면: 지금 버전, 새 버전과 패치노트, 업데이트 버튼. 로그인하지 않아도 볼 수 있다.
 * 새 버전 알림으로 혼자 열리기도 하고, 내 정보의 앱 정보 탭에도 들어간다. 지난 버전들은 앱 정보 탭이 따로 보여 준다(ReleaseHistory).
 */
export function UpdateScreen({ embedded = false, middle, extraActions }: UpdateScreenProps) {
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
        {!state.checkable && <Notice tone="dev">개발 실행에서는 새 버전을 확인하지 않습니다.</Notice>}
        {middle}
        {(state.checkable || extraActions) && (
          <div className="update-actions">
            {state.checkable && (
              <Button onClick={() => window.deeri.update.check()} disabled={state.check === 'checking'}>
                {state.check === 'checking' ? '확인 중…' : '다시 확인'}
              </Button>
            )}
            {extraActions}
          </div>
        )}
        {/* 누른 결과를 알린다: 새 버전이 없으면 화면이 그대로라 눌렸는지 알 수 없다. */}
        {updateCheckMessage(state.check) && (
          <p className="update-hint" role="status">
            {updateCheckMessage(state.check)}
          </p>
        )}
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
      {middle}
      {extraActions && <div className="update-actions">{extraActions}</div>}
    </section>
  );
}
