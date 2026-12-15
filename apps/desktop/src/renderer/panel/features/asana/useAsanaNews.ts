import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { freshGids } from './my-meetings';

export interface AsanaNewsState {
  /** 느낌표를 붙일 회의(새로 참석하게 됐고 아직 눌러 보지 않은 것)의 gid */
  fresh: ReadonlySet<string>;
  /** 회의를 눌러 봤다: 그 회의의 느낌표를 지우고 Deeri 서버에 적는다. 새 회의가 아니면 아무 일도 하지 않는다. */
  markSeen: (gid: string) => void;
}

/**
 * 내 회의의 느낌표. 화면이 열릴 때, 패널을 다시 열 때, 방송(asana:changed)을 받을 때 다시 받는다.
 * 느낌표는 곁들이는 표시다: 받지 못하면 붙이지 않을 뿐 화면을 막지 않는다.
 */
export function useAsanaNews(): AsanaNewsState {
  const [unseen, setUnseen] = useState<readonly string[] | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  /** 겹쳐 나간 요청 가운데 마지막 것의 답만 쓴다. */
  const sequence = useRef(0);

  const load = useCallback((): void => {
    sequence.current += 1;
    const asked = sequence.current;
    window.deeri.asana
      .news()
      .then((result) => {
        if (sequence.current === asked) setUnseen(result.ok ? result.data.unseen : null);
      })
      .catch(() => {
        if (sequence.current === asked) setUnseen(null);
      });
  }, []);

  useEffect(load, [load]);
  useEffect(() => window.deeri.asana.onChanged(load), [load]);
  usePanelShown(load);

  const fresh = useMemo(() => freshGids(unseen, opened), [unseen, opened]);

  const markSeen = useCallback(
    (gid: string): void => {
      if (!fresh.has(gid)) return;
      setOpened((before) => new Set([...before, gid]));
      // 적지 못했으면 다음에 화면을 열 때 느낌표가 다시 붙는다: 그때 다시 눌러 보면 된다.
      window.deeri.asana.seen({ gid }).catch(() => undefined);
    },
    [fresh],
  );

  return { fresh, markSeen };
}
