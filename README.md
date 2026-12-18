# Deeri

바탕화면에 떠 있는 캐릭터에서 사내 업무 메뉴를 여는 데스크탑 앱.

내려받기: https://deeri-releases.s3.ap-northeast-2.amazonaws.com/index.html

## 메뉴

| 메뉴 | 하위 메뉴 |
|---|---|
| 복리후생비 | 사용내역 · 알람 · 계정 (관리자: 다운로드, 관리자 설정) |
| 아사나 | 회의실 예약 · 계정 |
| 메일플러그 | 연차 · 계정 |
| 자산 | 현황 (관리자: 취합, 관리자 설정) |
| 주차 | 신청 · 관리 |
| 팀 | 팀원 · 게시판 · 일정 |

## 구성

| 폴더 | 내용 |
|---|---|
| `apps/server` | API 서버. Fastify + SQLite |
| `apps/desktop` | 데스크탑 앱. Electron + React |
| `packages/shared` | 서버와 앱이 함께 쓰는 타입과 규칙 |
| `packages/welfare-collector` | 우리카드 결제내역 수집기 |
| `deploy` | 서버 배포 스크립트 (Docker, Caddy, AWS) |
| `site` | 다운로드 페이지 |

## 개발

Node 24 이상.

```
npm ci
npm run dev          # 개발 서버(8787) + 데스크탑 앱
npm run test         # 전체 테스트
npm run typecheck
```

서버 환경 변수는 `apps/server/.env.example` 참고. `.env`는 저장소에 올리지 않음.

### 목업 환경

우리카드와 Slack 없이 복리후생비·자산·주간보고서 화면을 끝까지 눌러 보는 환경. 개발 DB와 별개의 DB와 포트(8788) 사용.

```
npm run dev:mock     # 목업 서버 + 데스크탑 앱. 목업 DB가 비어 있으면 먼저 채움
npm run dev:mock:member  # 앱을 하나 더 띄움 (dev:mock을 켜 둔 채 다른 터미널에서 실행). 관리자와 팀원을 나란히 볼 때 사용
npm run dev:mock:member 2  # 팀원 앱을 더 띄움. 번호(1~9)마다 로그인을 따로 기억하고, 번호가 없으면 1번
npm run mock:reset   # 목업 DB와 캡처를 지우고 다시 채움 (dev:mock을 끈 뒤 실행)
npm run mock:fresh   # mock:reset과 같지만 처음 쓰는 팀처럼 채움: 취합 없음, 자산·주간보고서 비어 있음, 복후비는 내역·캡처·전월 잔액만
npm run mock:ready   # 지난달 장부가 mock_admin의 서명 하나만 남은 상태로 만듦
```

- 계정: `mock_admin`, `mock_member1`~`mock_member9`, `mock_requester`. 비밀번호는 모두 `deeri-mock-1234`. 서버가 시작할 때 목록과 상태를 출력.
- 이름과 카드번호는 모두 지어낸 값.
- 취합 자료: 복후비는 지난달이 진행 중이고 지지난달은 기한이 지남. 자산은 최근 취합의 기한이 지났고, 서명한 뒤 목록을 고친 사람이 있음. 주간보고서는 이번 주와 다시 연 지난주가 함께 진행 중이고, 그 앞 두 주는 마감됨.
- 목업 자료의 날짜는 채우는 순간이 기준. 오래돼서 신규 내역이나 진행 중인 취합이 없으면 `npm run mock:reset`으로 다시 채움.
- `127.0.0.1`에서만 열리고 `NODE_ENV=production`에서는 실행되지 않음.

## 운영

서버는 AWS EC2 한 대에서 Docker로 실행. 앞단의 Caddy가 https 처리. 데스크탑 앱은 설치 파일로 배포.

### 서버 배포

```
cp deploy/prod.conf.example deploy/prod.conf   # 처음 한 번. 실제 값 채우기
bash deploy/deploy.sh                          # Git Bash, Docker와 AWS 자격 증명 필요
```

- 이미지를 만들어 ECR에 올리고, 서버에서 새 이미지로 바꾼 뒤 `/health` 확인.
- `deploy/prod.conf`는 저장소에 올리지 않음.
- 비밀 값(`SLACK_BOT_TOKEN`, `WELFARE_SECRET_KEY`)은 AWS Parameter Store에만 보관. 코드와 이미지에는 없음.
- `HOLIDAY_API_KEY`(공공데이터포털 공휴일 키)는 같은 경로에 넣으면 읽는 선택 값. 없으면 날짜가 고정된 공휴일만 제공.
- `WELFARE_SECRET_KEY`는 DB의 팀 Slack 토큰과 카드번호를 암호화하는 키. **바꾸거나 지우면 저장된 값을 읽을 수 없음.**
- DB 마이그레이션은 서버가 뜰 때 자동.

### 앱 릴리스

1. `apps/desktop/package.json`의 `version` 올리기
2. `apps/desktop/release-notes.md`에 바뀐 점 쓰기 (앱이 업데이트를 알릴 때 보여 주는 글)
3. 커밋하고 `v<버전>` 태그 올리기 (예: `v0.1.2`)

태그가 올라가면 GitHub Actions가 Windows와 macOS 설치 파일을 만들어 릴리스 저장소(S3)에 올림. 한쪽만 다시 만들 때는 Actions 화면에서 직접 실행.

- 필요한 저장소 변수: `DEERI_API_URL`(운영 서버 주소, https), `AWS_RELEASE_ROLE_ARN`(릴리스 저장소에 올릴 수 있는 역할).
- 이미 올린 버전은 다시 올리지 않음. 버전을 올려야 함.
- 로컬에서 만들 때: `apps/desktop/.env.release`에 `MAIN_VITE_DEERI_API_URL=<운영 서버 주소>`를 적고 `npm run release -w @deeri/desktop`. 설치 파일만 만들려면 `npm run dist`(Windows), `npm run dist:mac`(Mac에서만).
- 설치본은 빌드할 때 넣은 서버 주소로만 접속. 주소가 바뀌면 다시 릴리스해야 함.

### 업데이트

- 설치된 앱은 켤 때와 4시간마다 새 버전 확인. 새 버전이 있으면 패치노트와 함께 알림.
- Windows: "업데이트"를 누르면 받아서 설치하고 다시 켜짐.
- macOS: Windows와 같음. 응용 프로그램 폴더에 설치돼 있어야 함.
- 로그인, 저장한 계정, 설정은 업데이트해도 남음.

### 다운로드 페이지

```
bash site/deploy.sh
```

내려받기 버튼은 릴리스 정보를 읽어 최신 설치 파일을 가리킴. 릴리스할 때 페이지를 다시 올릴 필요 없음.

## 알아 둘 것

- Windows 설치 파일에는 코드 서명 없음(SmartScreen 경고). macOS는 Developer ID 서명과 Apple 공증을 거침.
- macOS는 애플 실리콘(M1 이후)만 지원. 릴리스 전에 GitHub의 Mac에서 띄워 보지만, Gatekeeper 확인 창과 앱 안 업데이트는 실제 Mac에서 확인한 적 없음.
- 복리후생비, 메일플러그, 주차는 PC에 설치된 Chrome을 사용.
- 설치본과 개발 실행(`npm run dev`)은 같은 프로필 폴더를 사용. 개발 PC에서 설치본을 실행하면 개발 서버의 로그인이 풀림.
