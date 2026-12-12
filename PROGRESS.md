# Incremental Summary 개발 진척 상황

- **최종 업데이트**: 2026-12-12
- **현재 단계**: 초기화 재요약 턴 단위 배치 기능 구현 완료
- **상세 분석 참고**: [ANALYSIS.md](./ANALYSIS.md)

## 진척 요약
- 전체 작업: `12`개
- 완료: `2`개 / 진행 중: `0`개 / 대기: `10`개

---

## 1. 아키텍처 / 동작 방식 결정 사항

작업 시작 전 또는 진행 중 확정할 설계 항목입니다.

- [ ] **요약문 삽입 방식 결정** (`ISSUE-08`)
  - 옵션 A: 기존 `IN_PROMPT` 누적 요약 방식 유지 (안정화 중심)
  - 옵션 B: 채팅 이력 구간별 `IN_CHAT` 주입 또는 요약 구간 원문 위치 대체 방식 도입
- [ ] **요약 트리거 조건 정리** (`ISSUE-05`, `ISSUE-06`)
  - 자동 실행 조건(턴 수 / 토큰 수 / 메시지 수), 그룹 채팅 및 스와이프 시 동작 정책 확정
- [ ] **요약 API 호출 방식 정리** (`ISSUE-02`)
  - `generateQuietPrompt` 유지 + 컨텍스트 격리 vs `generateRaw` 등 독립 프롬프트 호출 검토

---

## 2. 작업 백로그 (Checklist)

상태 표기: `[ ]` 대기 · `[/]` 진행 중 · `[x]` 완료 · `[-]` 보류/제외

### Phase 0. 분석 및 기준 수립
- [x] **TASK-00**: SillyTavern 코어 및 `incremental-summary` 현재 코드 전수 분석 및 문서화 (`2026-12-12`)

### Phase 1. 핵심 치명 버그 수정
- [ ] **TASK-01** (`ISSUE-01`): 요약 요청 중 기존 `<recap>` 중복 주입 제거 또는 역할 분리 (중복 요약 방지)
- [ ] **TASK-02** (`ISSUE-02`): 요약/압축 호출 시 불필요한 캐릭터 설정·메인 프롬프트·World Info 스캔 오염 차단
- [ ] **TASK-03** (`ISSUE-03`): `MESSAGE_SWIPED` 시 `IGNORE_SYMBOL` 재적용 및 스와이프 중 자동 요약/마커 충돌 방지
- [ ] **TASK-04** (`ISSUE-04`): `MESSAGE_DELETED` 시 `batches.indices` 인덱스 보정 및 `MESSAGE_EDITED` 시 요약 정합성 처리
- [ ] **TASK-05** (`ISSUE-07`): `restoreLegacyHiddenMessages()`가 `incrementalSummary` 무관 메시지의 `is_system`을 건드리지 않도록 제한

### Phase 2. 트리거·턴·그룹 채팅 안정화
- [ ] **TASK-06** (`ISSUE-05`): `getTargetIndices()` 턴 계산 보완 (AI 연속 발화, 중간 제외 메시지 존재 시 동작 검증)
- [ ] **TASK-07** (`ISSUE-06`): 그룹 채팅 `GENERATION_ENDED` 타이밍(`is_group_generating`) 충돌 회피 처리
- [ ] **TASK-08** (`ISSUE-08`): 확정된 설계에 따른 요약문 치환/삽입 위치 구현

### Phase 3. 기능 완성 및 UX 개선
- [x] **TASK-09** (`ISSUE-09`): `resetAndResummarize()` 긴 채팅 대응 (배치 단위 재요약 옵션 또는 분할 처리) — `resummarizeTurnsPerBatch` 설정 추가 (`0 = 한 번에 요약`, `N > 0 = N턴씩 점진적 재요약`, `2026-12-12`)
- [ ] **TASK-10** (`ISSUE-10`): 숫자 입력값 검증, 고유 `batchId` 생성, 진행 중 요약 UI 실시간 갱신, 에러 메시지 한국어 번역 보완
- [ ] **TASK-11**: 실사용 시나리오 검증 (1:1 채팅, 그룹 채팅, 스와이프, 메시지 삭제/편집, 비활성화/재활성화, 새로고침 후 상태 복원)

---

## 3. 작업 로그 (Work Log)

### 2026-12-12
- **수행 내용**:
  - SillyTavern(`1.19.1`)의 `IGNORE_SYMBOL`, `setExtensionPrompt`, `generateQuietPrompt`, `PromptManager`, 스와이프/삭제/그룹 채팅 이벤트 흐름 분석.
  - `incremental-summary` (`manifest.json`, `style.css`, `index.js`) 구조 검토 및 10건의 주요 이슈(`ISSUE-01`~`ISSUE-10`) 식별.
  - `ANALYSIS.md` 및 `PROGRESS.md` 생성.
  - **TASK-09 구현**: `resummarizeTurnsPerBatch` 설정(`0`이면 기존처럼 한 번에 요약, `N > 0`이면 `N`턴 단위로 점진적 재요약) 추가 (`index.js` 설정 UI/정규화/번역/`getTargetTurns`/`summarize`/`resetAndResummarize`).
  - **배치 진행 중 UI 실시간 갱신**: 분할 요약/재요약 실행 중 각 배치가 끝날 때마다 `updateInjection()`을 호출해 현재 요약본과 `요약된 원본 메시지` 목록을 즉시 반영하고, 열려 있던 배치 `<details>` 상태를 유지하도록 개선.
  - **채팅창 메시지 시각적 상태 표시**: `updateChatMessageIndicators()` 및 CSS(`.incremental-summary-summarized`, `.incremental-summary-badge`) 추가. 요약되어 원문이 제외된 메시지에 좌측 강조선·텍스트 투명도 구분 및 `요약됨` 배지(요약 시각 툴팁 포함) 표시. `USER_MESSAGE_RENDERED`, `CHARACTER_MESSAGE_RENDERED`, `MORE_MESSAGES_LOADED`, `CHAT_CHANGED` 및 배치 완료 시 자동 동기화.
- **다음 예정**:
  - Phase 1~2 설계 방향 확정 후 `TASK-01`부터 순차 수정 진행.
