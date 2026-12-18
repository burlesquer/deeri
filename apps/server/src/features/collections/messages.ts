import { deadlineText } from '../assets/messages.js';

/** 취합 슬랙 DM 문구. 기능마다 이름과 서명하는 곳만 다르다. */
export interface CollectionMessages {
  requested(deadline: number): string;
  deadlineChanged(deadline: number): string;
  /** 열려 있는 취합에 이미 서명한 사람에게 다시 요청했다 */
  askedAgain(deadline: number): string;
  recalled(): string;
}

export function createCollectionMessages({ name, guide }: { name: string; guide: string }): CollectionMessages {
  const asking = (title: string, deadline: number): string =>
    [title, guide, `서명 기한: ${deadlineText(deadline)}까지 (지나면 자동 서명)`].join('\n');
  return {
    requested: (deadline) => asking(`${name} 취합 요청이 왔습니다.`, deadline),
    deadlineChanged: (deadline) => asking(`${name} 서명 기한이 바뀌었습니다.`, deadline),
    askedAgain: (deadline) => asking(`${name} 취합을 다시 요청했습니다. 새로 서명해 주세요.`, deadline),
    recalled: () => [`${name} 취합 요청이 회수됐습니다.`, '지금은 서명하지 않아도 됩니다.'].join('\n'),
  };
}
