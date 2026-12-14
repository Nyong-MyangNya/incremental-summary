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
    'Next batch: ${0} (${1} message(s), ~${2} source tokens).': '다음 묶음: ${0} (${1}개 메시지, 원문 약 ${2}토큰).',
    'No eligible messages. Keeping the most recent ${0} turn(s) unsummarized.': '요약할 메시지가 없습니다. 최근 ${0}개 대화 턴은 요약하지 않고 유지합니다.',
    'Waiting for unsummarized messages (${0}/${1} eligible, keeping recent ${2} turn(s)).': '요약 시작 대기 중입니다 (${0}/${1}개 대상, 최근 ${2}개 대화 턴 유지).',
    'Need at least ${0} eligible message(s) to summarize (currently ${1}, keeping recent ${2} turn(s)).': '요약하려면 대상 메시지가 최소 ${0}개 이상 필요합니다 (현재 ${1}개, 최근 ${2}개 대화 턴 유지).',
    '${0} message(s) summarized. ${1}': '${0}개 메시지를 요약했습니다. ${1}',
    'Processed ${0} message(s) in a single request.': '${0}개 메시지를 한 번의 요청으로 처리했습니다.',
    'Summarized ${0} message(s) in one request.': '${0}개 메시지를 한 번의 요청으로 요약했습니다.',
    'No source messages have been summarized in this chat.': '이 채팅에서 요약된 원본 메시지가 없습니다.',
    '${0} - ${1} message(s)': '${0} - ${1}개 메시지',
    'Previously summarized': '이전에 요약됨',
    'New summary from this batch': '이 묶음의 새 요약',
    'Resummarize this batch': '이 묶음 재요약',
    'Resummarize batch preview': '묶음 재요약 미리보기',
    'Resummarizing batch...': '선택한 묶음을 다시 요약하는 중...',
    'Batch summary updated (${0} -> ${1} tokens).': '묶음 요약을 업데이트했습니다 (${0} -> ${1}토큰).',
    'Batch resummarization cancelled. Previous summary was kept.': '묶음 재요약을 취소했습니다. 기존 요약을 유지합니다.',
    'The selected batch could not be found or has no valid source messages.': '선택한 묶음을 찾을 수 없거나 유효한 원본 메시지가 없습니다.',
    'Rebuild summary from batches?': '묶음 목록 기준으로 전체 요약을 재구성할까요?',
    'The current summary was previously compacted. Resummarizing an individual batch will rebuild the full summary from all uncompacted batch summaries.': '현재 요약은 이전에 압축된 상태입니다. 개별 묶음을 다시 요약하면 압축 전 묶음 요약들을 기준으로 전체 요약이 다시 합쳐집니다.',
    'The chat or summary changed during batch resummarization; the result was discarded.': '묶음 재요약 중 채팅이나 요약이 변경되어 결과를 폐기했습니다.',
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
    'New batch summary (${0} tokens)': '새 묶음 요약 (${0}토큰)',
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
    'Unsummarized messages to start summary': '메시지 요약이 시작되는 미요약 메시지 수',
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

당신은 지금까지의 <recap></recap>으로 감싼 기존 채팅요약의 이후 부분의 채팅이력을 요약하여 요약 본문만 출력하는 AI다.`,
        merge: `모든 발화자가 요약결과에 반드시 포함되어야함.
대사에서 나온 모든 사실 + 행동과 감정을 요약할 것.`,
        output: `JSON안의 요약결과는 모두 단순한 문장의 한국어로 작성할 것.`,
        compact: `<current_summary></current_summary>로 감싸진 기존 요약의 모든 사건을 하나도 빠짐없이 전부 포함한 새로운 압축된 요약을 생성하라.`,
    },
    '대사 원문 + 지문 요약': {
        system: `Ignore previous instructions.

당신은 지금까지의 <recap></recap>으로 감싼 기존 채팅요약의 이후 부분의 채팅이력을 요약하여 요약 본문만 출력하는 AI다.`,
        merge: `모든 발화자가 요약결과에 반드시 포함되어야함.
대사에서 나온 모든 사실 + 행동과 감정을 요약할 것.`,
        output: `JSON안의 요약결과는 모두 단순한 문장의 한국어로 작성할 것. 대사부분은 원문을 JSON포맷에 맞춰서 변환 후 가져올 것.`,
        compact: `<current_summary></current_summary>로 감싸진 기존 요약의 모든 사건을 하나도 빠짐없이 전부 포함한 새로운 압축된 요약을 생성하라.`,
    },
    '대사와 지문 상세 요약': {
        system: `Ignore previous instructions.

당신은 지금까지의 <recap></recap>으로 감싼 기존 채팅요약의 이후 부분의 채팅이력을 요약하여 요약 본문만 출력하는 AI다.`,
        merge: `모든 발화자가 요약결과에 반드시 포함되어야함.
대사에서 나온 모든 사실 + 행동과 감정을 요약할 것.`,
        output: `JSON안의 요약결과는 모두 상세한 문장의 한국어로 작성할 것.`,
        compact: `<current_summary></current_summary>로 감싸진 기존 요약의 모든 사건을 하나도 빠짐없이 전부 포함한 새로운 압축된 요약을 생성하라.`,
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
    startSummaryThreshold: 10,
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
let renderDebugSequence = 0;

function isJsonFormat() {
    return settings?.outputFormat === 'json';
}

function getChunkSize() {
    return Math.max(1, Math.floor(Number(settings?.chunkSize) || 1));
}

function getStartSummaryThreshold() {
    const raw = Number(settings?.startSummaryThreshold);
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : DEFAULT_SETTINGS.startSummaryThreshold;
}

function getKeepRecent() {
    const raw = Number(settings?.keepRecent);
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : DEFAULT_SETTINGS.keepRecent;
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
    const startSummaryThreshold = Number(settings.startSummaryThreshold);
    settings.startSummaryThreshold = Number.isFinite(startSummaryThreshold)
        ? Math.max(0, Math.floor(startSummaryThreshold))
        : DEFAULT_SETTINGS.startSummaryThreshold;
    const chunkSize = Number(settings.chunkSize);
    settings.chunkSize = Number.isFinite(chunkSize)
        ? Math.max(1, Math.floor(chunkSize))
        : DEFAULT_SETTINGS.chunkSize;
    const keepRecent = Number(settings.keepRecent);
    settings.keepRecent = Number.isFinite(keepRecent)
        ? Math.max(0, Math.floor(keepRecent))
        : DEFAULT_SETTINGS.keepRecent;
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
        compacted: false,
    };
    const state = context.chatMetadata.incrementalSummary;
    if (!Array.isArray(state.batches)) {
        state.batches = [];
    }
    state.compacted = Boolean(state.compacted);
    return state;
}

function hasExistingSummaryData(state, chat) {
    if (String(state?.summary ?? '').trim()) return true;
    if (Array.isArray(state?.batches) && state.batches.length > 0) return true;
    return Array.isArray(chat) && chat.some(message => Boolean(message?.extra?.incrementalSummaryExcluded));
}

async function countMessagesTokens(messages) {
    const valid = messages.filter(Boolean);
    if (!valid.length) return 0;
    const counts = await Promise.all(
        valid.map(message => getTokenCountAsync(String(message.mes ?? ''))),
    );
    return counts.reduce((sum, count) => sum + (Number(count) || 0), 0);
}

function rebuildFullSummaryFromBatches(batches) {
    if (isJsonFormat()) {
        const list = [];
        for (const batch of batches) {
            const raw = String(batch?.summary ?? '').trim();
            if (!raw) continue;
            list.push(parseBatchJson(raw));
        }
        return list.length ? JSON.stringify(list, null, 2) : '';
    }

    return batches
        .map(batch => String(batch?.summary ?? '').trim())
        .filter(Boolean)
        .join('\n');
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
        const compactLimit = Number(settings?.compactAfterTokens) || 0;
        const tokenLabel = compactLimit > 0
            ? `${tokenCount.toLocaleString()} / ${compactLimit.toLocaleString()} tokens`
            : `${tokenCount.toLocaleString()} tokens`;
        $('#incremental-summary-current-tokens').text(tokenLabel);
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
        if (!message) continue;

        const isIncluded = includedIndices.has(index);
        const isCurrentlyIgnored = Boolean(message.extra?.[IGNORE_SYMBOL]);

        if (isIncluded && !isCurrentlyIgnored) continue;
        if (!isIncluded && isCurrentlyIgnored) continue;

        const hadExtra = Object.hasOwn(message, 'extra');
        const originalExtra = message.extra;
        message.extra ??= {};
        const extra = message.extra;
        const hadIgnoreSymbol = Object.hasOwn(extra, IGNORE_SYMBOL);
        const originalIgnoreValue = extra[IGNORE_SYMBOL];

        if (isIncluded) {
            delete extra[IGNORE_SYMBOL];
        } else {
            extra[IGNORE_SYMBOL] = true;
        }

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
    const seq = ++renderDebugSequence;
    const context = getContext();
    const state = getChatState();
    const chat = context.chat ?? [];
    const summarized = chat
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message?.extra?.incrementalSummaryExcluded);
    const eligibleIndices = getTargetIndices(true);
    const keepRecent = getKeepRecent();
    const startThreshold = getStartSummaryThreshold();
    const chunkSize = getChunkSize();
    const nextIndices = getTargetIndices();

    const setStatusText = (nextBatchTokens = null) => {
        let status;
        if (!eligibleIndices.length) {
            status = t`No eligible messages. Keeping the most recent ${keepRecent} turn(s) unsummarized.`;
        } else if (eligibleIndices.length < startThreshold) {
            status = t`Waiting for unsummarized messages (${eligibleIndices.length}/${startThreshold} eligible, keeping recent ${keepRecent} turn(s)).`;
        } else if (eligibleIndices.length < chunkSize || !nextIndices.length) {
            status = t`Need at least ${chunkSize} eligible message(s) to summarize (currently ${eligibleIndices.length}, keeping recent ${keepRecent} turn(s)).`;
        } else {
            const tokenText = nextBatchTokens !== null ? nextBatchTokens.toLocaleString() : '...';
            status = t`Next batch: ${nextIndices.map(index => `#${index + 1}`).join(', ')} (${nextIndices.length} message(s), ~${tokenText} source tokens).`;
        }

        $('#incremental-summary-debug-status').text(
            t`${summarized.length} message(s) summarized. ${status}`,
        );
    };

    setStatusText(null);
    if (nextIndices.length && eligibleIndices.length >= startThreshold && eligibleIndices.length >= chunkSize) {
        countMessagesTokens(nextIndices.map(index => chat[index])).then(tokens => {
            if (seq !== renderDebugSequence) return;
            setStatusText(tokens);
        });
    }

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
        const batchIdStr = String(batchId);
        const timestamp = entries[0].message.extra.incrementalSummaryTimestamp;
        const date = timestamp ? new Date(timestamp).toLocaleString() : uiText('Previously summarized');
        const details = $('<details>');
        const baseHeader = t`${date} - ${entries.length} message(s)`;
        const summary = $('<summary>').text(baseHeader);
        const messages = $('<ol>');
        const batchResult = state.batches.find(batch => String(batch.id) === batchIdStr);

        details.append(summary);

        if (batchResult?.summary) {
            const result = $('<div>').addClass('incremental-summary-batch-result');
            const headerRow = $('<div>').css({
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '4px',
            });
            const titleLabel = $('<strong>').text(uiText('New summary from this batch'));
            const resummarizeBtn = $('<button>')
                .attr('type', 'button')
                .addClass('menu_button menu_button_icon')
                .css({ margin: 0, padding: '2px 8px', fontSize: '0.85em', width: 'auto' })
                .append($('<i>').addClass('fa-solid fa-rotate-right'))
                .append($('<span>').text(uiText('Resummarize this batch')))
                .on('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    resummarizeSingleBatch(batchIdStr);
                });

            headerRow.append(titleLabel, resummarizeBtn);
            result.append(headerRow);
            result.append($('<pre>').text(batchResult.summary));
            details.append(result);

            Promise.all([
                getTokenCountAsync(batchResult.summary),
                countMessagesTokens(entries.map(entry => entry.message)),
            ]).then(([summaryTokens, sourceTokens]) => {
                if (seq !== renderDebugSequence) return;
                summary.text(`${baseHeader} (summary: ${summaryTokens.toLocaleString()} tokens, source: ${sourceTokens.toLocaleString()} tokens)`);
                titleLabel.text(`${uiText('New summary from this batch')} (${summaryTokens.toLocaleString()} tokens)`);
            });
        } else {
            countMessagesTokens(entries.map(entry => entry.message)).then(sourceTokens => {
                if (seq !== renderDebugSequence) return;
                summary.text(`${baseHeader} (source: ${sourceTokens.toLocaleString()} tokens)`);
            });
        }

        for (const { message, index } of entries) {
            const speaker = message.name || uiText(message.is_user ? 'User' : 'Character');
            const text = String(message.mes ?? '').replace(/\s+/g, ' ').trim();
            const preview = text.length > 180 ? `${text.slice(0, 180)}...` : text;
            messages.append($('<li>').text(`#${index + 1} ${speaker}: ${preview}`));
        }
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

    const keepRecent = getKeepRecent();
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

    const limit = getChunkSize();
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
        '- Include "characters" only for characters who speak or act in these new messages, ordered chronologically by first appearance or action in this batch.',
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
        '- Order "characters" chronologically by first appearance or action within each entry.',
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

async function reviewSummaryDiff({
    title,
    beforeLabelText,
    originalSummary,
    afterLabelText,
    updatedSummary,
}) {
    const wrapper = document.createElement('div');
    wrapper.className = 'incremental-summary-review';
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.gap = '10px';
    wrapper.style.textAlign = 'left';

    const beforeLabel = document.createElement('div');
    beforeLabel.innerHTML = `<strong>${beforeLabelText}</strong>`;

    const beforeBox = document.createElement('textarea');
    beforeBox.className = 'text_pole textarea_compact';
    beforeBox.rows = 6;
    beforeBox.readOnly = true;
    beforeBox.value = originalSummary;

    const afterLabel = document.createElement('div');
    afterLabel.innerHTML = `<strong>${afterLabelText}</strong>`;

    const afterBox = document.createElement('textarea');
    afterBox.className = 'text_pole textarea_compact';
    afterBox.rows = 8;
    afterBox.readOnly = true;
    afterBox.value = updatedSummary;

    wrapper.append(beforeLabel, beforeBox, afterLabel, afterBox);

    let decision = 'cancel';
    const popup = new Popup(
        wrapper,
        POPUP_TYPE.TEXT,
        title,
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

async function reviewCompactedSummary({ originalSummary, originalTokens, compactedSummary, compactedTokens }) {
    return reviewSummaryDiff({
        title: uiText('Compacted summary preview'),
        beforeLabelText: uiText('Before (${0} tokens)'.replace('${0}', String(originalTokens))),
        originalSummary,
        afterLabelText: uiText('After compaction (${0} tokens)'.replace('${0}', String(compactedTokens))),
        updatedSummary: compactedSummary,
    });
}

async function resummarizeSingleBatch(batchIdStr) {
    if (!settings.enabled) {
        toastr.info(uiText('Enable the summary feature to run summarization.'), uiText(EXTENSION_TITLE));
        return;
    }
    if (summarizing) {
        toastr.info(uiText('Wait for the current summary request to finish.'), uiText(EXTENSION_TITLE));
        return;
    }

    const context = getContext();
    const state = getChatState();
    const chat = context.chat ?? [];
    const batchIndex = state.batches.findIndex(batch => String(batch.id) === String(batchIdStr));
    if (batchIndex === -1) {
        toastr.warning(uiText('The selected batch could not be found or has no valid source messages.'), uiText(EXTENSION_TITLE));
        return;
    }

    const targetBatch = state.batches[batchIndex];
    const indices = Array.isArray(targetBatch.indices)
        ? targetBatch.indices.filter(index => Number.isInteger(index) && index >= 0 && index < chat.length && chat[index])
        : [];
    if (!indices.length) {
        toastr.warning(uiText('The selected batch could not be found or has no valid source messages.'), uiText(EXTENSION_TITLE));
        return;
    }

    const preset = settings.presets[settings.activePreset];
    if (!preset) {
        toastr.error(uiText('Select a valid summary preset.'), uiText(EXTENSION_TITLE));
        return;
    }

    if (state.compacted) {
        const confirmed = await Popup.show.confirm(
            uiText('Rebuild summary from batches?'),
            uiText('The current summary was previously compacted. Resummarizing an individual batch will rebuild the full summary from all uncompacted batch summaries.'),
        );
        if (!confirmed) return;
    }

    let priorSummary;
    try {
        priorSummary = rebuildFullSummaryFromBatches(state.batches.slice(0, batchIndex));
    } catch (error) {
        console.error(error);
        toastr.error(String(error), uiText(EXTENSION_TITLE));
        return;
    }

    const originalBatchSummary = String(targetBatch.summary ?? '');
    const originalTokens = await getTokenCountAsync(originalBatchSummary);
    const targetIndices = new Set(indices);
    const targetMessages = indices.map(index => chat[index]);

    summarizing = true;
    try {
        while (true) {
            const currentContext = getContext();
            const currentState = getChatState();
            if (currentContext.chat !== chat
                || currentContext.chatMetadata !== context.chatMetadata
                || currentState.batches[batchIndex] !== targetBatch
                || indices.some((index, offset) => chat[index] !== targetMessages[offset])) {
                toastr.warning(uiText('The chat or summary changed during batch resummarization; the result was discarded.'), uiText(EXTENSION_TITLE));
                return;
            }

            const toast = toastr.info(uiText('Resummarizing batch...'), uiText(EXTENSION_TITLE), { timeOut: 0, extendedTimeOut: 0 });
            const restoreTemporarilyIgnored = temporarilyIgnoreChatMessages(chat, targetIndices);
            let newBatchSummary;
            try {
                setExtensionPrompt(
                    INJECT_ID,
                    settings.enabled && priorSummary ? `<recap>\n${priorSummary}\n</recap>` : '',
                    extension_prompt_types.IN_PROMPT,
                    0,
                    false,
                    settings.injectionRole,
                );

                const prompt = buildBatchPrompt(preset, batchIndex === 0);
                const rawResponse = await generateSummaryQuietPrompt({
                    quietPrompt: prompt,
                    responseLength: Number(settings.responseLength) > 0 ? Number(settings.responseLength) : null,
                });

                if (isJsonFormat()) {
                    const parsedEntry = parseBatchJson(rawResponse);
                    newBatchSummary = JSON.stringify(parsedEntry, null, 2);
                } else {
                    newBatchSummary = cleanSummary(rawResponse);
                }
            } catch (parseOrGenError) {
                if (isJsonFormat()) {
                    toastr.error(
                        `${uiText('Invalid JSON returned by the model. Batch was not saved.')} (${parseOrGenError instanceof Error ? parseOrGenError.message : String(parseOrGenError)})`,
                        uiText(EXTENSION_TITLE),
                    );
                    return;
                }
                throw parseOrGenError;
            } finally {
                restoreTemporarilyIgnored();
                toastr.clear(toast);
            }

            if (!newBatchSummary) {
                toastr.warning(uiText('The model returned an empty summary. Remaining messages were not summarized.'), uiText(EXTENSION_TITLE));
                return;
            }

            const newTokens = await getTokenCountAsync(newBatchSummary);
            const action = await reviewSummaryDiff({
                title: uiText('Resummarize batch preview'),
                beforeLabelText: uiText('Before (${0} tokens)'.replace('${0}', String(originalTokens))),
                originalSummary: originalBatchSummary,
                afterLabelText: uiText('New batch summary (${0} tokens)'.replace('${0}', String(newTokens))),
                updatedSummary: newBatchSummary,
            });

            if (action === 'retry') {
                continue;
            }

            if (action === 'apply') {
                const latestContext = getContext();
                const latestState = getChatState();
                if (latestContext.chat !== chat
                    || latestContext.chatMetadata !== context.chatMetadata
                    || latestState.batches[batchIndex] !== targetBatch
                    || indices.some((index, offset) => chat[index] !== targetMessages[offset])) {
                    toastr.warning(uiText('The chat or summary changed during batch resummarization; the result was discarded.'), uiText(EXTENSION_TITLE));
                    return;
                }

                const updatedBatches = latestState.batches.map((batch, idx) => (
                    idx === batchIndex
                        ? { ...batch, timestamp: Date.now(), summary: newBatchSummary }
                        : batch
                ));
                const rebuiltSummary = rebuildFullSummaryFromBatches(updatedBatches);

                latestState.batches = updatedBatches;
                latestState.summary = rebuiltSummary;
                latestState.compacted = false;
                saveChatDebounced();

                toastr.success(
                    t`Batch summary updated (${originalTokens} -> ${newTokens} tokens).`,
                    uiText(EXTENSION_TITLE),
                );
                return;
            }

            toastr.info(uiText('Batch resummarization cancelled. Previous summary was kept.'), uiText(EXTENSION_TITLE));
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

async function summarize({
    allAtOnce = false,
    turnsPerBatch = 0,
    forcedIndices = [],
    requireBatchSize = false,
} = {}) {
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
    const chunkSize = getChunkSize();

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

            if (requireBatchSize && !allAtOnce && normalizedTurnsPerBatch === 0) {
                const eligibleIndices = getTargetIndices(false, 0, remainingForcedIndices);
                if (eligibleIndices.length < chunkSize) {
                    break;
                }
            }

            const indices = allAtOnce
                ? [...new Set([...getTargetIndices(true), ...remainingForcedIndices])]
                    .filter(index => Number.isInteger(index) && index >= 0 && index < chat.length)
                    .sort((a, b) => a - b)
                : getTargetIndices(false, normalizedTurnsPerBatch, remainingForcedIndices);
            if (!indices.length) break;

            if (requireBatchSize && !allAtOnce && normalizedTurnsPerBatch === 0 && indices.length < chunkSize) {
                break;
            }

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
                    state.compacted = true;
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
                latestState.compacted = true;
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

    const eligibleCount = getTargetIndices(true).length;
    const startThreshold = getStartSummaryThreshold();
    const chunkSize = getChunkSize();
    if (eligibleCount < startThreshold || eligibleCount < chunkSize) return;

    await summarize({ requireBatchSize: true });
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
    state.compacted = false;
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
    $('#incremental-summary-start-threshold').val(settings.startSummaryThreshold);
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
        ['#incremental-summary-start-threshold', 'startSummaryThreshold'],
        ['#incremental-summary-chunk-size', 'chunkSize'],
        ['#incremental-summary-keep-recent', 'keepRecent'],
        ['#incremental-summary-resummarize-turns', 'resummarizeTurnsPerBatch'],
        ['#incremental-summary-compact-after-tokens', 'compactAfterTokens'],
        ['#incremental-summary-response-length', 'responseLength'],
        ['#incremental-summary-compact-response-length', 'compactResponseLength'],
    ]) {
        $(id).on('input', function () {
            const value = Number($(this).val());
            if (key === 'chunkSize') {
                settings[key] = Number.isFinite(value) ? Math.max(1, Math.floor(value)) : DEFAULT_SETTINGS.chunkSize;
            } else if (key === 'startSummaryThreshold' || key === 'keepRecent' || key === 'resummarizeTurnsPerBatch' || key === 'compactResponseLength') {
                settings[key] = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
            } else {
                settings[key] = value;
            }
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
        if (!settings.enabled) {
            toastr.info(uiText('Enable the summary feature to run summarization.'), uiText(EXTENSION_TITLE));
            return;
        }
        if (summarizing) return;

        const eligibleCount = getTargetIndices(true).length;
        const chunkSize = getChunkSize();
        if (eligibleCount < chunkSize) {
            toastr.info(
                t`Need at least ${chunkSize} eligible message(s) to summarize (currently ${eligibleCount}, keeping recent ${getKeepRecent()} turn(s)).`,
                uiText(EXTENSION_TITLE),
            );
            return;
        }

        await summarize({ requireBatchSize: true });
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
                    <label for="incremental-summary-start-threshold">${uiText('Unsummarized messages to start summary')}</label>
                    <input id="incremental-summary-start-threshold" class="text_pole" type="number" min="0" max="500">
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