import type {
  WeeklyReportCollectionMemberDto,
  WeeklyReportCollectionRequest,
  WeeklyReportCompileDto,
  WeeklyReportCompileKindRequest,
  WeeklyReportCompileProjectRequest,
  WeeklyReportCompileSummaryRequest,
  WeeklyReportKindsRequest,
  WeeklyReportMemberDetailDto,
  WeeklyReportMineDto,
  WeeklyReportOptionsDto,
  WeeklyReportOverviewDto,
  WeeklyReportPreviousDto,
  WeeklyReportProjectsRequest,
  WeeklyReportSignatureDto,
  WeeklyReportSlackDto,
  WeeklyReportStatusDto,
  WeeklyReportTeamDto,
  WelfareSlackTokenRequest,
} from '@deeri/shared';
import type { CollectionAdminApi, CollectionMemberRefInput } from './collection-payloads';
import type { Result } from './result';
import type {
  WeeklyReportEntryCreateInput,
  WeeklyReportEntryRefInput,
  WeeklyReportEntryUpdateInput,
  WeeklyReportImportInput,
  WeeklyReportLedgerInput,
  WeeklyReportLedgerSaveResult,
  WeeklyReportSignInput,
  WeeklyReportWeekInput,
} from './weekly-report-payloads';

/** `window.deeri.weeklyReport`: 주간보고서. 팀이 있어야 쓸 수 있다. 엔드포인트는 @deeri/shared weekly-report.ts의 문서 주석을 따른다. */
export interface WeeklyReportApi extends CollectionAdminApi<WeeklyReportCollectionRequest, WeeklyReportTeamDto> {
  /** 메뉴의 느낌표 */
  overview(): Promise<Result<WeeklyReportOverviewDto>>;
  /** 그 주의 내 업무와 서명 상태 */
  mine(input: WeeklyReportWeekInput): Promise<Result<WeeklyReportMineDto>>;
  /** 추가·수정·삭제의 응답은 mine()과 같다. 서명한 뒤라면 서명이 풀리고, 마감된 주면 WEEKLY_REPORT_LOCKED다. */
  createEntry(input: WeeklyReportEntryCreateInput): Promise<Result<WeeklyReportMineDto>>;
  updateEntry(input: WeeklyReportEntryUpdateInput): Promise<Result<WeeklyReportMineDto>>;
  removeEntry(input: WeeklyReportEntryRefInput): Promise<Result<WeeklyReportMineDto>>;
  /** 그 주보다 앞에서 불러올 수 있는 업무 */
  previous(input: WeeklyReportWeekInput): Promise<Result<WeeklyReportPreviousDto>>;
  importEntries(input: WeeklyReportImportInput): Promise<Result<WeeklyReportMineDto>>;
  sign(input: WeeklyReportSignInput): Promise<Result<WeeklyReportMineDto>>;
  signature(input: WeeklyReportWeekInput): Promise<Result<WeeklyReportSignatureDto>>;
  /** 팀원 모두의 업무 (보기만) */
  status(input: WeeklyReportWeekInput): Promise<Result<WeeklyReportStatusDto>>;
  /** 여기부터는 주간보고서 관리자만 쓴다(취합을 다루는 CollectionAdminApi도 같다). */
  team(input: WeeklyReportWeekInput): Promise<Result<WeeklyReportTeamDto>>;
  member(input: WeeklyReportWeekInput & { userId: string }): Promise<Result<WeeklyReportMemberDetailDto>>;
  /** 지난 취합에서 한 사람이 서명한 보고서 */
  collectionMember(input: CollectionMemberRefInput): Promise<Result<WeeklyReportCollectionMemberDto>>;
  compile(input: WeeklyReportWeekInput): Promise<Result<WeeklyReportCompileDto>>;
  saveProject(input: WeeklyReportCompileProjectRequest): Promise<Result<WeeklyReportCompileDto>>;
  saveSummary(input: WeeklyReportCompileSummaryRequest): Promise<Result<WeeklyReportCompileDto>>;
  setKind(input: WeeklyReportCompileKindRequest): Promise<Result<WeeklyReportCompileDto>>;
  /** 엑셀을 받아 저장 창을 띄우고 고른 자리에 쓴다. 파일은 메인 프로세스가 쓴다. */
  downloadLedger(input: WeeklyReportLedgerInput): Promise<Result<WeeklyReportLedgerSaveResult>>;
  options(): Promise<Result<WeeklyReportOptionsDto>>;
  setProjects(input: WeeklyReportProjectsRequest): Promise<Result<WeeklyReportOptionsDto>>;
  setKinds(input: WeeklyReportKindsRequest): Promise<Result<WeeklyReportOptionsDto>>;
  /** 취합 요청을 보내는 봇. 토큰 원문은 돌아오지 않는다. */
  slack(): Promise<Result<WeeklyReportSlackDto>>;
  setSlackToken(input: WelfareSlackTokenRequest): Promise<Result<WeeklyReportSlackDto>>;
  clearSlackToken(): Promise<Result<WeeklyReportSlackDto>>;
  /** 화면이 서버보다 먼저 기한을 넘겼음을 알린다: 펫 메뉴의 느낌표가 다시 계산된다. */
  notifyChanged(): void;
  onChanged(listener: () => void): () => void;
}
