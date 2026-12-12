# Incremental Summary 분석 보고서

- **작성일**: 2026-12-12
- **대상 SillyTavern 버전**: `1.19.1` (`package.json`)
- **대상 확장 버전**: `1.0.0` (`manifest.json`)
- **수정 가능 범위**: `public/scripts/extensions/third-party/incremental-summary/` 및 하위 폴더 (그 외 SillyTavern 소스는 읽기 전용)

---

## 1. SillyTavern 코어 연동 구조 분석

### 1.1 확장 로딩 및 활성화
- `public/scripts/extensions.js` (`activateExtensions`, `L568-L645` / `callExtensionHook`, `L406-L450`)
- `manifest.json`의 `"hooks": { "activate": "init" }` 설정에 따라 확장 JS 모듈의 `export async function init()`이 호출됨.
- 서버 측 확장 탐색(`src/endpoints/extensions.js`)은 `manifest.json` 기준으로 동작하며 `.md` 파일에는 영향을 받지 않음.

### 1.2 메시지 제외 (`IGNORE_SYMBOL`)
- `public/scripts/constants.js` (`L25`): `export const IGNORE_SYMBOL = Symbol.for('ignore');`
- 프롬프트 조립 시 제외 지점:
  - Text Completion: `public/script.js` `formatMessageHistoryItem()` (`L5841-L5843`)에서 `chatItem.extra?.[IGNORE_SYMBOL]`이면 빈 문자열 반환.
  - Chat Completion: `public/scripts/openai.js` `setOpenAIMessages()` (`L584-L587`)에서 `chat[j].extra?.[IGNORE_SYMBOL]`이면 건너뜀.
- **제약 사항**:
  1. `Symbol` 프로퍼티는 `JSON.stringify`로 직렬화되지 않으므로 채팅 저장/재로딩 시 유지되지 않음(`CHAT_CHANGED` 등에서 `incrementalSummaryExcluded`를 읽어 재적용 필요).
  2. `public/script.js` `coreChat` 필터(`L4496`)와 World Info 스캔용 `chatForWI`(`L4624`)는 `IGNORE_SYMBOL`을 필터링하지 않음. 따라서 `IGNORE_SYMBOL`이 설정된 메시지도 World Info 키워드 스캔 대상에 계속 포함됨.
  3. `public/script.js` `syncMesToSwipe()`(`L6939`) 및 `syncSwipeToMes()`(`L7015`)는 `structuredClone(extra)`를 수행하므로, 스와이프 전환 시 `extra[IGNORE_SYMBOL]`가 복사되지 않고 유실됨.

### 1.3 확장 프롬프트 주입 (`setExtensionPrompt`)
- `public/script.js` (`L8926-L8935`): `extension_prompts[key] = { value, position, depth, scan, role, filter }`
- `clearChat()`(`public/script.js` `L1590`) 시 `extension_prompts = {}`로 초기화되므로, `CHAT_CHANGED` 시점에 다시 등록해야 함.
- 위치별 처리:
  - `extension_prompt_types.IN_PROMPT` (`0`):
    - Text Completion: `afterScenarioAnchor`에 결합 (`public/script.js` `L4701`, `L4716`).
    - Chat Completion: `preparePromptsForChatCompletion()`(`public/scripts/openai.js` `L1449-L1467`)에서 수집 후 `populateChatCompletion()`(`L1305-L1307`)이 `injectToMain(prompt, 'end')`로 `main` 프롬프트 뒤에 배치.
  - `extension_prompt_types.IN_CHAT` (`1`):
    - 지정한 `depth`와 `role` 위치에 대화 히스토리 중간으로 삽입 (`public/script.js` `doChatInject`, `openai.js` `populationInjectionPrompts`).

### 1.4 Quiet 생성 파이프라인 (`generateQuietPrompt`)
- `public/script.js` (`L3084-L3118`): `Generate('quiet', ...)`를 호출.
- **프롬프트 구성 특성**:
  - 일반 채팅 생성과 동일하게 메인 시스템 프롬프트, 캐릭터 카드 필드(`description`, `personality`, `scenario`, `mesExamples`), 페르소나, Jailbreak/PHI, World Info(`skipWIAN: false` 기본값), Author's Note를 함께 포함함.
  - Chat Completion에서는 `PromptManager.getPromptCollection('quiet')`(`public/scripts/PromptManager.js` `L1516-L1553`)를 거치며, `injection_trigger`가 비어 있거나 `'quiet'`를 포함한 프롬프트는 모두 포함됨.
  - Claude 소스에서 `public/scripts/openai.js` (`L2876-L2881`)는 `type === 'quiet'`일 때 기본 `assistant_prefill`을 자동 적용하지 않음.
- **이벤트 및 잠금 특성**:
  - `Generate('quiet')` 종료 시 `unblockGeneration('quiet')`(`L5693`) → `activateSendButtons()`(`L7075`) → `hideStopButton()`(`L3532-L3538`)을 통해 `GENERATION_ENDED` 이벤트가 다시 발생함.
  - 그룹 채팅(`selected_group`)에서는 `public/scripts/group-chats.js` `generateGroupWrapper()`(`L945-L1080`)가 `is_group_generating = true` 상태로 `Generate()`를 호출하며, `finally`에서 `is_group_generating = false`를 복구하기 전에 `Generate()` 내부에서 `GENERATION_ENDED`가 먼저 발생함.

### 1.5 채팅 저장 (`saveChatDebounced`)
- `public/script.js` (`L7361-L7382`) → `saveChatConditional()`(`L9412-L9427`): 그룹 채팅이면 `saveGroupChat`, 개인 채팅이면 `saveChat` 호출.
- `chat_metadata`와 각 `chat[i]`(및 `extra`)가 함께 저장됨.

---

## 2. 현재 `incremental-summary` 확장 구조

### 2.1 파일 구성
- `manifest.json`: `Incremental Summary` v1.0.0, `loading_order: 20`, `hooks.activate: "init"`
- `style.css`: `#extensions_settings2` 내 설정 UI, 요약본 출력창, 디버그 배치 목록, 프리셋/실행 버튼 스타일
- `index.js` (1,067줄):
  - **로컬라이제이션 (`L35-L111`)**: `KOREAN_TRANSLATIONS`를 `addLocaleData`로 등록 (`ko*` 로케일 지원).
  - **설정/프리셋 (`L113-L202`, `L813-L974`)**: `enabled`, `chunkSize`(10), `keepRecent`(2), `responseLength`(700), `compactAfterTokens`(3000), `injectionRole`(SYSTEM=0), 프리셋 3종(`단순 사실 목록`, `대사 원문 + 지문 요약`, `대사와 지문 상세 요약`) 및 커스텀 프리셋 관리.
  - **채팅 상태 (`L204-L216`)**: `context.chatMetadata.incrementalSummary = { summary: '', batches: [] }`.
  - **요약 주입 (`L218-L230`)**: `<recap>\n...\n</recap>`를 `IN_PROMPT` depth `0`에 주입.
  - **대상 선별 (`L384-L411`)**: `getTargetIndices()`로 미요약·미제외 메시지를 유저 발화 기준 `turns`로 묶고, 최근 `keepRecent` 턴을 제외한 뒤 `chunkSize` 내에서 배치 선택.
  - **요약/압축/초기화 (`L420-L811`)**: `generateSummaryQuietPrompt`, `summarize`, `compactSummaryText`, `compactSummaryManually`, `resetAndResummarize`.
  - **이벤트 구독 (`L1058-L1066`)**: `CHAT_CHANGED`, `GENERATION_ENDED`, `MESSAGE_EDITED`, `MESSAGE_UPDATED`, `MESSAGE_DELETED`, `MESSAGE_SWIPED`.

---

## 3. 발견된 문제점 및 미완성 지점

| ID | 심각도 | 영역 | 현상 및 원인 | 관련 위치 |
|---|---|---|---|---|
| **ISSUE-01** | 높음 | 요약 프롬프트 중복 | `summarize()`가 주석(`L579-L588`)에서는 기존 요약을 넣지 않는다고 해두고, 실제로는 `L597-L604`에서 `state.summary`를 `setExtensionPrompt`로 계속 주입한 채 새 배치 요약을 생성하고 `L642`에서 기존 요약 뒤에 이어 붙임. 모델이 기존 요약을 참고/반복하면 내용이 중복 누적됨. | `index.js` `L577-L609`, `L642` |
| **ISSUE-02** | 높음 | 프롬프트 오염 / WI 스캔 | `generateQuietPrompt` 경로가 캐릭터 카드·메인 프롬프트·탈옥·Author's Note·World Info를 함께 보냄. 또한 `temporarilyIgnoreChatMessages()`가 `IGNORE_SYMBOL`을 걸어도 코어 `chatForWI`(`public/script.js` `L4624`)는 이를 거르지 않아 이미 요약된 과거 메시지 키워드로도 World Info가 발동됨. | `index.js` `L276-L310`, `L420-L477`, `L593-L613` |
| **ISSUE-03** | 높음 | 스와이프 처리 결함 | 코어 `syncMesToSwipe`/`syncSwipeToMes`가 `structuredClone(extra)`로 `extra`를 교체해 `IGNORE_SYMBOL`이 유실됨. 또한 `MESSAGE_SWIPED`가 `onChatEvent`에 바로 연결되어 있어 스와이프 탐색/전환 중 의도치 않은 자동 요약 또는 마커 불일치 발생 가능. | `index.js` `L1066`, `public/script.js` `L6939`, `L7015` |
| **ISSUE-04** | 높음 | 삭제/편집 정합성 | `state.batches`가 메시지 객체/ID가 아닌 배열 `indices`를 저장해 중간 메시지 삭제(`MESSAGE_DELETED`) 시 인덱스가 밀림. 이미 요약된 메시지 편집(`MESSAGE_EDITED`) 시 재요약이나 동기화가 이루어지지 않음. | `index.js` `L643-L648`, `L772-L800`, `L1063-L1065` |
| **ISSUE-05** | 중간 | 턴(`turns`) 계산 결함 | `getTargetIndices()`가 `entry.message.is_user \|\| turns.length === 0` 조건으로만 턴을 나눔. 유저 입력 없이 AI 발화가 연속되면(그룹 채팅/연속 생성) 전부 1턴으로 묶여 `keepRecent >= 1`일 때 요약이 전혀 트리거되지 않을 수 있음. | `index.js` `L384-L411` |
| **ISSUE-06** | 중간 | 그룹 채팅 타이밍 충돌 | 그룹 채팅에서 `GENERATION_ENDED`가 `generateGroupWrapper`의 `finally`(`is_group_generating = false`)보다 먼저 발생함. 이 시점에 `onChatEvent`가 `Generate('quiet')`를 호출하면 `selected_group && !is_group_generating` 분기를 우회해 상태가 꼬일 수 있음. | `index.js` `L745-L751`, `L1062`, `group-chats.js` `L1063-L1080` |
| **ISSUE-07** | 중간 | 레거시 복구 오작동 | `restoreLegacyHiddenMessages()`가 `!settings.enabled`일 때 `incrementalSummary` 마커가 없는 메시지까지 `is_user` 포함 `is_system` 블록을 전부 `is_system = false`로 변경해 다른 기능으로 숨긴 메시지를 건드릴 위험이 있음. | `index.js` `L234-L274` |
| **ISSUE-08** | 중간 | 삽입 위치/치환 방식 한계 | 요약문이 원문 구간 자리에 들어가지 않고 항상 `IN_PROMPT` 단일 블록으로만 주입됨. "채팅 이력 중간의 원문 일부를 요약문으로 대체"하는 요구에 맞는지 아키텍처 검토 필요. | `index.js` `L218-L230` |
| **ISSUE-09** | 낮음 | 재요약 컨텍스트 초과 | `resetAndResummarize()`가 `allAtOnce: true`로 전체 이력을 1회 요청으로 보내므로 긴 채팅에서는 컨텍스트 한도를 초과함. | `index.js` `L753-L811` |
| **ISSUE-10** | 낮음 | 입력 검증·ID·UX | 숫자 설정 입력 핸들러(`L880-L891`)에 범위/정수/NaN 검증 없음. `batchId`가 `Date.now()` 단일 값이라 1ms 내 충돌 가능. `summarize()` 다중 배치 실행 중 `#incremental-summary-current`가 루프 종료 시점에만 갱신됨. 에러 throw 문구 미번역. | `index.js` `L484`, `L628`, `L653-L693`, `L880-L891` |
