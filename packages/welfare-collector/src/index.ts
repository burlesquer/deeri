/**
 * @deeri/welfare-collector — Deeri 데스크톱 앱 안에서 도는 우리카드 수집기.
 *
 * 사용자의 PC에서, 사용자 본인의 계정으로, 그 PC에 설치된 Chrome/Edge를 써서
 * 법인카드 이용내역을 읽는다. 아이디·비밀번호는 이 PC 밖으로 나가지 않는다.
 */
import { createCollectorWithInternals, type Collector, type CollectorOptions } from './collector.js';

export type { Collector, CollectorOptions } from './collector.js';
export { browserCandidates, findBrowser, firstExisting } from './browser.js';

/** 접속 주소와 허용 출처는 우리카드로 고정이다. 여기서는 바꿀 방법이 없다. */
export function createCollector(options: CollectorOptions): Collector {
  return createCollectorWithInternals(options);
}
