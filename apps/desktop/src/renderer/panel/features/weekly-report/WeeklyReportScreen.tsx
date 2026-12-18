import type { UserDto } from '@deeri/shared';
import type { WeeklyReportRoute } from '../../../../common/routes';
import type { Navigate } from '../../router';
import { AdminScreen } from './AdminScreen';
import { CollectScreen } from './CollectScreen';
import { StatusScreen } from './StatusScreen';
import { WeeklyReportGate } from './WeeklyReportGate';
import { WriteScreen } from './WriteScreen';
import './weekly-report.css';

export interface WeeklyReportScreenProps {
  route: WeeklyReportRoute;
  user: UserDto;
  navigate: Navigate;
}

function Screen({ route, user }: Pick<WeeklyReportScreenProps, 'route' | 'user'>) {
  switch (route) {
    case 'weekly-report-write':
      return <WriteScreen user={user} />;
    case 'weekly-report-status':
      return <StatusScreen />;
    case 'weekly-report-collect':
      return <CollectScreen user={user} />;
    case 'weekly-report-admin':
      return <AdminScreen />;
  }
}

/** 주간보고서: 작성, 현황, (주간보고서 관리자만) 취합과 관리자 설정. 누가 여는지는 관문이 거른다. */
export function WeeklyReportScreen({ route, user, navigate }: WeeklyReportScreenProps) {
  return (
    <WeeklyReportGate route={route} user={user} navigate={navigate}>
      <div className="stack stack-tight weekly-screen">
        <Screen route={route} user={user} />
      </div>
    </WeeklyReportGate>
  );
}
