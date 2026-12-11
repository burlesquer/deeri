import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

/**
 * 우리카드 화면의 "모양"만 흉내 낸 로컬 사이트. 실제 사이트의 동작을 보증하지는 않는다.
 * 로그인·보안 키패드·카드 선택·조회·가맹점 상세 호출이 수집기 코드와 맞물려 도는지를 본다.
 * 카드 목록(표 #tb_H2BIM204P03, 링크 a.H2BIM204P03info, 선택 표시 span#cardNo)은 실제 화면의 구조를 따랐다.
 */

const page = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8');

export interface HistoryQuery {
  card: string;
  from: string;
  to: string;
  max: string;
}

export interface MockSite {
  origin: string;
  loginUrl: string;
  historyUrl: string;
  authAttempts: { id: string; pw: string }[];
  historyQueries: HistoryQuery[];
  merchantLookups: string[];
  securityPageHits: number;
  logouts: number;
  close(): Promise<void>;
}

export interface MockSiteOptions {
  loginId: string;
  password: string;
}

const NOVEMBER_ROWS = 60;

function novemberRows(): Record<string, string>[] {
  const rows = Array.from({ length: NOVEMBER_ROWS }, (_unused, i) => ({
    APV_DY_8: `202611${String(1 + (i % 28)).padStart(2, '0')}`,
    APV_NO_8: String(30000000 + i),
    APV_MCH_NM_40: ` 가맹점${i} `,
    APV_AM_10: String(1000 + i * 10),
    // 1번은 전액 취소, 2번은 부분 취소
    CAN_AM_10: i === 1 ? String(1000 + i * 10) : i === 2 ? '500' : '0',
    APV_MCH_NO_9: `M${i}`,
  }));
  const otherMonth = {
    APV_DY_8: '20261031',
    APV_NO_8: '39999999',
    APV_MCH_NM_40: '지난달',
    APV_AM_10: '7777',
    CAN_AM_10: '0',
    APV_MCH_NO_9: 'M999',
  };
  return [...rows, otherMonth];
}

function rowsFor(query: HistoryQuery): Record<string, string>[] {
  if (query.card !== 'C2') {
    return [
      {
        APV_DY_8: `${query.from.replace(/\./g, '').slice(0, 6)}05`,
        APV_NO_8: '66666666',
        APV_MCH_NM_40: 'OTHER PERSON',
        APV_AM_10: '99000',
        CAN_AM_10: '0',
        APV_MCH_NO_9: 'MX',
      },
    ];
  }
  if (query.from === '2026.11.01') return novemberRows();
  if (query.from === '2026.12.01') {
    return [
      { APV_DY_8: '20261202', APV_NO_8: '40000001', APV_MCH_NM_40: '십이월식당', APV_AM_10: '9000', CAN_AM_10: '0', APV_MCH_NO_9: 'MD1' },
      { APV_DY_8: '20261205', APV_NO_8: '40000002', APV_MCH_NM_40: '십이월카페', APV_AM_10: '4500', CAN_AM_10: '0', APV_MCH_NO_9: 'MD2' },
    ];
  }
  return [];
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function send(response: ServerResponse, status: number, type: string, body: string, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, ...headers });
  response.end(body);
}

function redirect(response: ServerResponse, location: string, headers: Record<string, string> = {}): void {
  response.writeHead(302, { location, ...headers });
  response.end();
}

export async function startMockSite(options: MockSiteOptions): Promise<MockSite> {
  const state = {
    authAttempts: [] as { id: string; pw: string }[],
    historyQueries: [] as HistoryQuery[],
    merchantLookups: [] as string[],
    securityPageHits: 0,
    logouts: 0,
  };
  const loggedIn = (request: IncomingMessage): boolean => (request.headers.cookie ?? '').includes('sid=ok');

  async function merchantInfo(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const outer = JSON.parse(await readBody(request)) as { eaiSendVo: { eaiReqMap: string } };
    const row = JSON.parse(outer.eaiSendVo.eaiReqMap) as Record<string, string>;
    state.merchantLookups.push(row.APV_NO_8 ?? '');
    const wellFormed =
      request.headers['proworks-body'] === 'Y' && row.PRN_NO_13 !== undefined && row.PRN_NO_13 === row.APV_MCH_NO_9;
    const registered = row.APV_NO_8 !== '30000005';
    const eaiResMap =
      wellFormed && registered
        ? { RSP_CD_2: '00', BZCTG_NO_4: '5811', BZCTG_NM: '일반 한식' }
        : { RSP_CD_2: '99' };
    send(response, 200, 'application/json', JSON.stringify({ eaiResMap }));
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const route = url.pathname;
    if (route === '/H2BMM201S01.do') return send(response, 200, 'text/html', page('login.html'));
    if (route === '/auth') {
      const attempt = { id: url.searchParams.get('id') ?? '', pw: url.searchParams.get('pw') ?? '' };
      state.authAttempts.push(attempt);
      const accepted = attempt.id === options.loginId && attempt.pw === options.password;
      return accepted
        ? redirect(response, '/main.do', { 'set-cookie': 'sid=ok; Path=/' })
        : redirect(response, '/H2BMM201S01.do?fail=1');
    }
    if (route === '/main.do') return send(response, 200, 'text/html', page('main.html'));
    if (route === '/H1MMB205.do') {
      state.securityPageHits += 1;
      return send(response, 200, 'text/html', '<title>보안프로그램 설치</title>');
    }
    if (route === '/H2BCV204S01.do') {
      if (!loggedIn(request) || url.searchParams.get('expired') === '1') return redirect(response, '/H2BMM201S01.do');
      return send(response, 200, 'text/html', page('history.html'));
    }
    if (route === '/api/history') {
      const query: HistoryQuery = {
        card: url.searchParams.get('card') ?? '',
        from: url.searchParams.get('from') ?? '',
        to: url.searchParams.get('to') ?? '',
        max: url.searchParams.get('max') ?? '',
      };
      state.historyQueries.push(query);
      const all = rowsFor(query);
      const rows = all.slice(0, Number(query.max));
      return send(response, 200, 'application/json', JSON.stringify({ rows, total: `${all.length}건` }));
    }
    if (route === '/dcpc/yh2/bcv/bcv04/apvhisinq/searchMchInfo.pwkjson') {
      merchantInfo(request, response).catch(() => send(response, 500, 'text/plain', 'bad request'));
      return undefined;
    }
    if (route === '/logout') {
      state.logouts += 1;
      return redirect(response, '/H2BMM201S01.do', { 'set-cookie': 'sid=; Path=/; Max-Age=0' });
    }
    return send(response, 404, 'text/plain', 'not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  return Object.assign(state, {
    origin: base,
    loginUrl: `${base}/H2BMM201S01.do`,
    historyUrl: `${base}/H2BCV204S01.do`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  });
}
