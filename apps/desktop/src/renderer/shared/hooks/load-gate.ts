export interface LoadGate {
  /** 요청을 보낼 때 부른다. 돌려받은 함수에 응답이 온 때의 key를 주면, 그 응답을 아직 써도 되는지 알려 준다. */
  ask(key: string): (currentKey: string) => boolean;
  /** 저장 응답으로 새 값을 넣었다: 그 전에 보낸 요청의 응답은 저장 전의 것일 수 있으므로 버리게 한다. */
  supersede(): void;
}

export function createLoadGate(): LoadGate {
  let version = 0;
  return {
    ask: (key) => {
      const asked = version;
      return (currentKey) => asked === version && key === currentKey;
    },
    supersede: () => {
      version += 1;
    },
  };
}
