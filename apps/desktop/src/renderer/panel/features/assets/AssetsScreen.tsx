import type { AssetRoute } from '../../../../common/routes';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { AdminScreen } from './AdminScreen';
import { DownloadScreen } from './DownloadScreen';
import { StatusScreen } from './StatusScreen';
import './assets.css';

/**
 * 자산 화면들. 펫 메뉴의 자산 하위 메뉴가 하나씩 연다: 현황(누구나), 취합와 관리자 설정(자산 관리자만).
 * 누가 어느 화면을 열 수 있는지는 관문(AssetsGate)이 이미 걸렀다.
 */
export function AssetsScreen({ route, user, notice }: ScreenProps & { route: AssetRoute }) {
  const team = user?.team ?? null;

  return (
    <div className="stack stack-tight assets-screen">
      {notice && <Notice>{notice}</Notice>}
      {route === 'assets-status' && (
        <StatusScreen me={{ nickname: user?.nickname ?? '', name: user?.name ?? null }} team={team} />
      )}
      {route === 'assets-download' && <DownloadScreen userId={user?.id ?? ''} team={team} />}
      {route === 'assets-admin' && <AdminScreen />}
    </div>
  );
}
