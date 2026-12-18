import type { UserRepository } from '../auth/userRepository.js';
import type { TeamMessenger } from '../welfare/teamMessenger.js';
import type { CollectionMember, CollectionView, RequestedCollection } from './book.js';
import type { CollectionMessages } from './messages.js';

/** 취합이 바뀐 것을 대상에게 DM으로 알린다. 트랜잭션이 끝난 뒤에 부른다. */
export interface CollectionNotifier {
  /** 고른 사람에게(chosen을 생략하면 모두). 기한이 바뀌었으면 고르지 않은 사람에게도 기한을 알린다. */
  requested(view: RequestedCollection, chosen?: readonly string[]): void;
  /** 아직 서명하지 않은 사람에게만 */
  deadlineChanged(view: CollectionView): void;
  /** 요청을 받았던 모두에게. view는 회수하기 직전의 모습 */
  recalled(view: CollectionView): void;
}

interface Deps {
  users: Pick<UserRepository, 'findById'>;
  messenger: TeamMessenger;
  /** 사람마다 문구가 다를 수 있다. */
  messagesFor(view: CollectionView, userId: string): CollectionMessages;
}

type MessageKind = 'requested' | 'askedAgain' | 'deadlineChanged';

export function createCollectionNotifier({ users, messenger, messagesFor }: Deps): CollectionNotifier {
  /** 그사이 팀을 나간 사람에게는 보내지 않는다. */
  const send = (teamId: string, userId: string, text: string): void => {
    const user = users.findById(userId);
    if (user?.membership?.teamId === teamId) messenger.send(teamId, user.slackId, text);
  };

  const tellPending = (view: CollectionView, kindOf: (member: CollectionMember) => MessageKind | null): void => {
    const { teamId, deadline } = view.record;
    for (const member of view.members) {
      const kind = member.status === 'pending' ? kindOf(member) : null;
      if (kind) send(teamId, member.userId, messagesFor(view, member.userId)[kind](deadline));
    }
  };

  return {
    requested(view, chosen) {
      const told = chosen && new Set(chosen);
      tellPending(view, ({ userId, askedAgain }) => {
        if (told && !told.has(userId)) return view.deadlineMoved ? 'deadlineChanged' : null;
        return askedAgain ? 'askedAgain' : 'requested';
      });
    },
    deadlineChanged: (view) => tellPending(view, () => 'deadlineChanged'),
    recalled(view) {
      for (const { userId } of view.members) send(view.record.teamId, userId, messagesFor(view, userId).recalled());
    },
  };
}
