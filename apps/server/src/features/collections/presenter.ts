import type { CollectionDetailDto, CollectionLedgerKind, CollectionMemberDto } from '@deeri/shared';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import { toCollectionDto, type CollectionMember, type CollectionView } from './book.js';

const toMemberDto = (teamId: string, member: CollectionMember, user: UserRecord): CollectionMemberDto => ({
  userId: user.id,
  nickname: user.nickname,
  name: user.name,
  character: user.character,
  status: member.status,
  signedAt: member.signedAt === null ? null : new Date(member.signedAt).toISOString(),
  left: user.membership?.teamId !== teamId,
});

export function toCollectionMemberDtos(view: CollectionView, users: Pick<UserRepository, 'findById'>): CollectionMemberDto[] {
  return view.members.flatMap((member) => {
    const user = users.findById(member.userId);
    return user ? [toMemberDto(view.record.teamId, member, user)] : [];
  });
}

export const toCollectionDetailDto = (
  view: CollectionView,
  users: Pick<UserRepository, 'findById'>,
  ledgers: CollectionLedgerKind[],
): CollectionDetailDto => ({ collection: toCollectionDto(view), members: toCollectionMemberDtos(view, users), ledgers });
