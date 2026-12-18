import type {
  CollectionDto,
  CollectionMemberDto,
  CollectionSignStatus,
  WeeklyReportEntryDto,
  WeeklyReportMemberDto,
  WeeklyReportSignaturePoint,
} from '@deeri/shared';
import type { ReactNode } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { signStateText } from '../collections/collection-text';
import { DeemedMark } from '../welfare/DeemedMark';
import { LoadGuard } from '../welfare/parts';
import { SignaturePad } from '../welfare/SignaturePad';
import { memberStateText } from './collect-cards';
import { ReportSheet, ReportViewer } from './ReportSheet';
import { weekLabel } from './week';
import { useWeeklyLoad } from './weekly-context';

const ignore = (): void => undefined;

interface MemberSheetProps {
  label: string;
  teamName: string;
  weekStart: string;
  report: {
    member: { status: CollectionSignStatus | null };
    entries: WeeklyReportEntryDto[];
    strokes: WeeklyReportSignaturePoint[][] | null;
  };
}

/** 그 사람의 보고서. 서명했으면 그 위에 서명을, 자동 서명이면 그렇다고 적은 띠를 얹는다. */
function MemberSheet({ label, teamName, weekStart, report }: MemberSheetProps) {
  return (
    <ReportSheet byline={[teamName, label].filter(Boolean).join(' · ')} weekStart={weekStart} entries={report.entries}>
      {report.strokes && <SignaturePad strokes={report.strokes} onChange={ignore} disabled label={`${label}님의 서명`} />}
      {report.member.status === 'deemed' && <DeemedMark />}
    </ReportSheet>
  );
}

interface FrameProps {
  label: string;
  weekStart: string;
  state: string | null;
  onClose: () => void;
  children: ReactNode;
}

const Frame = ({ label, weekStart, state, onClose, children }: FrameProps) => (
  <ReportViewer
    label={`${label}님의 주간보고서`}
    state={[weekLabel(weekStart), label, state].filter(Boolean).join(' · ')}
    onClose={onClose}
  >
    {children}
  </ReportViewer>
);

export interface MemberViewerProps {
  /** 취합 화면의 팀원 목록에서 누른 줄 */
  member: WeeklyReportMemberDto;
  teamName: string;
  weekStart: string;
  /** 서버에 보낼 주. 이번 주면 undefined */
  week: string | undefined;
  onClose: () => void;
}

/** 팀원 한 명의 보고서 (주간보고서 관리자). 서명했으면 서명할 때의 업무를, 아니면 지금 적어 둔 업무를 그린다. */
export function MemberViewer({ member, teamName, weekStart, week, onClose }: MemberViewerProps) {
  const { data, loading, error, reload } = useWeeklyLoad(
    () => window.deeri.weeklyReport.member({ week, userId: member.userId }),
    `${weekStart}:${member.userId}`,
  );
  const label = memberLabel(member);
  // 받은 뒤에는 서버가 방금 준 상태를 따른다(그사이 서명했거나 서명이 풀렸을 수 있다).
  const state = memberStateText(data?.member ?? member);
  return (
    <Frame label={label} weekStart={weekStart} state={state} onClose={onClose}>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && <MemberSheet label={label} teamName={teamName} weekStart={data.week.weekStart} report={data} />}
      </LoadGuard>
    </Frame>
  );
}

export interface PastMemberViewerProps {
  collection: CollectionDto;
  member: CollectionMemberDto;
  teamName: string;
  onClose: () => void;
}

/** 지난 취합에서 그 사람이 서명한 보고서 */
export function PastMemberViewer({ collection, member, teamName, onClose }: PastMemberViewerProps) {
  const { id, scope } = collection;
  const { data, loading, error, reload } = useWeeklyLoad(
    () => window.deeri.weeklyReport.collectionMember({ id, userId: member.userId }),
    `${id}:${member.userId}`,
  );
  const label = memberLabel(member);
  return (
    <Frame label={label} weekStart={scope} state={signStateText(data?.member ?? member)} onClose={onClose}>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && <MemberSheet label={label} teamName={teamName} weekStart={scope} report={data} />}
      </LoadGuard>
    </Frame>
  );
}
