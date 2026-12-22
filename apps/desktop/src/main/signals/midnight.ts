const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 자정을 조금 넘겨서 묻는다: 서버와 시계가 몇 초 어긋나도 새 날짜로 답하게 한다. */
const AFTER_MIDNIGHT_MS = 5_000;

/** 다음 한국 자정(조금 지난 때)까지 남은 시간. (순수 계산) */
export function msUntilKstMidnight(now: number): number {
  const sinceMidnight = (now + KST_OFFSET_MS) % DAY_MS;
  return DAY_MS - sinceMidnight + AFTER_MIDNIGHT_MS;
}

/**
 * 날짜가 바뀔 때마다 한 번 부른다. "오늘 처음 받은 내역"처럼 시간이 지나 꺼지는 표시는 서버가 알려 줄 일이 없어서다.
 * 하루에 한 번이고, 컴퓨터가 자고 있었으면 깬 뒤에 온다.
 */
export function startMidnightTick(run: () => void, now: () => number = Date.now): { stop(): void } {
  let timer: NodeJS.Timeout;
  const arm = (): void => {
    timer = setTimeout(() => {
      run();
      arm();
    }, msUntilKstMidnight(now()));
    timer.unref();
  };
  arm();
  return { stop: () => clearTimeout(timer) };
}
