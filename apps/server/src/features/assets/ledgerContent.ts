import type { AssetDto, AssetLedgerDto } from '@deeri/shared';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { TeamRepository } from '../teams/repository.js';
import { SHARED_LABEL, type AssetInventory } from './inventory.js';
import { assetLedgerFileName, buildAssetLedger, type AssetLedgerInput } from './ledger.js';

interface Deps {
  teams: Pick<TeamRepository, 'findById'>;
  users: Pick<UserRepository, 'findById'>;
  inventory: Pick<AssetInventory, 'team'>;
}

/** 관리대장의 사용자·담당자 칸: 실명, 없으면 닉네임 */
const ledgerNameOf = (user: Pick<UserRecord, 'name' | 'nickname'>): string => user.name ?? user.nickname;

/** 취합이 끝났을 때 남기는 것: 관리대장의 내용과, 서명 없이 끝난 사람마다의 목록(서명한 사람의 목록은 서명에 있다) */
export interface SavedAssetLedger extends AssetLedgerInput {
  deemed: readonly { userId: string; assets: AssetDto[] }[];
}

/** 지금 관리대장에 들어갈 내용. 팀이 없으면 null */
export type AssetLedgerContent = (teamId: string) => AssetLedgerInput | null;

export function createAssetLedgerContent({ teams, users, inventory }: Deps): AssetLedgerContent {
  return (teamId) => {
    const team = teams.findById(teamId);
    if (!team) return null;
    const manager = users.findById(team.assetManagerUserId);
    return {
      department: team.department,
      teamName: team.name,
      managerName: manager ? ledgerNameOf(manager) : '',
      assets: inventory.team(teamId).flatMap(({ owner, assets }) => {
        const user = owner ? ledgerNameOf(owner) : SHARED_LABEL;
        return assets.map(({ category, assetCode, purpose, note, reissue, request, serial }) => ({
          category,
          assetCode,
          user,
          purpose,
          note,
          reissue,
          request,
          serial,
        }));
      }),
    };
  };
}

export async function toAssetLedgerDto(content: AssetLedgerInput): Promise<AssetLedgerDto> {
  const workbook = await buildAssetLedger(content);
  return { fileName: assetLedgerFileName(content.department, content.teamName), base64: workbook.toString('base64') };
}
