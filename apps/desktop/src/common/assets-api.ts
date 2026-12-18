import type {
  AssetCollectionDetailDto,
  AssetCollectionMemberDto,
  AssetConfirmRequest,
  AssetItemRequest,
  AssetListDto,
  AssetMemberDetailDto,
  AssetMemberRequest,
  AssetMyCollectionsDto,
  AssetMySheetDto,
  AssetOptionsDto,
  AssetOptionsRequest,
  AssetOverviewDto,
  AssetSignatureDto,
  AssetSlackDto,
  AssetTeamDto,
  CollectionRequest,
  WelfareSlackTokenRequest,
} from '@deeri/shared';
import type { AssetItemUpdateInput, AssetLedgerSaveResult, AssetRefInput, AssetSignatureInput } from './assets-payloads';
import type { CollectionAdminApi, CollectionMemberRefInput, CollectionRefInput } from './collection-payloads';
import type { Result } from './result';

/** `window.deeri.assets`: 팀 자산. 팀이 있어야 쓸 수 있다. 엔드포인트는 @deeri/shared assets.ts의 문서 주석을 따른다. */
export interface AssetsApi extends CollectionAdminApi<CollectionRequest, AssetTeamDto, AssetCollectionDetailDto> {
  /** 메뉴의 느낌표와 화면 맨 위의 취합 카드에 쓰는 요약 */
  overview(): Promise<Result<AssetOverviewDto>>;
  /** 구분·용도 드롭다운 목록 */
  options(): Promise<Result<AssetOptionsDto>>;
  /** 내 자산. 자산 관리자에게는 공용도 같이 온다. */
  mine(): Promise<Result<AssetListDto>>;
  /** 추가·수정·삭제의 응답은 mine()과 같은 목록이다. 취합 중에 서명한 뒤라면 서명이 풀린다. */
  createItem(input: AssetItemRequest): Promise<Result<AssetListDto>>;
  updateItem(input: AssetItemUpdateInput): Promise<Result<AssetListDto>>;
  removeItem(input: AssetRefInput): Promise<Result<AssetListDto>>;
  /** 자산 확인서에 서명한다. */
  confirm(input: AssetConfirmRequest): Promise<Result<AssetOverviewDto>>;
  /** 내가 대상이었던 취합. 최근 것부터 */
  myCollections(): Promise<Result<AssetMyCollectionsDto>>;
  /** 끝난 취합에 남은 내 목록과 서명 */
  mySheet(input: CollectionRefInput): Promise<Result<AssetMySheetDto>>;
  /** 내가 한 서명과 그때의 목록(취합을 정하지 않으면 가장 최근 것). 서명한 상태가 아니면 ASSET_NOT_FOUND */
  signature(input: AssetSignatureInput): Promise<Result<AssetSignatureDto>>;
  /** 여기부터는 자산 관리자만 쓴다(취합을 다루는 CollectionAdminApi도 같다). 목록 전체를 보낸 순서대로 바꾼다. */
  setOptions(input: AssetOptionsRequest): Promise<Result<AssetOptionsDto>>;
  /** 취합 상태와 팀원별 건수 */
  team(): Promise<Result<AssetTeamDto>>;
  /** 팀원 한 명의 자산과 서명 */
  member(input: AssetMemberRequest): Promise<Result<AssetMemberDetailDto>>;
  /** 지난 취합에서 한 사람이 서명한 확인서 */
  collectionMember(input: CollectionMemberRefInput): Promise<Result<AssetCollectionMemberDto>>;
  /** 관리대장을 받아 저장 창을 띄우고 고른 자리에 쓴다. 파일은 메인 프로세스가 쓴다. */
  downloadLedger(): Promise<Result<AssetLedgerSaveResult>>;
  /** 취합 알림을 보내는 봇. 복후비 토큰과 따로 저장된다. 토큰 원문은 돌아오지 않는다. */
  slack(): Promise<Result<AssetSlackDto>>;
  setSlackToken(input: WelfareSlackTokenRequest): Promise<Result<AssetSlackDto>>;
  clearSlackToken(): Promise<Result<AssetSlackDto>>;
  /** 화면이 서버보다 먼저 기한을 넘겼음을 알린다: 펫 메뉴의 느낌표가 다시 계산된다. */
  notifyChanged(): void;
  onChanged(listener: () => void): () => void;
}
