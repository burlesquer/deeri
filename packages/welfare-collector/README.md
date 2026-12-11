# @deeri/welfare-collector

우리카드 기업 사이트에서 법인카드 이용내역을 읽어 오는 라이브러리. **Deeri 데스크톱 앱(Electron 메인 프로세스) 안에서**, 사용자의 PC에서, 사용자 본인의 계정으로 돈다.

- 서버에서 돌지 않는다. HTTP 서버도, 포트도, 토큰도 없다. 함수를 직접 부른다.
- 우리카드 아이디·비밀번호는 **그 PC 밖으로 나가지 않는다.** 앱은 수집한 결과(내역, 캡처)만 서버에 올린다.
- 브라우저를 내려받지 않는다. **PC에 이미 설치된 Edge 또는 Chrome**을 화면 없이(headless) 띄워 쓴다.
- 작업은 한 번에 하나씩, 들어온 순서대로 돈다(같은 PC에서 우리카드에 동시에 두 번 로그인하지 않게).

주고받는 값의 모양은 `packages/shared/src/welfare-collector.ts`에 있다.

## 쓰는 법

```ts
import { createCollector, findBrowser } from '@deeri/welfare-collector';

const collector = createCollector({
  userDataRoot: path.join(app.getPath('userData'), 'welfare-collector'),
  onNote: (note) => log.info(note), // 단계 이름만 온다
});

const verified = await collector.verify({ loginId, password, cardSuffix: '1234' });
const collected = await collector.collect({ credentials, month: '2026-11', today: '2026-12-09', knownApprovalNos });
const captured = await collector.capture({ credentials, month: '2026-11', today: '2026-12-09' });

await collector.dispose(); // 앱을 닫을 때
```

| | |
| --- | --- |
| `createCollector(options)` | 수집기를 만든다. |
| `collector.verify(credentials)` | 로그인 → 끝 4자리 카드 선택 확인 → 이번 달(KST) 조회까지 되는지 확인 |
| `collector.collect(request)` | `month` 한 달치 이용내역 + 새 승인 건의 업종 |
| `collector.capture(request)` | `month` 조회 화면 전체 캡처(`png: Uint8Array`) |
| `collector.busy` | 돌고 있거나 기다리는 작업이 있는지 |
| `collector.dispose()` | 돌던 작업을 중단하고, 기다리던 작업은 거절하고, 브라우저를 끝낸다. 그 뒤의 호출은 모두 `SITE_ERROR` |
| `findBrowser(env?, platform?)` | 이 PC에서 쓸 브라우저 경로. 없으면 `null` |

옵션(`CollectorOptions`):

| 이름 | 기본 | 설명 |
| --- | --- | --- |
| `userDataRoot` | (필수) | 이 폴더 아래에 작업마다 새 브라우저 프로필 폴더(`deeri-wc-*`)를 만들고 끝나면 지운다. |
| `driver` | `'wooricard'` | `'fake'`는 브라우저도 네트워크도 쓰지 않는 개발·테스트용 |
| `browserPath` | 자동 탐지 | 브라우저 실행 파일을 직접 지정한다. 지정한 파일이 없으면 다른 브라우저로 넘어가지 않고 `BROWSER_NOT_FOUND` |
| `jobTimeoutMs` | `240000` | 작업 하나(로그인~로그아웃)의 제한 시간. 넘기면 브라우저를 끝내고 `SITE_ERROR` |
| `onNote` | 없음 | `verify:start`, `login:ok`, `profile:removed` 같은 단계 이름만 받는다. 값은 절대 넘어가지 않는다. |

## 결과

세 작업 모두 **예외를 던지지 않는다.** 실패는 `{ ok: false, reason, detail }`로 돌아온다.

| `reason` | 뜻 |
| --- | --- |
| `LOGIN_FAILED` | 로그인 버튼을 누른 뒤에도 로그인 화면(화면 번호 `H2BMM201S01` + 로그인 폼)에 남아 있다. 우리카드에 실패 횟수가 쌓였다. **수집기는 절대 다시 시도하지 않는다.** |
| `CARD_NOT_FOUND` | 카드번호가 그 4자리로 **끝나는** 카드가 화면에 없다(또는 둘 이상이라 고를 수 없다). |
| `BROWSER_NOT_FOUND` | 이 PC에서 Edge/Chrome을 찾지 못했다. 로그인은 시도하지 않았다. |
| `SITE_ERROR` | 그 밖의 전부: 시간 초과, 화면 구조 변경, 세션 만료, 선택한 카드를 확인하지 못함, 그리드 없음, 수집기 종료 등 |

`detail`은 로그용 영어 문구이고, 내보내기 직전에 아이디·비밀번호·카드 끝자리를 한 번 더 가린다.

## 브라우저

`findBrowser`는 아래 순서로 찾아 처음 있는 것을 쓴다. Windows에서는 드라이브 문자를 적어 두지 않고 환경변수로 경로를 만든다.

| | 찾는 곳 |
| --- | --- |
| Windows | `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%LOCALAPPDATA%` 아래의 `Microsoft\Edge\Application\msedge.exe`, 그다음 같은 세 곳의 `Google\Chrome\Application\chrome.exe` |
| macOS | `/Applications`와 `~/Applications`의 Microsoft Edge, 그다음 Google Chrome |
| Linux | `microsoft-edge(-stable)`, `google-chrome(-stable)`, `chromium(-browser)`의 표준 설치 경로 |

Edge와 Chrome 모두 Chromium이라 같은 실행 인자·같은 헤드리스 모드(`--headless=new`)로 띄운다. Windows에는 Edge가 기본으로 들어 있어 대부분 따로 설치할 것이 없다.

## 보안 규칙

- **접속 주소 고정.** 로그인·내역 주소와 허용 출처(`https://pc.wooricard.com`)는 코드에 상수로 박혀 있다. 공개 API나 환경변수로는 바꿀 수 없다(테스트 전용 내부 옵션으로만 바뀐다).
- **출처 확인 후 입력.** 아이디를 넣기 전, 비밀번호를 넣기 전, 로그인 버튼을 누르기 전에 화면의 출처가 `https://pc.wooricard.com`인지 확인한다. 아니면 아무것도 입력하지 않고 `SITE_ERROR`. 내역 화면도 같은 출처일 때만 읽는다.
- **로그인은 작업마다 정확히 한 번.** 실패해도 다시 누르지 않는다(틀린 비밀번호를 되풀이하면 실제 계정이 잠긴다).
- **카드는 끝 4자리로만, 확인까지.** 카드번호 모양(`5532-****-****-1234`)의 마지막 네 자리가 같을 때만 고르고, 고른 뒤 화면의 선택 표시(`span#cardNo`)를 다시 읽어 맞는지 확인한 다음에야 조회한다. 확인이 안 되면 조회하지 않는다(다른 사람의 내역을 읽지 않기 위해서다).
- **아무것도 남기지 않는다.** 작업마다 `userDataRoot` 아래에 새 프로필 폴더를 만들고, 작업이 어떻게 끝나든(성공·실패·시간 초과·종료) 로그아웃 → 브라우저 종료 → 폴더 삭제 순으로 정리한다. 작업을 시작할 때는 지난 실행이 비정상 종료하며 남긴 폴더도 먼저 지운다. 아이디·비밀번호는 작업이 끝나면 어디에도 없다.
- **값을 기록하지 않는다.** 아이디, 비밀번호(글자·길이 포함), 카드 끝자리, 내역은 로그로 나가지 않는다. `onNote`에는 단계 이름과 개수만 간다.
- **값은 데이터로만.** 페이지에서 실행하는 자바스크립트에 밖에서 받은 값을 문자열로 이어 붙이지 않는다. 모든 값은 `embed.ts`의 `buildCall`을 거쳐 인자로만 들어간다.
- 브라우저는 샌드박스를 켠 채로 띄우고, 인증서 오류를 무시하지 않는다.

## 가짜 드라이버

`driver: 'fake'`는 정해진 결과를 돌려준다. 화면을 만들 때 쓴다.

- 비밀번호 `wrong` → `LOGIN_FAILED`, `site-error` → `SITE_ERROR`, `no-browser` → `BROWSER_NOT_FOUND`, 카드 끝자리 `0000` → `CARD_NOT_FOUND`
- 그 밖에는 `month`마다 항상 같은 내역 몇 건(`today`보다 뒤 날짜는 빼고)을 돌려준다. `knownApprovalNos`에 있는 승인번호는 업종이 `null`이다.
- 캡처는 달마다 색이 다른 16×16 PNG다.

## 테스트

```bash
npm run typecheck -w @deeri/welfare-collector
npm run test -w @deeri/welfare-collector
```

- 대부분의 테스트는 네트워크도 브라우저도 쓰지 않는다(브라우저 경로 후보, 프로필 폴더, 대기열, 수집기, 로그인 흐름의 순서·횟수, 가짜 드라이버, 날짜·파싱·카드 매칭·키패드 라벨 같은 순수 함수).
- `test/wooricard.browser.test.ts`는 PC에 Edge/Chrome이 있을 때만 돈다. `test/helpers/mockSite.ts`가 띄우는 **로컬 모의 사이트**를 상대로 로그인·키패드·카드 선택·조회·캡처·정리를 끝까지 돌려 본다. 브라우저가 없으면 건너뛴다.
- **자동 테스트는 실제 우리카드 사이트에 접속하지 않는다.** 모의 사이트의 카드 목록(`#tb_H2BIM204P03`, `a.H2BIM204P03info`, `span#cardNo`)은 실제 화면 구조를 따랐지만, 나머지는 예전 프로그램의 코드에서 읽어 낸 모양이다.

## 구조

```
src/
  index.ts           공개 API (createCollector, findBrowser)
  collector.ts       작업 대기열에 태우고, 어떤 식으로 끝나든 결과로 바꿔 준다
  browser.ts         설치된 Edge/Chrome 찾기
  lib/               직렬 대기열, 비밀 값 가리기
  drivers/
    driver.ts        Driver 인터페이스
    fake.ts, png.ts  가짜 드라이버
    wooricard/
      index.ts       작업 흐름(브라우저 찾기 → 프로필 → 로그인 → 일 → 로그아웃 → 닫기 → 프로필 삭제)
      session.ts     브라우저 준비(보안 화면 차단, 보안 프로그램 스텁, 클릭·입력·대기)
      profileDir.ts  작업용 프로필 폴더 만들기·지우기·쓸어내기
      login.ts       로그인(출처 확인, 한 번만 제출)·팝업 닫기·로그아웃
      transkey.ts    보안 키패드 입력        transkeyLabels.ts  라벨·키 찾기(순수)
      history.ts     카드 선택·확인·조회·그리드 읽기·업종 조회
      pageState.ts   로그인 화면 판정·출처 확인(순수)
      cardMatch.ts   끝 4자리 매칭(순수)     dates.ts  조회 기간(순수)
      rows.ts        그리드 줄 → 내역(순수)  embed.ts  값 안전하게 넣기(순수)
```
