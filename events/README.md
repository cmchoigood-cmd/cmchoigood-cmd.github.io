# 오늘의 설문·이벤트 모아 (`/events/`)

공공기관·지자체가 여는 설문·경품 이벤트를 모아 보여 주는 정적 페이지입니다.
형제열쇠 홈페이지(`/index.html`)와는 완전히 분리되어 있으며, 이 폴더만 수정합니다.

- 라이브 URL: https://cmchoigood-cmd.github.io/events/
- 구성 파일
  - `index.html` — 화면 구조 + 스타일(인라인 CSS), 상단 자동 수집·반자동 응모 안내 배너, 빠른 복사 도우미(거주지·소감 프리셋·PC 북마클릿 생성기) 포함
  - `app.js` — 형태/조건 필터·검색·참여 완료(localStorage)·카드 배지(⚡ 반자동 추천 / 🔐 로그인 필요)·빠른 복사 도우미
  - `events.json` — 이벤트 데이터 (매일 갱신하는 유일한 파일)

## 자동 · 반자동 구분

- **자동**: 매일 오전 10시 정기 작업이 공공·기업·연구 설문·이벤트 목록을 자동 수집해 `events.json`을 갱신하고 마감된 항목을 정리합니다.
- **반자동**: 방문자가 '내 정보 빠른 복사 도우미' 또는 PC 북마클릿으로 이름·연락처·거주지·소감을 1클릭 복사·자동채움해 10초 만에 응모합니다.
- 카드 배지: `loginRequired: false` → `⚡ 반자동 추천` + `로그인 불필요`, `loginRequired: true` → `🔐 로그인 필요`.

## 화면 필터

- **형태**: 전체 / 설문(`survey`) / 경품·퀴즈(`prize`)
- **조건**(다중 선택 가능): ⚡ 반자동 추천(로그인 불필요, `loginRequired: false`) / 오늘 마감 / 당첨 100명+(`winners >= 100`)
- 위 묶음들과 검색어는 모두 함께(AND) 적용됩니다.
- 주최(`category`)는 카드의 기관명 줄(예: `🏛️ 양평군 · 공공·지자체`)에만 표시하고 별도 필터 행은 두지 않습니다.

## 내 정보 빠른 복사 도우미 · PC 북마클릿

- 이름·연락처·거주지·한줄 소감을 입력하면 이 브라우저 `localStorage`(`eventMoa.profile.v1`)에만 저장됩니다.
- 한줄 소감 프리셋 칩 4개를 누르면 소감 칸이 1클릭으로 채워집니다.
- **PC 브라우저 원클릭 자동채움(선택)**: 이름·연락처·한줄 소감을 입력하면 방문자의 `localStorage` 값으로 `javascript:` 북마클릿을 만들어 줍니다. 복사한 코드를 PC 크롬 북마크 URL에 저장해 두고 네이버폼·구글폼에서 클릭하면 이름(`name/성명/이름`), 연락처(`tel/phone/연락처/휴대폰`), 거주지(`주소/거주/지역`), 소감(`소감/의견/기타/memo`) 빈 칸을 자동으로 채웁니다(React/Vue 호환 native value setter + input/change 이벤트). 제출은 방문자가 직접 누릅니다.

## 매일 갱신 방법

1. 공공기관·지자체 공개 공고와 이벤트 모음(모아픽 `moapick24.com/c/survey/`, 한푼줍줍 `hanpun.xyz/h/public.html`, 경기도 여론조사 `survey.gg.go.kr` 등)을 확인합니다.
2. 각 이벤트의 **공식 페이지 또는 실제 설문 링크**를 열어 마감일·경품·당첨 인원·로그인 필요 여부를 확인한 뒤 `events.json`을 수정합니다.
3. `updatedAt`(KST ISO 8601)과 `baseDate`(YYYY-MM-DD)를 그날 날짜로 바꿉니다.
4. 마감이 지난 이벤트는 `events.json`에서 지우거나 그대로 두어도 화면에서 자동으로 제외됩니다.
5. 배포:
   ```bash
   cd sites/brother-key
   git add events
   git commit -m "events: 설문·이벤트 목록 갱신 (YYYY-MM-DD)"
   git push origin main
   ```
   - `index.html`, `assets/`, `robots.txt` 등 상위 폴더의 형제열쇠 파일은 건드리지 않습니다.

## `events.json` 필드

| 필드 | 설명 |
| --- | --- |
| `updatedAt` | 마지막 갱신 시각 (예: `2026-12-18T18:48:00+09:00`) — 헤더 배지에 표시 |
| `baseDate` | 기준일 `YYYY-MM-DD` |
| `events[].id` | 고유 ID (참여 완료 localStorage 키로 사용, 바꾸지 말 것) |
| `events[].category` | 주최 유형: `public` 공공·지자체 / `corporate` 기업·브랜드 / `research` 대학·연구 — 카드 기관명 줄 표시용 |
| `events[].eventType` | 이벤트 형태: `survey` 설문 / `prize` 경품·퀴즈 |
| `events[].title` | 이벤트 제목 |
| `events[].organizer` | 주관 기관 |
| `events[].prize` | 경품 요약 |
| `events[].winners` | 당첨 인원(숫자) — `당첨 100명+` 필터에 사용 |
| `events[].winnerNote` | 당첨 인원 표기 (예: `300명 추첨`) |
| `events[].estimatedMinutes` | 예상 소요 시간(분) |
| `events[].deadline` | 마감 시각 ISO 8601 (+09:00). D-day·오늘 마감 계산에 사용 |
| `events[].deadlineNote` | 마감 표기 (예: `12.20(일) 23:30`) |
| `events[].loginRequired` | `true`면 `로그인 필요` 배지 |
| `events[].loginNote` | 로그인/참여 방법 한 줄 설명 |
| `events[].targetBadge` | 카드 배지용 대상 (예: `전국민`, `서울·경기·인천`) |
| `events[].targetDetail` | 참여 대상 상세 |
| `events[].region` | 지역 (`전국`이 아니면 상세에 표시) |
| `events[].method` | 참여 방법 (예: `네이버 폼 (11문항)`) |
| `events[].url` | `응모하러 가기` 버튼이 여는 링크 (검증된 공식/설문 URL) |
| `events[].urlLabel` | 버튼 툴팁용 설명 |
| `events[].sourceUrl` | 선택: 공고 원문 링크 (있으면 카드에 보조 링크 표시) |
| `events[].sourceLabel` | 선택: 공고 원문 링크 이름 |
| `events[].announceDate` | 선택: 당첨 발표일 `YYYY-MM-DD` |
| `events[].notes` | 유의사항 한 줄 |

## 개인정보 원칙

- 이벤트 데이터와 HTML·JS·JSON 어디에도 운영자·방문자의 개인정보를 하드코딩하지 않습니다.
- 빠른 복사 도우미 입력값(이름·연락처·거주지·소감)과 `참여 완료` 체크는 방문자 브라우저의 `localStorage`에만 저장되며 외부로 전송되지 않습니다.
- 북마클릿은 방문자 브라우저 안에서만 값을 읽어 설문 페이지의 빈 칸에 채우며, 어디에도 전송하지 않습니다.
