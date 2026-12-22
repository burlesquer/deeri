import { SIGNAL_LIMITS, type SignalTopic } from '@deeri/shared';

export type SignalListener = (topic: SignalTopic) => void;

export interface Subscription {
  /** 서버가 이 연결을 끊는다(자리가 모자라거나 서버가 내려갈 때). */
  close(): void;
  listener: SignalListener;
}

export interface SignalHub {
  /** 구독을 넣고, 빼는 함수를 돌려준다. 한 사람의 연결이 한도를 넘으면 가장 오래된 것을 끊는다. */
  subscribe(userId: string, subscription: Subscription): () => void;
  toUsers(userIds: readonly string[], topic: SignalTopic): void;
  toAll(topic: SignalTopic): void;
  closeAll(): void;
  /** 열려 있는 연결의 수 (테스트용) */
  size(): number;
}

/** 열려 있는 연결의 묶음. 프로세스 안에만 있다: 서버가 다시 뜨면 앱이 다시 붙는다. */
export function createSignalHub(): SignalHub {
  const byUser = new Map<string, Subscription[]>();

  const remove = (userId: string, subscription: Subscription): void => {
    const rest = (byUser.get(userId) ?? []).filter((one) => one !== subscription);
    if (rest.length > 0) byUser.set(userId, rest);
    else byUser.delete(userId);
  };

  const send = (subscriptions: readonly Subscription[], topic: SignalTopic): void => {
    for (const one of subscriptions) one.listener(topic);
  };

  return {
    subscribe(userId, subscription) {
      const current = byUser.get(userId) ?? [];
      const overflow = current.length + 1 - SIGNAL_LIMITS.connectionsPerUser;
      const dropped = overflow > 0 ? current.slice(0, overflow) : [];
      byUser.set(userId, [...current.slice(dropped.length), subscription]);
      for (const old of dropped) old.close();
      return () => remove(userId, subscription);
    },
    toUsers(userIds, topic) {
      for (const userId of new Set(userIds)) send(byUser.get(userId) ?? [], topic);
    },
    toAll(topic) {
      for (const subscriptions of [...byUser.values()]) send(subscriptions, topic);
    },
    closeAll() {
      for (const subscriptions of [...byUser.values()]) for (const one of subscriptions) one.close();
      byUser.clear();
    },
    size: () => [...byUser.values()].reduce((sum, list) => sum + list.length, 0),
  };
}
