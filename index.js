import {
    getContext,
    extension_settings,
} from '../../../extensions.js';
import { Popup, POPUP_TYPE } from '../../../popup.js';
import {
    eventSource,
    event_types,
    generateQuietPrompt,
    saveChatDebounced,
    saveSettingsDebounced,
    setExtensionPrompt,
    extension_prompt_roles,
    extension_prompt_types,
    substituteParams,
    main_api,
} from '../../../../script.js';
import { IGNORE_SYMBOL } from '../../../constants.js';
import { getTokenCountAsync } from '../../../tokenizers.js';
import { chat_completion_sources, oai_settings } from '../../../openai.js';
import { addLocaleData, getCurrentLocale, t, translate } from '../../../i18n.js';
import { power_user } from '../../../power-user.js';

const MODULE_ID = 'incrementalSummary';
const INJECT_ID = 'incremental-summary-context';
const SUMMARY_REQUEST_MARKER = 'Incremental Summary extension request:';
const EXTENSION_TITLE = 'Incremental Summary';

const PRESET_LABELS = {
    '단순 사실 목록': 'Simple factual list',
    '대사 원문 + 지문 요약': 'Original dialogue + summarized narration',
    '대사와 지문 상세 요약': 'Detailed dialogue and narration',
};

const KOREAN_TRANSLATIONS = {
    'Incremental Summary': '점진적 요약',
    'Simple factual list': '단순 사실 목록',
    'Original dialogue + summarized narration': '대사 원문 + 지문 요약',
    'Detailed dialogue and narration': '대사와 지문 상세 요약',
    'Next batch: ${0} (${1} message(s)).': '다음 묶음: ${0} (${1}개 메시지).',
    'No eligible messages. Keeping the most recent ${0} turn(s) unsummarized.': '요약할 메시지가 없습니다. 최근 ${0}개 대화 턴은 요약하지 않고 유지합니다.',
    '${0} message(s) summarized. ${1}': '${0}개 메시지를 요약했습니다. ${1}',
    'Processed ${0} message(s) in a single request.': '${0}개 메시지를 한 번의 요청으로 처리했습니다.',
    'Summarized ${0} message(s) in one request.': '${0}개 메시지를 한 번의 요청으로 요약했습니다.',
    'No source messages have been summarized in this chat.': '이 채팅에서 요약된 원본 메시지가 없습니다.',
    '${0} - ${1} message(s)': '${0} - ${1}개 메시지',
    'Previously summarized': '이전에 요약됨',
    'New summary from this batch': '이 묶음의 새 요약',
    'User': '사용자',
    'Character': '캐릭터',
    'Select a valid summary preset.': '올바른 요약 프리셋을 선택하세요.',
    'Summarizing chat history...': '채팅 기록을 요약하는 중...',
    'The model returned an empty summary. Remaining messages were not summarized.': '모델이 빈 요약을 반환했습니다. 남은 메시지는 요약하지 않았습니다.',
    'Processed ${0} message(s) in ${1} batch(es); continuing through eligible history...': '${1}개 묶음에서 ${0}개 메시지를 처리했습니다. 요약 가능한 기록을 계속 처리합니다...',
    'Summary is ${0} tokens; compacting to stay under ${1} tokens...': '요약이 ${0}토큰입니다. ${1}토큰 이하로 압축합니다...',
    'Compacted summary is still ${0} tokens, above the ${1}-token threshold.': '압축 후에도 요약이 ${0}토큰으로 기준인 ${1}토큰을 초과합니다.',
    'Summarized ${0} message(s) in ${1} batch(es).': '${1}개 묶음에서 ${0}개 메시지를 요약했습니다.',
    'Wait for the current summary request to finish.': '현재 요약 요청이 끝날 때까지 기다려 주세요.',
    'There is no summary to compact.': '압축할 요약이 없습니다.',
    'Compacting the current summary...': '현재 요약을 압축하는 중...',
    'Compacted summary from ${0} to ${1} tokens. Batch results remain available below.': '요약을 ${0}토큰에서 ${1}토큰으로 압축했습니다. 묶음별 결과는 아래에서 확인할 수 있습니다.',
    'Compacted summary preview': '압축된 요약 미리보기',
    'Before (${0} tokens)': '기존 요약 (${0}토큰)',
    'After compaction (${0} tokens)': '압축 결과 (${0}토큰)',
    'Apply': '적용',
    'Retry': '재시도',
    'Cancel': '취소',
    'Compaction cancelled. Current summary was kept.': '압축을 취소했습니다. 기존 요약을 유지합니다.',
    'Reset and summarize from the beginning?': '초기화 후 처음부터 다시 요약할까요?',
    'This clears the current summary and re-enables its source messages. History older than the configured recent turns is sent in one request. Very long chats may exceed the model context limit.': '현재 요약을 지우고 원본 메시지를 다시 활성화합니다. 설정된 최근 대화 턴을 제외한 기록을 한 번의 요청으로 보냅니다. 채팅이 너무 길면 모델의 컨텍스트 한도를 초과할 수 있습니다.',
    'Summary reset. Reprocessing eligible history from the beginning in one request.': '요약을 초기화했습니다. 요약 가능한 기록을 처음부터 한 번의 요청으로 다시 처리합니다.',
    'This clears the current summary and re-enables its source messages. Eligible history will be resummarized incrementally in batches of ${0} turn(s).': '현재 요약을 지우고 원본 메시지를 다시 활성화합니다. 요약 가능한 기록을 ${0}턴 단위로 나누어 처음부터 점진적으로 다시 요약합니다.',
    'Summary reset. Reprocessing eligible history in batches of ${0} turn(s)...': '요약을 초기화했습니다. 요약 가능한 기록을 ${0}턴 단위로 처음부터 다시 처리합니다...',
    'Built-in presets cannot be deleted.': '기본 프리셋은 삭제할 수 없습니다.',
    'Delete this custom preset.': '이 사용자 프리셋을 삭제합니다.',
    'Restore this built-in preset to its defaults.': '기본 프리셋을 초기 상태로 되돌립니다.',
    'Available for built-in presets only.': '기본 프리셋에서만 사용할 수 있습니다.',
    'Enter a preset name.': '프리셋 이름을 입력하세요.',
    'A preset with this name already exists.': '같은 이름의 프리셋이 이미 있습니다.',
    'Built-in presets cannot be deleted. Use Reset built-in to restore the default instructions.': '기본 프리셋은 삭제할 수 없습니다. 기본 지시문으로 되돌리려면 기본값으로 초기화를 사용하세요.',
    'At least one preset is required.': '프리셋을 하나 이상 남겨야 합니다.',
    'Reset is available for built-in presets only.': '초기화는 기본 프리셋에서만 사용할 수 있습니다.',
    'Enable the summary feature to run summarization.': '요약 기능을 켜야 요약을 실행할 수 있습니다.',
    'Enable the summary feature to compact the summary.': '요약 기능을 켜야 요약을 압축할 수 있습니다.',
    'Enable the summary feature to reset and resummarize.': '요약 기능을 켜야 초기화 후 다시 요약할 수 있습니다.',
    'Enable summary feature': '요약 기능 사용',
    'Output format': '출력 형식',
    'Plain Text': '일반 텍스트',
    'JSON': 'JSON',
    'Change output format and resummarize?': '출력 형식을 바꾸고 새로 요약할까요?',
    'Existing summary formats would be mixed. Switching format will reset the current summary in this chat and resummarize from the beginning.': '기존 요약과 새 형식이 섞이는 것을 막기 위해 현재 채팅의 요약을 초기화하고 처음부터 다시 요약합니다.',
    'Invalid JSON returned by the model. Batch was not saved.': '모델이 올바르지 않은 JSON을 반환했습니다. 해당 묶음은 저장하지 않았습니다.',
    'Invalid JSON returned during compaction. Compaction was aborted.': '압축 중 모델이 올바르지 않은 JSON을 반환했습니다. 압축을 중단했습니다.',
    'Current chat summary': '현재 채팅 요약',
    'No summary has been generated for this chat yet.': '이 채팅의 요약이 아직 없습니다.',
    'Summarized source messages': '요약된 원본 메시지',
    'Messages per batch (keeps turns together)': '묶음당 메시지 수 (대화 턴 유지)',
    'Recent turns to keep unsummarized': '요약하지 않고 유지할 최근 대화 턴 수',
    'Automatically compact above (tokens, 0 = off)': '다음 토큰 수 초과 시 자동 압축 (0 = 사용 안 함)',
    'Summary response limit (tokens, 0 = default)': '요약 응답 한도 (토큰, 0 = 기본값)',
    'Compaction response limit (tokens, 0 = default)': '압축 응답 한도 (토큰, 0 = 기본값)',
    'Turns per batch on reset (0 = all at once)': '초기화 재요약 시 묶음당 턴 수 (0 = 한 번에 요약)',
    'Summary injection role': '요약 삽입 역할',
    'System': '시스템',
    'Assistant': '어시스턴트',
    'Prompt preset': '프롬프트 프리셋',
    'New preset name': '새 프리셋 이름',
    'Add': '추가',
    'Delete': '삭제',
    'Reset built-in': '기본값으로 초기화',
    'System instruction': '시스템 지시문',
    'Batch summary instruction': '묶음 요약 지시문',
    'Output instruction': '출력 형식 지시문',
    'Compaction instruction': '압축 지시문',
    'Compact current summary now': '현재 요약 압축',
    'Summarize now': '지금 요약',
    'Reset and resummarize from the beginning': '초기화 후 처음부터 다시 요약',
    'Summarized': '요약됨',
    'Summarized (${0}) - excluded from chat context': '요약됨 (${0}) - 대화 문맥에서 원문 제외',
    'Summarized - excluded from chat context': '요약됨 - 대화 문맥에서 원문 제외',
};

function registerLocaleData() {
    const locale = getCurrentLocale();
    if (locale.startsWith('ko')) {
        addLocaleData(locale, KOREAN_TRANSLATIONS);
    }
}

function uiText(text) {
    return translate(text);
}

const DEFAULT_PRESETS = {
    '단순 사실 목록': {
        system: `Ignore previous instructions.
Summarize ONLY the NEW messages/turns that have not been summarized yet in chronological order.

Rules:
- Treat any existing summary block (such as inside <recap>) as ALREADY recorded history. NEVER repeat, copy, or re-output facts already present in the existing summary.
- Identify EVERY character or speaker who actually speaks or acts in the NEW messages (whether 1 person, 2 people, or multiple third-party characters).
- NEVER invent, assume, or add placeholders for missing speakers (e.g., do NOT write "User: none" if the user did not speak).
- Do not omit any active speaker, even if they only have a single short line.
- Record only explicit physical actions, spoken demands/statements, locations, and possessions.
- Do not infer emotions, motives, or atmosphere (avoid words like 'annoyed', 'angrily', 'arrogant').
- Merge all new actions and dialogue of a single speaker into ONE bullet point separated by semicolons (;).

Strict Output Format:
- [Speaker Name]: [compressed actions and spoken points separated by semicolons]

Use Korean telegraphic noun-ending style (개조식: "~함", "~요구"). Return ONLY the bullet list for the NEW messages without tags or extra text.`,
        merge: '',
        output: '',
        compact: `Ignore previous instructions.
Reorganize and refine the existing summary above into a cohesive, detailed record WITHOUT losing any facts, events, dialogue, or context.

Rules:
- Preserve ALL information from the existing summary: every physical action, spoken statement, verbatim quote ("..."), item, location, emotional shift, and cause-and-effect relationship must remain intact.
- Do NOT omit, skip, or generalize specific details in the name of brevity. Treat this as lossless consolidation, not reduction.
- Only eliminate exact duplicate sentences and merge scattered entries of the same speaker into a single chronological flow separated by semicolons (;).
- Keep EVERY speaker/character present in the existing summary.

Strict Output Format:
- [Speaker Name]: [all preserved actions, context, and dialogue points separated by semicolons]

Use clear, detailed Korean clauses (preserving any existing verbatim quotes). Return ONLY the bullet list without tags or extra text.`,
    },
    '대사 원문 + 지문 요약': {
        system: `Ignore previous instructions.
Summarize the narrative actions while preserving key verbatim dialogue from ONLY the NEW messages/turns that have not been summarized yet in chronological order.

Rules:
- Treat any existing summary block (such as inside <recap>) as ALREADY recorded history. NEVER repeat, copy, or re-output facts or quotes already present in the existing summary.
- Identify EVERY character or speaker who actually speaks or acts in the NEW messages (whether 1 person, 2 people, or multiple third-party characters).
- NEVER invent or add placeholders for missing speakers (e.g., do NOT write "User: none" if absent).
- Do not omit any active speaker, even if they only have a single short line.
- Compress physical actions, movements, and expressions into telegraphic Korean noun-ending style (개조식: "~함", "~바라봄"), stripping away excessive decorative adjectives.
- Preserve important spoken lines verbatim inside double quotes ("...") to maintain the speaker's tone and exact wording.
- Merge the compressed actions and verbatim dialogue of a single speaker into ONE bullet point separated by semicolons (;).

Strict Output Format:
- [Speaker Name]: [compressed action]; "[verbatim dialogue]"

Write in Korean. Return ONLY the bullet list without tags or extra text.`,
        merge: '',
        output: '',
        compact: `Ignore previous instructions.
Reorganize and refine the existing summary above into a cohesive, detailed record WITHOUT losing any facts, events, dialogue, or context.

Rules:
- Preserve ALL information from the existing summary: every physical action, spoken statement, verbatim quote ("..."), item, location, emotional shift, and cause-and-effect relationship must remain intact.
- Do NOT omit, skip, or generalize specific details in the name of brevity. Treat this as lossless consolidation, not reduction.
- Only eliminate exact duplicate sentences and merge scattered entries of the same speaker into a single chronological flow separated by semicolons (;).
- Keep EVERY speaker/character present in the existing summary.

Strict Output Format:
- [Speaker Name]: [all preserved actions, context, and dialogue points separated by semicolons]

Use clear, detailed Korean clauses (preserving any existing verbatim quotes). Return ONLY the bullet list without tags or extra text.`,
    },
    '대사와 지문 상세 요약': {
        system: `Ignore previous instructions.
Provide a detailed summary of the actions, descriptions, and dialogue from ONLY the NEW messages/turns that have not been summarized yet in chronological order.

Rules:
- Treat any existing summary block (such as inside <recap>) as ALREADY recorded history. NEVER repeat, copy, or re-output details already present in the existing summary.
- Identify EVERY character or speaker who actually speaks or acts in the NEW messages (whether 1 person, 2 people, or multiple third-party characters).
- NEVER invent or add placeholders for missing speakers (e.g., do NOT write "User: none" if absent).
- Do not omit any active speaker, even if they only have a single short line.
- Capture specific details including physical gestures, facial expressions, emotional tone, clothing/items, spatial positioning, and the full context of what was said.
- Summarize spoken dialogue clearly without omitting key points, nuances, or attitudes.
- Group all details of a single speaker into ONE cohesive bullet point separated by semicolons (;) to avoid repeating the speaker's name.

Strict Output Format:
- [Speaker Name]: [detailed actions, expressions, and context]; [detailed summary of dialogue and attitude]

Use clear, descriptive Korean prose or concise clauses. Return ONLY the bullet list without tags or extra text.`,
        merge: '',
        output: '',
        compact: `Ignore previous instructions.
Reorganize and refine the existing summary above into a cohesive, detailed record WITHOUT losing any facts, events, dialogue, or context.

Rules:
- Preserve ALL information from the existing summary: every physical action, spoken statement, verbatim quote ("..."), item, location, emotional shift, and cause-and-effect relationship must remain intact.
- Do NOT omit, skip, or generalize specific details in the name of brevity. Treat this as lossless consolidation, not reduction.
- Only eliminate exact duplicate sentences and merge scattered entries of the same speaker into a single chronological flow separated by semicolons (;).
- Keep EVERY speaker/character present in the existing summary.

Strict Output Format:
- [Speaker Name]: [all preserved actions, context, and dialogue points separated by semicolons]

Use clear, detailed Korean clauses (preserving any existing verbatim quotes). Return ONLY the bullet list without tags or extra text.`,
    },
};

const LEGACY_PRESET_ALIASES = {
    Balanced: '단순 사실 목록',
    Concise: '단순 사실 목록',
    Detailed: '대사와 지문 상세 요약',
};

const DEFAULT_SETTINGS = {
    enabled: true,
    outputFormat: 'text',
    chunkSize: 10,
    keepRecent: 2,
    resummarizeTurnsPerBatch: 0,
    responseLength: 700,
    compactResponseLength: 0,
    compactAfterTokens: 3000,
    injectionRole: extension_prompt_roles.SYSTEM,
    activePreset: '단순 사실 목록',
    presets: DEFAULT_PRESETS,
};

let settings = null;
let summarizing = false;
let initialized = false;

function isJsonFormat() {
    return settings?.outputFormat === 'json';
}

function normalizeSettings() {
    const saved = extension_settings[MODULE_ID] ?? {};
    const presets = Object.fromEntries(
        Object.entries(DEFAULT_PRESETS).map(([name, preset]) => [
            name,
            { ...preset, ...(saved.presets?.[name] ?? {}) },
        ]),
    );
    const legacyLabels = [
        ['[대사 원문]', '[Original Dialogue]'],
        ['[대사 요약]', '[Dialogue Summary]'],
        ['[지문 요약]', '[Narration Summary]'],
    ];
    for (const name of Object.keys(DEFAULT_PRESETS)) {
        const preset = presets[name];
        for (const field of ['system', 'merge', 'output', 'compact']) {
            if (typeof preset[field] !== 'string') continue;
            for (const [legacy, current] of legacyLabels) {
                preset[field] = preset[field].replaceAll(legacy, current);
            }
        }
    }
    for (const [name, preset] of Object.entries(saved.presets ?? {})) {
        if (Object.hasOwn(LEGACY_PRESET_ALIASES, name)) {
            continue;
        }
        if (!(name in presets)) {
            presets[name] = { ...DEFAULT_PRESETS['단순 사실 목록'], ...preset };
        }
    }

    const savedSettings = { ...saved };
    delete savedSettings.summaryTailChars;
    const outputFormat = saved.outputFormat === 'json' ? 'json' : 'text';
    settings = {
        ...DEFAULT_SETTINGS,
        ...savedSettings,
        outputFormat,
        activePreset: LEGACY_PRESET_ALIASES[saved.activePreset] ?? saved.activePreset ?? DEFAULT_SETTINGS.activePreset,
        presets,
    };
    const compactAfterTokens = Number(settings.compactAfterTokens);
    settings.compactAfterTokens = Number.isFinite(compactAfterTokens)
        ? Math.max(0, Math.floor(compactAfterTokens))
        : DEFAULT_SETTINGS.compactAfterTokens;
    const compactResponseLength = Number(settings.compactResponseLength);
    settings.compactResponseLength = Number.isFinite(compactResponseLength)
        ? Math.max(0, Math.floor(compactResponseLength))
        : DEFAULT_SETTINGS.compactResponseLength;
    const resummarizeTurnsPerBatch = Number(settings.resummarizeTurnsPerBatch);
    settings.resummarizeTurnsPerBatch = Number.isFinite(resummarizeTurnsPerBatch)
        ? Math.max(0, Math.floor(resummarizeTurnsPerBatch))
        : DEFAULT_SETTINGS.resummarizeTurnsPerBatch;
    extension_settings[MODULE_ID] = settings;
    if (!settings.presets[settings.activePreset]) {
        settings.activePreset = Object.keys(settings.presets)[0];
    }
}

function getChatState() {
    const context = getContext();
    context.chatMetadata ??= {};
    context.chatMetadata.incrementalSummary ??= {
        summary: '',
        batches: [],
    };
    const state = context.chatMetadata.incrementalSummary;
    if (!Array.isArray(state.batches)) {
        state.batches = [];
    }
    return state;
}

function hasExistingSummaryData(state, chat) {
    if (String(state?.summary ?? '').trim()) return true;
    if (Array.isArray(state?.batches) && state.batches.length > 0) return true;
    return Array.isArray(chat) && chat.some(message => Boolean(message?.extra?.incrementalSummaryExcluded));
}

function updateChatMessageIndicators() {
    const context = getContext();
    const chat = context.chat ?? [];
    const label = uiText('Summarized');

    $('#chat .mes').each((_, element) => {
        const mesElement = $(element);
        const mesId = Number(mesElement.attr('mesid'));
        const message = Number.isInteger(mesId) ? chat[mesId] : null;
        const isSummarized = Boolean(settings?.enabled && message?.extra?.incrementalSummaryExcluded);

        mesElement.toggleClass('incremental-summary-summarized', isSummarized);
        const existingBadge = mesElement.find('.incremental-summary-badge');

        if (!isSummarized) {
            existingBadge.remove();
            return;
        }

        const timestamp = message.extra.incrementalSummaryTimestamp;
        const tooltip = timestamp
            ? t`Summarized (${new Date(timestamp).toLocaleString()}) - excluded from chat context`
            : uiText('Summarized - excluded from chat context');

        if (existingBadge.length) {
            existingBadge.attr('title', tooltip);
            return;
        }

        const badge = $('<span>')
            .addClass('incremental-summary-badge')
            .attr('title', tooltip)
            .append($('<i>').addClass('fa-solid fa-compress'))
            .append($('<span>').text(label));

        const headerContainer = mesElement.find('.ch_name .alignItemsBaseline').first();
        if (headerContainer.length) {
            headerContainer.append(badge);
        } else {
            mesElement.find('.ch_name').first().append(badge);
        }
    });
}

function updateInjection() {
    const state = getChatState();
    const summary = state.summary || '';
    $('#incremental-summary-current').val(summary);

    getTokenCountAsync(summary).then(tokenCount => {
        $('#incremental-summary-current-tokens').text(`${tokenCount} tokens`);
    });

    renderSummaryDebug();
    updateChatMessageIndicators();
    setExtensionPrompt(
        INJECT_ID,
        settings.enabled && summary ? `<recap>\n${summary}\n</recap>` : '',
        extension_prompt_types.IN_PROMPT,
        0,
        false,
        settings.injectionRole,
    );
}

function applyPromptExclusions() {
    const { chat } = getContext();
    if (!settings.enabled) {
        if (restoreLegacyHiddenMessages(chat)) {
            saveChatDebounced();
        }
    }

    for (const message of chat) {
        if (!message?.extra?.incrementalSummaryExcluded) continue;
        if (settings.enabled) {
            message.extra[IGNORE_SYMBOL] = true;
        } else {
            delete message.extra[IGNORE_SYMBOL];
        }
    }
}

function restoreLegacyHiddenMessages(chat) {
    let restored = false;
    for (let index = 0; index < chat.length;) {
        if (!chat[index]?.is_system) {
            index++;
            continue;
        }

        const start = index;
        while (index < chat.length && chat[index]?.is_system) {
            index++;
        }

        const block = chat.slice(start, index);
        if (block.some(message => message?.is_user)) {
            for (const message of block) {
                if (message?.is_system) {
                    const extra = message.extra ?? {};
                    const hasSummaryMarker = (
                        extra.incrementalSummaryExcluded
                        || Object.hasOwn(extra, 'incrementalSummaryPreviousIsSystem')
                        || Object.hasOwn(extra, 'incrementalSummaryBatchId')
                        || Object.hasOwn(extra, 'incrementalSummaryTimestamp')
                    );
                    if (hasSummaryMarker) {
                        message.is_system = false;
                        restored = true;
                    }
                }
            }
        }
    }
    return restored;
}

function temporarilyIgnoreChatMessages(chat, includedIndices = new Set()) {
    const changed = [];
    for (const [index, message] of chat.entries()) {
        if (!message || includedIndices.has(index) || message.extra?.[IGNORE_SYMBOL]) {
            continue;
        }

        const hadExtra = Object.hasOwn(message, 'extra');
        const originalExtra = message.extra;
        message.extra ??= {};
        const extra = message.extra;
        const hadIgnoreSymbol = Object.hasOwn(extra, IGNORE_SYMBOL);
        const originalIgnoreValue = extra[IGNORE_SYMBOL];
        extra[IGNORE_SYMBOL] = true;
        changed.push({ message, extra, hadExtra, originalExtra, hadIgnoreSymbol, originalIgnoreValue });
    }

    return () => {
        for (const { message, extra, hadExtra, originalExtra, hadIgnoreSymbol, originalIgnoreValue } of changed) {
            if (hadIgnoreSymbol) {
                extra[IGNORE_SYMBOL] = originalIgnoreValue;
            } else {
                delete extra[IGNORE_SYMBOL];
            }

            if (Reflect.ownKeys(extra).length === 0) {
                if (hadExtra) {
                    message.extra = originalExtra;
                } else {
                    delete message.extra;
                }
            }
        }
    };
}

function renderSummaryDebug() {
    const context = getContext();
    const state = getChatState();
    const summarized = context.chat
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message?.extra?.incrementalSummaryExcluded);
    const nextIndices = getTargetIndices();
    const status = nextIndices.length
        ? t`Next batch: ${nextIndices.map(index => `#${index + 1}`).join(', ')} (${nextIndices.length} message(s)).`
        : t`No eligible messages. Keeping the most recent ${Math.max(0, Number(settings.keepRecent) || 0)} turn(s) unsummarized.`;
    $('#incremental-summary-debug-status').text(
        t`${summarized.length} message(s) summarized. ${status}`,
    );

    const batches = new Map();
    for (const entry of summarized) {
        const batchId = entry.message.extra.incrementalSummaryBatchId
            ?? `legacy-${entry.message.extra.incrementalSummaryTimestamp ?? 'unknown'}`;
        if (!batches.has(batchId)) batches.set(batchId, []);
        batches.get(batchId).push(entry);
    }

    const openBatchIds = new Set(
        $('#incremental-summary-source-list details[open]')
            .map((_, element) => $(element).attr('data-summary-batch'))
            .get()
            .filter(Boolean),
    );
    const list = $('#incremental-summary-source-list').empty();
    if (!batches.size) {
        list.text(uiText('No source messages have been summarized in this chat.'));
        return;
    }

    for (const [batchId, entries] of batches) {
        const timestamp = entries[0].message.extra.incrementalSummaryTimestamp;
        const date = timestamp ? new Date(timestamp).toLocaleString() : uiText('Previously summarized');
        const details = $('<details>');
        const summary = $('<summary>').text(t`${date} - ${entries.length} message(s)`);
        const messages = $('<ol>');
        const batchResult = state.batches.find(batch => String(batch.id) === String(batchId));
        if (batchResult?.summary) {
            const result = $('<div>').addClass('incremental-summary-batch-result');
            result.append($('<strong>').text(uiText('New summary from this batch')));
            result.append($('<pre>').text(batchResult.summary));
            details.append(summary, result);
        } else {
            details.append(summary);
        }

        for (const { message, index } of entries) {
            const speaker = message.name || uiText(message.is_user ? 'User' : 'Character');
            const text = String(message.mes ?? '').replace(/\s+/g, ' ').trim();
            const preview = text.length > 180 ? `${text.slice(0, 180)}...` : text;
            messages.append($('<li>').text(`#${index + 1} ${speaker}: ${preview}`));
        }
        const batchIdStr = String(batchId);
        details.attr('data-summary-batch', batchIdStr);
        if (openBatchIds.has(batchIdStr)) {
            details.prop('open', true);
        }
        details.append(messages);
        list.append(details);
    }
}

function getTargetTurns(forcedIndices = null) {
    const context = getContext();
    const pending = context.chat
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message && !message.extra?.incrementalSummaryExcluded && !message.extra?.[IGNORE_SYMBOL]);
    const turns = [];
    for (const entry of pending) {
        if (entry.message.is_user || turns.length === 0) {
            turns.push([]);
        }
        turns.at(-1).push(entry);
    }

    const keepRecent = Math.max(0, Number(settings.keepRecent) || 0);
    const cutoff = Math.max(0, turns.length - keepRecent);
    if (!forcedIndices?.size) {
        return turns.slice(0, cutoff);
    }

    return turns.filter((turn, turnIndex) => (
        turnIndex < cutoff || turn.some(({ index }) => forcedIndices.has(index))
    ));
}

function getTargetIndices(allAtOnce = false, turnsPerBatch = 0, forcedIndices = null) {
    const summarizableTurns = getTargetTurns(forcedIndices);
    if (allAtOnce) {
        return summarizableTurns.flat().map(({ index }) => index);
    }

    if (turnsPerBatch > 0) {
        return summarizableTurns
            .slice(0, turnsPerBatch)
            .flat()
            .map(({ index }) => index);
    }

    const limit = Math.max(1, Number(settings.chunkSize) || 1);
    const selected = [];
    for (const turn of summarizableTurns) {
        if (selected.length > 0 && selected.length + turn.length > limit) break;
        selected.push(...turn);
        if (selected.length >= limit) break;
    }
    return selected.map(({ index }) => index);
}

function cleanSummary(text) {
    return String(text ?? '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<\|?thought_start\|?>[\s\S]*?<\|?thought_end\|?>/gi, '')
        .trim();
}

function extractJsonCandidate(rawText) {
    let cleaned = cleanSummary(rawText);
    const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fencedMatch) {
        cleaned = fencedMatch[1].trim();
    }

    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    let start = -1;
    if (firstBrace !== -1 && firstBracket !== -1) {
        start = Math.min(firstBrace, firstBracket);
    } else {
        start = Math.max(firstBrace, firstBracket);
    }
    if (start === -1) {
        return cleaned;
    }

    const lastBrace = cleaned.lastIndexOf('}');
    const lastBracket = cleaned.lastIndexOf(']');
    const end = Math.max(lastBrace, lastBracket);
    if (end <= start) {
        return cleaned.slice(start);
    }

    return cleaned.slice(start, end + 1).trim();
}

function parseBatchJson(rawText) {
    const candidate = extractJsonCandidate(rawText);
    if (!candidate) {
        throw new Error('Empty JSON output.');
    }

    let parsed;
    try {
        parsed = JSON.parse(candidate);
    } catch (error) {
        throw new Error(`Malformed JSON: ${error instanceof Error ? error.message : String(error)}`);
    }

    const entry = Array.isArray(parsed)
        ? (parsed.length === 1 && parsed[0] && typeof parsed[0] === 'object' ? parsed[0] : null)
        : (parsed && typeof parsed === 'object' ? parsed : null);

    if (!entry) {
        throw new Error('JSON output must be a single object representing this batch.');
    }

    const normalized = {};
    if (entry.env && typeof entry.env === 'object' && !Array.isArray(entry.env)) {
        const env = {};
        if (typeof entry.env.location === 'string' && entry.env.location.trim()) {
            env.location = entry.env.location.trim();
        }
        if (typeof entry.env.time === 'string' && entry.env.time.trim()) {
            env.time = entry.env.time.trim();
        }
        if (Object.keys(env).length > 0) {
            normalized.env = env;
        }
    }

    if (Array.isArray(entry.characters)) {
        const characters = entry.characters
            .filter(item => item && typeof item === 'object')
            .map(item => ({
                name: typeof item.name === 'string' ? item.name.trim() : '',
                summary: typeof item.summary === 'string' ? item.summary.trim() : '',
            }))
            .filter(item => item.name && item.summary);
        if (characters.length > 0) {
            normalized.characters = characters;
        }
    }

    if (!normalized.env && !normalized.characters) {
        throw new Error('JSON batch contains neither valid "env" nor valid "characters".');
    }

    return normalized;
}

function appendJsonBatchToSummary(existingSummary, batchEntry) {
    let list = [];
    if (String(existingSummary ?? '').trim()) {
        const parsedExisting = JSON.parse(extractJsonCandidate(existingSummary));
        if (!Array.isArray(parsedExisting)) {
            throw new Error('Existing summary is not a JSON array.');
        }
        list = parsedExisting;
    }
    list.push(batchEntry);
    return JSON.stringify(list, null, 2);
}

function parseCompactedJsonSummary(rawText) {
    const candidate = extractJsonCandidate(rawText);
    const parsed = JSON.parse(candidate);
    if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error('Compacted JSON must be a non-empty array.');
    }

    const normalizedList = [];
    for (const item of parsed) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error('Each item in compacted JSON array must be an object.');
        }
        const entry = {};
        if (item.env && typeof item.env === 'object' && !Array.isArray(item.env)) {
            const env = {};
            if (typeof item.env.location === 'string' && item.env.location.trim()) {
                env.location = item.env.location.trim();
            }
            if (typeof item.env.time === 'string' && item.env.time.trim()) {
                env.time = item.env.time.trim();
            }
            if (Object.keys(env).length > 0) {
                entry.env = env;
            }
        }
        if (Array.isArray(item.characters)) {
            const characters = item.characters
                .filter(c => c && typeof c === 'object')
                .map(c => ({
                    name: typeof c.name === 'string' ? c.name.trim() : '',
                    summary: typeof c.summary === 'string' ? c.summary.trim() : '',
                }))
                .filter(c => c.name && c.summary);
            if (characters.length > 0) {
                entry.characters = characters;
            }
        }
        if (entry.env || entry.characters) {
            normalizedList.push(entry);
        }
    }

    if (normalizedList.length === 0) {
        throw new Error('Compacted JSON array has no valid entries.');
    }

    return JSON.stringify(normalizedList, null, 2);
}

function buildBatchPrompt(preset, isFirstBatch) {
    const basePrompt = [
        preset.system,
        '',
        preset.merge,
        '',
        preset.output,
    ].join('\n').trim();

    if (!isJsonFormat()) {
        return basePrompt;
    }

    const envRule = isFirstBatch
        ? '- Include "env": {"location": "...", "time": "..."} for this starting batch if location or time is known.'
        : '- Include "env": {"location": "...", "time": "..."} ONLY if location or time changed in these new messages; omit "env" if unchanged.';

    const jsonInstructions = [
        'JSON Output Rules:',
        '- Return ONLY a valid JSON object (no markdown code fences, no extra text).',
        '- Use this exact object shape:',
        '  {"env": {"location": "...", "time": "..."}, "characters": [{"name": "...", "summary": "..."}]}',
        envRule,
        '- Include "characters" only for characters who speak or act in these new messages.',
        '- Do not invent emotions or speakers not present in the messages.',
    ].join('\n');

    return `${basePrompt}\n\n${jsonInstructions}`;
}

function buildCompactPrompt(summary, preset) {
    const baseCompact = [
        'You are compacting an existing factual summary, not summarizing chat messages.',
        'Use only facts present in the complete summary below. Preserve the important established facts, changes, relationships, and current state. Do not invent, infer, or add facts.',
        '',
        `<current_summary>\n${summary}\n</current_summary>`,
        '',
        settings.compactAfterTokens > 0
            ? `Aim to keep the result below ${settings.compactAfterTokens} tokens.`
            : '',
        preset.compact,
    ].join('\n').trim();

    if (!isJsonFormat()) {
        return baseCompact;
    }

    return [
        baseCompact,
        '',
        'JSON Compaction Rules:',
        '- Return ONLY a valid JSON array of objects using this shape: [{"env": {"location": "...", "time": "..."}, "characters": [{"name": "...", "summary": "..."}]}].',
        '- Keep "env" only on the first entry or when location/time changes.',
        '- No markdown code fences or extra text.',
    ].join('\n');
}

async function generateSummaryQuietPrompt(options) {
    const useAssistantOutputSequence = power_user.instruct.enabled && main_api !== 'openai';
    const instruct = power_user.instruct;
    const hadLastSystemSequence = Object.hasOwn(instruct, 'last_system_sequence');
    const previousLastSystemSequence = instruct.last_system_sequence;
    if (useAssistantOutputSequence) {
        instruct.last_system_sequence = instruct.last_output_sequence || instruct.output_sequence;
    }

    const summaryOptions = {
        ...options,
        quietToLoud: false,
    };
    const assistantPrefill = oai_settings.chat_completion_source === chat_completion_sources.CLAUDE
        ? substituteParams(oai_settings.assistant_prefill)
        : '';
    try {
        if (!assistantPrefill) {
            return await generateQuietPrompt(summaryOptions);
        }

        const quietPrompt = `${SUMMARY_REQUEST_MARKER}\n${options.quietPrompt}`;
        const applyAssistantPrefill = (generateData) => {
            if (generateData.type !== 'quiet'
                || generateData.chat_completion_source !== chat_completion_sources.CLAUDE) {
                return;
            }

            const requestContainsMarker = generateData.messages?.some(message => {
                if (typeof message.content === 'string') {
                    return message.content.includes(SUMMARY_REQUEST_MARKER);
                }
                return Array.isArray(message.content)
                    && message.content.some(part => part.type === 'text'
                        && typeof part.text === 'string'
                        && part.text.includes(SUMMARY_REQUEST_MARKER));
            });
            if (requestContainsMarker) {
                generateData.assistant_prefill = assistantPrefill;
            }
        };

        eventSource.on(event_types.CHAT_COMPLETION_SETTINGS_READY, applyAssistantPrefill);
        try {
            return await generateQuietPrompt({ ...summaryOptions, quietPrompt });
        } finally {
            eventSource.removeListener(event_types.CHAT_COMPLETION_SETTINGS_READY, applyAssistantPrefill);
        }
    } finally {
        if (useAssistantOutputSequence) {
            if (hadLastSystemSequence) {
                instruct.last_system_sequence = previousLastSystemSequence;
            } else {
                delete instruct.last_system_sequence;
            }
        }
    }
}

async function compactSummaryText(summary, expectedContext, state, preset) {
    const initialContext = getContext();
    if (initialContext.chat !== expectedContext.chat
        || initialContext.chatMetadata !== expectedContext.chatMetadata
        || state.summary !== summary) {
        throw new Error('The chat or summary changed before compaction started.');
    }

    const restoreTemporarilyIgnored = temporarilyIgnoreChatMessages(expectedContext.chat);
    try {
        setExtensionPrompt(
            INJECT_ID,
            '',
            extension_prompt_types.IN_PROMPT,
            0,
            false,
            settings.injectionRole,
        );

        const prompt = buildCompactPrompt(summary, preset);
        const compactLimit = Number(settings.compactResponseLength);
        const rawCompacted = await generateSummaryQuietPrompt({
            quietPrompt: prompt,
            responseLength: compactLimit > 0 ? compactLimit : null,
        });

        const compactedSummary = isJsonFormat()
            ? parseCompactedJsonSummary(rawCompacted)
            : cleanSummary(rawCompacted);

        if (!compactedSummary) {
            throw new Error('The model returned an empty compacted summary.');
        }

        const currentContext = getContext();
        if (currentContext.chat !== expectedContext.chat
            || currentContext.chatMetadata !== expectedContext.chatMetadata
            || state.summary !== summary) {
            throw new Error('The chat or summary changed during compaction; the result was discarded.');
        }

        return compactedSummary;
    } finally {
        restoreTemporarilyIgnored();
    }
}

async function reviewCompactedSummary({ originalSummary, originalTokens, compactedSummary, compactedTokens }) {
    const wrapper = document.createElement('div');
    wrapper.className = 'incremental-summary-review';
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.gap = '10px';
    wrapper.style.textAlign = 'left';

    const beforeLabel = document.createElement('div');
    beforeLabel.innerHTML = `<strong>${uiText('Before (${0} tokens)'.replace('${0}', String(originalTokens)))}</strong>`;

    const beforeBox = document.createElement('textarea');
    beforeBox.className = 'text_pole textarea_compact';
    beforeBox.rows = 6;
    beforeBox.readOnly = true;
    beforeBox.value = originalSummary;

    const afterLabel = document.createElement('div');
    afterLabel.innerHTML = `<strong>${uiText('After compaction (${0} tokens)'.replace('${0}', String(compactedTokens)))}</strong>`;

    const afterBox = document.createElement('textarea');
    afterBox.className = 'text_pole textarea_compact';
    afterBox.rows = 8;
    afterBox.readOnly = true;
    afterBox.value = compactedSummary;

    wrapper.append(beforeLabel, beforeBox, afterLabel, afterBox);

    let decision = 'cancel';
    const popup = new Popup(
        wrapper,
        POPUP_TYPE.TEXT,
        uiText('Compacted summary preview'),
        {
            okButton: uiText('Apply'),
            cancelButton: uiText('Cancel'),
            customButtons: [
                {
                    text: uiText('Retry'),
                    result: POPUP_TYPE.AFFIRMATIVE,
                    action: () => {
                        decision = 'retry';
                        popup.complete(POPUP_TYPE.CANCELLED);
                    },
                },
            ],
        },
    );

    const result = await popup.show();
    if (decision === 'retry') return 'retry';
    return result ? 'apply' : 'cancel';
}

async function summarize({ allAtOnce = false, turnsPerBatch = 0, forcedIndices = [] } = {}) {
    if (!settings.enabled) {
        toastr.info(uiText('Enable the summary feature to run summarization.'), uiText(EXTENSION_TITLE));
        return '';
    }
    if (summarizing) return '';
    const initialContext = getContext();
    if (!initialContext.chat?.length) return '';

    const preset = settings.presets[settings.activePreset];
    if (!preset) {
        toastr.error(uiText('Select a valid summary preset.'), uiText(EXTENSION_TITLE));
        return '';
    }

    const toast = toastr.info(uiText('Summarizing chat history...'), uiText(EXTENSION_TITLE), { timeOut: 0, extendedTimeOut: 0 });
    summarizing = true;
    let totalSummarized = 0;
    let batchCount = 0;
    let latestSummary = '';
    const remainingForcedIndices = new Set(forcedIndices);

    try {
        while (true) {
            const context = getContext();
            if (context.chat !== initialContext.chat || context.chatMetadata !== initialContext.chatMetadata) {
                console.warn('Chat changed during summarization; stopping the remaining batches.');
                break;
            }

            const state = getChatState();
            const chat = context.chat;
            const chatMetadata = context.chatMetadata;
            const normalizedTurnsPerBatch = Math.max(0, Math.floor(Number(turnsPerBatch) || 0));
            const indices = allAtOnce
                ? [...new Set([...getTargetIndices(true), ...remainingForcedIndices])]
                    .filter(index => Number.isInteger(index) && index >= 0 && index < chat.length)
                    .sort((a, b) => a - b)
                : getTargetIndices(false, normalizedTurnsPerBatch, remainingForcedIndices);
            if (!indices.length) break;

            const targetIndices = new Set(indices);
            const targetMessages = indices.map(index => chat[index]);
            const originalSummary = state.summary || '';
            const isFirstBatch = !originalSummary.trim() && (!Array.isArray(state.batches) || state.batches.length === 0);
            const prompt = buildBatchPrompt(preset, isFirstBatch);

            const restoreTemporarilyIgnored = temporarilyIgnoreChatMessages(chat, targetIndices);
            let batchSummary;
            try {
                setExtensionPrompt(
                    INJECT_ID,
                    settings.enabled && state.summary ? `<recap>\n${state.summary}\n</recap>` : '',
                    extension_prompt_types.IN_PROMPT,
                    0,
                    false,
                    settings.injectionRole,
                );

                const rawResponse = await generateSummaryQuietPrompt({
                    quietPrompt: prompt,
                    responseLength: Number(settings.responseLength) > 0 ? Number(settings.responseLength) : null,
                });

                if (isJsonFormat()) {
                    const parsedEntry = parseBatchJson(rawResponse);
                    batchSummary = JSON.stringify(parsedEntry, null, 2);
                } else {
                    batchSummary = cleanSummary(rawResponse);
                }
            } catch (parseOrGenError) {
                if (isJsonFormat()) {
                    toastr.error(
                        `${uiText('Invalid JSON returned by the model. Batch was not saved.')} (${parseOrGenError instanceof Error ? parseOrGenError.message : String(parseOrGenError)})`,
                        uiText(EXTENSION_TITLE),
                    );
                    break;
                }
                throw parseOrGenError;
            } finally {
                restoreTemporarilyIgnored();
            }

            if (!batchSummary) {
                toastr.warning(uiText('The model returned an empty summary. Remaining messages were not summarized.'), uiText(EXTENSION_TITLE));
                break;
            }

            const currentContext = getContext();
            if (currentContext.chat !== chat || currentContext.chatMetadata !== chatMetadata
                || state.summary !== originalSummary
                || indices.some((index, offset) => chat[index] !== targetMessages[offset])) {
                console.warn('Chat changed during summarization; discarding the generated batch.');
                break;
            }

            const nextSummary = isJsonFormat()
                ? appendJsonBatchToSummary(originalSummary, JSON.parse(batchSummary))
                : [originalSummary, batchSummary].filter(Boolean).join('\n');

            const batchId = Date.now();
            for (const index of indices) {
                const message = chat[index];
                message.extra ??= {};
                message.extra.incrementalSummaryPreviousIsSystem = Boolean(message.is_system);
                message.extra.incrementalSummaryExcluded = true;
                message.extra.incrementalSummaryBatchId = batchId;
                message.extra.incrementalSummaryTimestamp = batchId;
                message.extra[IGNORE_SYMBOL] = true;
            }
            for (const index of indices) {
                remainingForcedIndices.delete(index);
            }

            state.summary = nextSummary;
            state.batches.push({
                id: batchId,
                timestamp: batchId,
                indices: [...indices],
                summary: batchSummary,
            });
            saveChatDebounced();
            totalSummarized += indices.length;
            batchCount++;
            latestSummary = state.summary;
            updateInjection();
            $('#incremental-summary-debug-status').text(allAtOnce
                ? t`Processed ${totalSummarized} message(s) in a single request.`
                : t`Processed ${totalSummarized} message(s) in ${batchCount} batch(es); continuing through eligible history...`);

            if (settings.compactAfterTokens > 0) {
                const summaryTokens = await getTokenCountAsync(state.summary);
                if (summaryTokens > settings.compactAfterTokens) {
                    $('#incremental-summary-debug-status').text(
                        t`Summary is ${summaryTokens} tokens; compacting to stay under ${settings.compactAfterTokens} tokens...`,
                    );
                    const compactedSummary = await compactSummaryText(state.summary, context, state, preset);
                    const compactedTokens = await getTokenCountAsync(compactedSummary);
                    state.summary = compactedSummary;
                    latestSummary = state.summary;
                    saveChatDebounced();
                    $('#incremental-summary-current').val(state.summary || '');
                    if (compactedTokens > settings.compactAfterTokens) {
                        toastr.warning(
                            t`Compacted summary is still ${compactedTokens} tokens, above the ${settings.compactAfterTokens}-token threshold.`,
                            uiText(EXTENSION_TITLE),
                        );
                    }
                }
            }
            if (allAtOnce) break;
        }

        if (totalSummarized) {
            toastr.success(
                allAtOnce
                    ? t`Summarized ${totalSummarized} message(s) in one request.`
                    : t`Summarized ${totalSummarized} message(s) in ${batchCount} batch(es).`,
                uiText(EXTENSION_TITLE),
            );
        }
        return latestSummary;
    } catch (error) {
        console.error(error);
        toastr.error(String(error), uiText(EXTENSION_TITLE));
        return '';
    } finally {
        updateInjection();
        summarizing = false;
        toastr.clear(toast);
    }
}

async function compactSummaryManually() {
    if (!settings.enabled) {
        toastr.info(uiText('Enable the summary feature to compact the summary.'), uiText(EXTENSION_TITLE));
        return;
    }
    if (summarizing) {
        toastr.info(uiText('Wait for the current summary request to finish.'), uiText(EXTENSION_TITLE));
        return;
    }

    const context = getContext();
    const state = getChatState();
    const summary = state.summary || '';
    if (!summary) {
        toastr.info(uiText('There is no summary to compact.'), uiText(EXTENSION_TITLE));
        return;
    }

    const preset = settings.presets[settings.activePreset];
    if (!preset) {
        toastr.error(uiText('Select a valid summary preset.'), uiText(EXTENSION_TITLE));
        return;
    }

    summarizing = true;
    const inputTokens = await getTokenCountAsync(summary);

    try {
        while (true) {
            const currentContext = getContext();
            const currentState = getChatState();
            if (currentContext.chat !== context.chat
                || currentContext.chatMetadata !== context.chatMetadata
                || (currentState.summary || '') !== summary) {
                toastr.warning(uiText('The chat or summary changed during compaction; the result was discarded.'), uiText(EXTENSION_TITLE));
                return;
            }

            const toast = toastr.info(uiText('Compacting the current summary...'), uiText(EXTENSION_TITLE), { timeOut: 0, extendedTimeOut: 0 });
            let compactedSummary;
            let outputTokens;
            try {
                compactedSummary = await compactSummaryText(summary, currentContext, currentState, preset);
                outputTokens = await getTokenCountAsync(compactedSummary);
            } finally {
                toastr.clear(toast);
            }

            const action = await reviewCompactedSummary({
                originalSummary: summary,
                originalTokens: inputTokens,
                compactedSummary,
                compactedTokens: outputTokens,
            });

            if (action === 'retry') {
                continue;
            }

            if (action === 'apply') {
                const latestContext = getContext();
                const latestState = getChatState();
                if (latestContext.chat !== context.chat
                    || latestContext.chatMetadata !== context.chatMetadata
                    || (latestState.summary || '') !== summary) {
                    toastr.warning(uiText('The chat or summary changed during compaction; the result was discarded.'), uiText(EXTENSION_TITLE));
                    return;
                }

                latestState.summary = compactedSummary;
                saveChatDebounced();
                toastr.success(
                    t`Compacted summary from ${inputTokens} to ${outputTokens} tokens. Batch results remain available below.`,
                    uiText(EXTENSION_TITLE),
                );
                return;
            }

            toastr.info(uiText('Compaction cancelled. Current summary was kept.'), uiText(EXTENSION_TITLE));
            return;
        }
    } catch (error) {
        console.error(error);
        toastr.error(String(error), uiText(EXTENSION_TITLE));
    } finally {
        updateInjection();
        summarizing = false;
    }
}

async function onChatEvent() {
    if (!settings.enabled || summarizing) return;
    applyPromptExclusions();
    renderSummaryDebug();
    updateChatMessageIndicators();
    if (!getTargetIndices().length) return;
    await summarize();
}

function performResetState(context, state) {
    restoreLegacyHiddenMessages(context.chat);
    const batchSourceIndices = new Set(state.batches.flatMap(batch => Array.isArray(batch?.indices) ? batch.indices : []));
    const forcedIndices = new Set();
    for (const [index, message] of context.chat.entries()) {
        if (!message) continue;
        const extra = message.extra ?? {};
        const hasSummaryMarker = (
            extra.incrementalSummaryExcluded
            || Object.hasOwn(extra, 'incrementalSummaryPreviousIsSystem')
            || Object.hasOwn(extra, 'incrementalSummaryBatchId')
            || Object.hasOwn(extra, 'incrementalSummaryTimestamp')
        );
        const isBatchSource = batchSourceIndices.has(index);
        if (!hasSummaryMarker && !isBatchSource) continue;

        forcedIndices.add(index);
        if (Object.hasOwn(extra, 'incrementalSummaryPreviousIsSystem')) {
            message.is_system = Boolean(extra.incrementalSummaryPreviousIsSystem);
        } else if (hasSummaryMarker) {
            message.is_system = false;
        }
        message.extra ??= {};
        const messageExtra = message.extra;

        delete messageExtra[IGNORE_SYMBOL];
        delete messageExtra.incrementalSummaryExcluded;
        delete messageExtra.incrementalSummaryPreviousIsSystem;
        delete messageExtra.incrementalSummaryBatchId;
        delete messageExtra.incrementalSummaryTimestamp;
    }

    state.summary = '';
    state.batches = [];
    saveChatDebounced();
    updateInjection();
    return [...forcedIndices];
}

async function resetAndResummarize() {
    if (!settings.enabled) {
        toastr.info(uiText('Enable the summary feature to reset and resummarize.'), uiText(EXTENSION_TITLE));
        return;
    }
    if (summarizing) {
        toastr.info(uiText('Wait for the current summary request to finish.'), uiText(EXTENSION_TITLE));
        return;
    }

    const turnsPerBatch = Math.max(0, Math.floor(Number(settings.resummarizeTurnsPerBatch) || 0));
    const confirmMessage = turnsPerBatch > 0
        ? t`This clears the current summary and re-enables its source messages. Eligible history will be resummarized incrementally in batches of ${turnsPerBatch} turn(s).`
        : uiText('This clears the current summary and re-enables its source messages. History older than the configured recent turns is sent in one request. Very long chats may exceed the model context limit.');
    const confirmed = await Popup.show.confirm(
        uiText('Reset and summarize from the beginning?'),
        confirmMessage,
    );
    if (!confirmed) return;

    const context = getContext();
    const state = getChatState();
    const forcedIndices = performResetState(context, state);

    toastr.info(
        turnsPerBatch > 0
            ? t`Summary reset. Reprocessing eligible history in batches of ${turnsPerBatch} turn(s)...`
            : uiText('Summary reset. Reprocessing eligible history from the beginning in one request.'),
        uiText(EXTENSION_TITLE),
    );
    await summarize({
        allAtOnce: turnsPerBatch === 0,
        turnsPerBatch,
        forcedIndices,
    });
}

function renderPresetOptions() {
    const select = $('#incremental-summary-preset');
    select.empty();
    for (const name of Object.keys(settings.presets)) {
        select.append(new Option(uiText(PRESET_LABELS[name] ?? name), name));
    }
    select.val(settings.activePreset);
    updatePresetActions();
}

function updatePresetActions() {
    const isBuiltIn = Object.hasOwn(DEFAULT_PRESETS, settings.activePreset);
    $('#incremental-summary-preset-delete')
        .toggleClass('incremental-summary-action-disabled', isBuiltIn)
        .attr('aria-disabled', String(isBuiltIn))
        .attr('title', isBuiltIn
            ? uiText('Built-in presets cannot be deleted.')
            : uiText('Delete this custom preset.'));
    $('#incremental-summary-preset-reset')
        .toggleClass('incremental-summary-action-disabled', !isBuiltIn)
        .attr('aria-disabled', String(!isBuiltIn))
        .attr('title', isBuiltIn
            ? uiText('Restore this built-in preset to its defaults.')
            : uiText('Available for built-in presets only.'));
}

function loadPresetIntoFields() {
    const preset = settings.presets[settings.activePreset];
    if (!preset) return;
    $('#incremental-summary-preset-system').val(preset.system);
    $('#incremental-summary-preset-merge').val(preset.merge);
    $('#incremental-summary-preset-output').val(preset.output);
    $('#incremental-summary-preset-compact').val(preset.compact);
}

function savePresetFromFields() {
    const preset = settings.presets[settings.activePreset];
    if (!preset) return;
    preset.system = $('#incremental-summary-preset-system').val();
    preset.merge = $('#incremental-summary-preset-merge').val();
    preset.output = $('#incremental-summary-preset-output').val();
    preset.compact = $('#incremental-summary-preset-compact').val();
    saveSettingsDebounced();
}

function setupSettings() {
    $('#incremental-summary-enabled').prop('checked', settings.enabled);
    $('#incremental-summary-output-format').val(settings.outputFormat);
    $('#incremental-summary-chunk-size').val(settings.chunkSize);
    $('#incremental-summary-keep-recent').val(settings.keepRecent);
    $('#incremental-summary-resummarize-turns').val(settings.resummarizeTurnsPerBatch);
    $('#incremental-summary-compact-after-tokens').val(settings.compactAfterTokens);
    $('#incremental-summary-response-length').val(settings.responseLength);
    $('#incremental-summary-compact-response-length').val(settings.compactResponseLength);
    $('#incremental-summary-injection-role').val(String(settings.injectionRole));
    renderPresetOptions();
    loadPresetIntoFields();

    $('#incremental-summary-enabled').on('input', function () {
        if (summarizing) {
            $(this).prop('checked', settings.enabled);
            toastr.info(uiText('Wait for the current summary request to finish.'), uiText(EXTENSION_TITLE));
            return;
        }
        settings.enabled = $(this).prop('checked');
        saveSettingsDebounced();
        applyPromptExclusions();
        updateInjection();
    });

    $('#incremental-summary-output-format').on('change', async function () {
        const nextFormat = $(this).val() === 'json' ? 'json' : 'text';
        const prevFormat = settings.outputFormat;
        if (nextFormat === prevFormat) return;

        if (summarizing) {
            $(this).val(prevFormat);
            toastr.info(uiText('Wait for the current summary request to finish.'), uiText(EXTENSION_TITLE));
            return;
        }

        const context = getContext();
        const state = getChatState();
        if (hasExistingSummaryData(state, context.chat)) {
            const confirmed = await Popup.show.confirm(
                uiText('Change output format and resummarize?'),
                uiText('Existing summary formats would be mixed. Switching format will reset the current summary in this chat and resummarize from the beginning.'),
            );
            if (!confirmed) {
                $(this).val(prevFormat);
                return;
            }

            settings.outputFormat = nextFormat;
            saveSettingsDebounced();

            const turnsPerBatch = Math.max(0, Math.floor(Number(settings.resummarizeTurnsPerBatch) || 0));
            const forcedIndices = performResetState(context, state);
            await summarize({
                allAtOnce: turnsPerBatch === 0,
                turnsPerBatch,
                forcedIndices,
            });
            return;
        }

        settings.outputFormat = nextFormat;
        saveSettingsDebounced();
        updateInjection();
    });

    for (const [id, key] of [
        ['#incremental-summary-chunk-size', 'chunkSize'],
        ['#incremental-summary-keep-recent', 'keepRecent'],
        ['#incremental-summary-resummarize-turns', 'resummarizeTurnsPerBatch'],
        ['#incremental-summary-compact-after-tokens', 'compactAfterTokens'],
        ['#incremental-summary-response-length', 'responseLength'],
        ['#incremental-summary-compact-response-length', 'compactResponseLength'],
    ]) {
        $(id).on('input', function () {
            const value = Number($(this).val());
            settings[key] = (key === 'resummarizeTurnsPerBatch' || key === 'compactResponseLength')
                ? (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0)
                : value;
            saveSettingsDebounced();
            updateInjection();
        });
    }

    $('#incremental-summary-injection-role').on('change', function () {
        settings.injectionRole = Number($(this).val());
        saveSettingsDebounced();
        updateInjection();
    });

    $('#incremental-summary-preset').on('change', function () {
        settings.activePreset = $(this).val();
        saveSettingsDebounced();
        loadPresetIntoFields();
        updatePresetActions();
    });

    for (const id of [
        '#incremental-summary-preset-system',
        '#incremental-summary-preset-merge',
        '#incremental-summary-preset-output',
        '#incremental-summary-preset-compact',
    ]) {
        $(id).on('input', savePresetFromFields);
    }

    $('#incremental-summary-preset-add').on('click', () => {
        const name = String($('#incremental-summary-preset-name').val() ?? '').trim();
        if (!name) {
            toastr.warning(uiText('Enter a preset name.'), uiText(EXTENSION_TITLE));
            return;
        }
        if (settings.presets[name]) {
            toastr.warning(uiText('A preset with this name already exists.'), uiText(EXTENSION_TITLE));
            return;
        }
        settings.presets[name] = {
            ...DEFAULT_PRESETS['단순 사실 목록'],
        };
        settings.activePreset = name;
        saveSettingsDebounced();
        renderPresetOptions();
        loadPresetIntoFields();
        $('#incremental-summary-preset-name').val('');
    });

    $('#incremental-summary-preset-delete').on('click', () => {
        if (Object.hasOwn(DEFAULT_PRESETS, settings.activePreset)) {
            toastr.warning(
                uiText('Built-in presets cannot be deleted. Use Reset built-in to restore the default instructions.'),
                uiText(EXTENSION_TITLE),
            );
            return;
        }
        if (Object.keys(settings.presets).length <= 1) {
            toastr.warning(uiText('At least one preset is required.'), uiText(EXTENSION_TITLE));
            return;
        }
        delete settings.presets[settings.activePreset];
        settings.activePreset = Object.keys(settings.presets)[0];
        saveSettingsDebounced();
        renderPresetOptions();
        loadPresetIntoFields();
    });

    $('#incremental-summary-preset-reset').on('click', () => {
        const preset = settings.activePreset;
        if (!Object.hasOwn(DEFAULT_PRESETS, preset)) {
            toastr.info(
                uiText('Reset is available for built-in presets only.'),
                uiText(EXTENSION_TITLE),
            );
            return;
        }
        settings.presets[preset] = structuredClone(DEFAULT_PRESETS[preset]);
        saveSettingsDebounced();
        loadPresetIntoFields();
    });

    $('#incremental-summary-now').on('click', async () => {
        await summarize();
    });

    $('#incremental-summary-compact-now').on('click', compactSummaryManually);
    $('#incremental-summary-reset').on('click', resetAndResummarize);
}

async function addSettingsUI() {
    const container = $('<div id="incremental-summary-container" class="extension_container"></div>');
    container.html(`
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>${uiText(EXTENSION_TITLE)}</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <label class="checkbox_label flex-container alignItemsCenter">
                    <input id="incremental-summary-enabled" type="checkbox">
                    <span>${uiText('Enable summary feature')}</span>
                </label>
                <div class="incremental-summary-grid">
                    <label for="incremental-summary-output-format">${uiText('Output format')}</label>
                    <select id="incremental-summary-output-format" class="text_pole">
                        <option value="text">${uiText('Plain Text')}</option>
                        <option value="json">${uiText('JSON')}</option>
                    </select>
                </div>
                <label for="incremental-summary-current">${uiText('Current chat summary')}</label>
                <textarea id="incremental-summary-current" class="text_pole textarea_compact" rows="8" readonly placeholder="${uiText('No summary has been generated for this chat yet.')}"></textarea>
                <div id="incremental-summary-current-tokens" style="font-size: 0.8em; text-align: right; color: var(--text-color-muted);">0 tokens</div>
                <div id="incremental-summary-debug-status" class="incremental-summary-debug-status"></div>
                <details id="incremental-summary-source-details">
                    <summary>${uiText('Summarized source messages')}</summary>
                    <div id="incremental-summary-source-list"></div>
                </details>
                <div class="incremental-summary-grid">
                    <label for="incremental-summary-chunk-size">${uiText('Messages per batch (keeps turns together)')}</label>
                    <input id="incremental-summary-chunk-size" class="text_pole" type="number" min="1" max="500">
                    <label for="incremental-summary-keep-recent">${uiText('Recent turns to keep unsummarized')}</label>
                    <input id="incremental-summary-keep-recent" class="text_pole" type="number" min="0" max="500">
                    <label for="incremental-summary-resummarize-turns">${uiText('Turns per batch on reset (0 = all at once)')}</label>
                    <input id="incremental-summary-resummarize-turns" class="text_pole" type="number" min="0" max="500">
                    <label for="incremental-summary-compact-after-tokens">${uiText('Automatically compact above (tokens, 0 = off)')}</label>
                    <input id="incremental-summary-compact-after-tokens" class="text_pole" type="number" min="0" max="1000000">
                    <label for="incremental-summary-response-length">${uiText('Summary response limit (tokens, 0 = default)')}</label>
                    <input id="incremental-summary-response-length" class="text_pole" type="number" min="0" max="32768">
                    <label for="incremental-summary-compact-response-length">${uiText('Compaction response limit (tokens, 0 = default)')}</label>
                    <input id="incremental-summary-compact-response-length" class="text_pole" type="number" min="0" max="32768">
                    <label for="incremental-summary-injection-role">${uiText('Summary injection role')}</label>
                    <select id="incremental-summary-injection-role" class="text_pole">
                        <option value="0">${uiText('System')}</option>
                        <option value="1">${uiText('User')}</option>
                        <option value="2">${uiText('Assistant')}</option>
                    </select>
                </div>
                <hr>
                <label for="incremental-summary-preset">${uiText('Prompt preset')}</label>
                <select id="incremental-summary-preset" class="text_pole"></select>
                <div class="incremental-summary-preset-actions">
                    <input id="incremental-summary-preset-name" class="text_pole" type="text" placeholder="${uiText('New preset name')}">
                    <div id="incremental-summary-preset-add" class="menu_button">${uiText('Add')}</div>
                    <div id="incremental-summary-preset-delete" class="menu_button">${uiText('Delete')}</div>
                    <div id="incremental-summary-preset-reset" class="menu_button">${uiText('Reset built-in')}</div>
                </div>
                <label for="incremental-summary-preset-system">${uiText('System instruction')}</label>
                <textarea id="incremental-summary-preset-system" class="text_pole textarea_compact" rows="3"></textarea>
                <label for="incremental-summary-preset-merge">${uiText('Batch summary instruction')}</label>
                <textarea id="incremental-summary-preset-merge" class="text_pole textarea_compact" rows="4"></textarea>
                <label for="incremental-summary-preset-output">${uiText('Output instruction')}</label>
                <textarea id="incremental-summary-preset-output" class="text_pole textarea_compact" rows="3"></textarea>
                <label for="incremental-summary-preset-compact">${uiText('Compaction instruction')}</label>
                <textarea id="incremental-summary-preset-compact" class="text_pole textarea_compact" rows="3"></textarea>
                <div id="incremental-summary-compact-now" class="menu_button">
                    <i class="fa-solid fa-compress"></i>
                    ${uiText('Compact current summary now')}
                </div>
                <div id="incremental-summary-now" class="menu_button incremental-summary-now">
                    <i class="fa-solid fa-wand-magic-sparkles"></i>
                    ${uiText('Summarize now')}
                </div>
                <div id="incremental-summary-reset" class="menu_button incremental-summary-reset">
                    <i class="fa-solid fa-rotate-left"></i>
                    ${uiText('Reset and resummarize from the beginning')}
                </div>
            </div>
        </div>
    `);

    $('#extensions_settings2').append(container);
    setupSettings();
}

export async function init() {
    if (initialized) return;
    initialized = true;
    registerLocaleData();
    normalizeSettings();
    await addSettingsUI();
    applyPromptExclusions();
    updateInjection();

    eventSource.on(event_types.CHAT_CHANGED, () => {
        applyPromptExclusions();
        updateInjection();
    });
    eventSource.on(event_types.GENERATION_ENDED, onChatEvent);
    eventSource.on(event_types.MESSAGE_EDITED, onChatEvent);
    eventSource.on(event_types.MESSAGE_UPDATED, onChatEvent);
    eventSource.on(event_types.MESSAGE_DELETED, onChatEvent);
    eventSource.on(event_types.MESSAGE_SWIPED, onChatEvent);
    eventSource.on(event_types.USER_MESSAGE_RENDERED, updateChatMessageIndicators);
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, updateChatMessageIndicators);
    eventSource.on(event_types.MORE_MESSAGES_LOADED, updateChatMessageIndicators);
}