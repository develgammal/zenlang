import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import builtInVocabRaw from '@/data/spanish-vocab.json';
import type {
  CardStateMap,
  EncodeDurationSeconds,
  GlobalSessionStateDTO,
  PersistedDataDTO,
  ReviewGrade,
  SpeechRateOption,
  StreamState,
  ThemeMode,
  VocabEntryDTO,
} from '@/types';
import { parseCustomWordsInput, validatePersistedData } from '@/utils/customWords';
import { cancelSpeech, speakSpanish } from '@/utils/speech';
import { playZenTone } from '@/utils/zenAudio';
import {
  applyStaleStateHygiene,
  createInitialSessionState,
  gradeCard,
  selectNextCard,
  syncDailyProgressDate,
  type SelectionSource,
} from '@/utils/srs';
import { loadFromLocalStorage } from '@/utils/storage';
import { useSettingsStore } from './useSettingsStore';
import { useStorageStore } from './useStorageStore';

export const REVEAL_INPUT_DEBOUNCE_MS = 350;
export const MAX_REPLAY_HALVINGS = 2;
export const TRANSLATE_WINDOW_NAME = 'zenlang-lookup';

export function buildGoogleTranslateUrl(spanishText: string): string {
  const params = new URLSearchParams({
    sl: 'es',
    tl: 'en',
    text: spanishText.trim(),
    op: 'translate',
  });
  return `https://translate.google.com/?${params.toString()}`;
}

function computeReplayRate(baseRate: number, priorPlays: number): number {
  const halvings = Math.min(MAX_REPLAY_HALVINGS, Math.max(0, priorPlays));
  return Math.max(0.1, baseRate / 2 ** halvings);
}

export interface DuplicateWordMatch {
  readonly entry: VocabEntryDTO;
  readonly origin: 'custom' | 'built-in';
  readonly matchedOn: 'spanish' | 'english' | 'both';
}

const LEADING_SPANISH_ARTICLE_RE = /^(?:el\/la|los|las|el|la)\s+/i;

function normalizeMatchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripLeadingSpanishArticle(value: string): string {
  return value.replace(LEADING_SPANISH_ARTICLE_RE, '').trim();
}

const builtInVocab: readonly VocabEntryDTO[] = builtInVocabRaw as VocabEntryDTO[];

export const useZenStore = defineStore('zen', () => {
  const settingsStore = useSettingsStore();
  const storageStore = useStorageStore();

  const customWords = ref<VocabEntryDTO[]>([]);
  const cards = ref<CardStateMap>({});
  const session = ref<GlobalSessionStateDTO>(createInitialSessionState());

  const streamState = ref<StreamState>('IDLE');
  const currentCard = ref<VocabEntryDTO | null>(null);
  const currentCardSource = ref<SelectionSource | null>(null);
  const lastCardId = ref<string | null>(null);
  const encodeEnteredAt = ref<number | null>(null);
  const revealEnteredAt = ref<number | null>(null);
  const encodeCycleId = ref<number>(0);
  const wordPlayCount = ref<number>(0);
  const sentencePlayCount = ref<number>(0);
  const todayModalOpen = ref<boolean>(false);

  function resetReplayCounts(): void {
    wordPlayCount.value = 0;
    sentencePlayCount.value = 0;
  }

  const catalog = computed<readonly VocabEntryDTO[]>(() => [...customWords.value, ...builtInVocab]);

  const dailyProgress = computed<{
    total: number;
    newCount: number;
    reviewedCount: number;
    newPercent: number;
  }>(() => {
    const progress = session.value.dailyProgress;
    const newCount = progress?.newCount ?? 0;
    const reviewedCount = progress?.reviewedCount ?? 0;
    const total = newCount + reviewedCount;
    const newPercent = total > 0 ? Math.round((newCount / total) * 100) : 0;
    return {
      total,
      newCount,
      reviewedCount,
      newPercent,
    };
  });

  const todayNewWords = computed<VocabEntryDTO[]>(() => {
    const ids = session.value.dailyProgress?.newWordIds;
    if (!ids || ids.length === 0) {
      return [];
    }
    const entryById = new Map<string, VocabEntryDTO>();
    for (const item of catalog.value) {
      entryById.set(item.id, item);
    }
    const entries: VocabEntryDTO[] = [];
    for (const id of ids) {
      const found = entryById.get(id);
      if (found) {
        entries.push(found);
      }
    }
    return entries;
  });

  function openTodayModal(): void {
    todayModalOpen.value = true;
  }

  function closeTodayModal(): void {
    todayModalOpen.value = false;
  }

  function buildSnapshot(): PersistedDataDTO {
    return {
      version: 1,
      updatedAt: Date.now(),
      settings: { ...settingsStore.settings },
      session: {
        ...session.value,
        ...(session.value.dailyProgress
          ? {
              dailyProgress: {
                ...session.value.dailyProgress,
                newWordIds: [...(session.value.dailyProgress.newWordIds ?? [])],
              },
            }
          : {}),
      },
      cards: cards.value,
      customWords: customWords.value,
    };
  }

  function persistNow(): void {
    void storageStore.persist(buildSnapshot());
  }

  function applyHydratedData(data: PersistedDataDTO): void {
    settingsStore.applyPersistedSettings(data.settings);
    cards.value = data.cards;
    session.value = data.session;
    customWords.value = data.customWords;
  }

  async function hydrate(): Promise<void> {
    settingsStore.initVoicesListener();

    const localData = loadFromLocalStorage();
    if (localData) {
      applyHydratedData(localData);
    }

    const diskData = await storageStore.initFolderSync();
    if (diskData && (!localData || diskData.updatedAt >= localData.updatedAt)) {
      applyHydratedData(diskData);
    }

    const now = Date.now();
    const sanitized = applyStaleStateHygiene(cards.value, session.value, now);
    const syncedDaily = syncDailyProgressDate(session.value, now);
    if (sanitized || syncedDaily) {
      persistNow();
    }
  }

  function runWakeHygiene(now: number = Date.now()): void {
    const sanitized = applyStaleStateHygiene(cards.value, session.value, now);
    const syncedDaily = syncDailyProgressDate(session.value, now);
    if (sanitized || syncedDaily) {
      persistNow();
    }
  }

  function speakCurrentWord(): void {
    if (!currentCard.value) {
      return;
    }
    const rate = computeReplayRate(settingsStore.settings.speechRate, wordPlayCount.value);
    wordPlayCount.value += 1;
    speakSpanish(currentCard.value.es, settingsStore.settings.voiceURI, rate);
  }

  function speakCurrentSentence(): void {
    if (!currentCard.value?.exampleEs) {
      return;
    }
    const rate = computeReplayRate(settingsStore.settings.speechRate, sentencePlayCount.value);
    sentencePlayCount.value += 1;
    speakSpanish(currentCard.value.exampleEs, settingsStore.settings.voiceURI, rate);
  }

  function speakPreviewPhrase(phrase: string): void {
    speakSpanish(phrase, settingsStore.settings.voiceURI, settingsStore.settings.speechRate);
  }

  function openGoogleTranslate(spanishText?: string): void {
    const text = spanishText ?? currentCard.value?.es;
    if (!text || typeof window === 'undefined') {
      return;
    }
    const url = buildGoogleTranslateUrl(text);
    const popup = window.open(url, TRANSLATE_WINDOW_NAME);
    popup?.focus();
  }

  function loadNextEncodeCard(now: number = Date.now()): void {
    const selection = selectNextCard(
      catalog.value,
      cards.value,
      session.value,
      lastCardId.value,
      now,
    );

    if (!selection) {
      currentCard.value = null;
      currentCardSource.value = null;
      encodeEnteredAt.value = null;
      streamState.value = 'IDLE';
      return;
    }

    currentCard.value = selection.entry;
    currentCardSource.value = selection.source;
    encodeEnteredAt.value = now;
    revealEnteredAt.value = null;
    encodeCycleId.value += 1;
    resetReplayCounts();
    streamState.value = 'ENCODE';

    if (settingsStore.settings.vocalMode) {
      speakCurrentWord();
    }
  }

  function startStream(now: number = Date.now()): void {
    if (streamState.value !== 'IDLE') {
      return;
    }
    runWakeHygiene(now);
    if (settingsStore.settings.vocalMode) {
      playZenTone('start');
    }
    loadNextEncodeCard(now);
  }

  function returnHome(): void {
    cancelSpeech();
    settingsStore.closeDrawer();
    todayModalOpen.value = false;
    currentCard.value = null;
    currentCardSource.value = null;
    encodeEnteredAt.value = null;
    revealEnteredAt.value = null;
    resetReplayCounts();
    streamState.value = 'IDLE';
  }

  function enterMasked(): void {
    if (streamState.value !== 'ENCODE') {
      return;
    }
    cancelSpeech();
    streamState.value = 'MASKED';
  }

  function enterReveal(now: number = Date.now()): void {
    if (streamState.value !== 'MASKED') {
      return;
    }
    streamState.value = 'REVEAL';
    revealEnteredAt.value = now;
    resetReplayCounts();

    if (settingsStore.settings.vocalMode) {
      playZenTone('reveal');
      speakCurrentWord();
    }
  }

  function isEncodeInputReady(now: number = Date.now()): boolean {
    if (streamState.value !== 'ENCODE' || encodeEnteredAt.value === null) {
      return false;
    }
    return now - encodeEnteredAt.value >= REVEAL_INPUT_DEBOUNCE_MS;
  }

  function isRevealInputReady(now: number = Date.now()): boolean {
    if (streamState.value !== 'REVEAL' || revealEnteredAt.value === null) {
      return false;
    }
    return now - revealEnteredAt.value >= REVEAL_INPUT_DEBOUNCE_MS;
  }

  function commitGradeAndAdvance(grade: ReviewGrade, now: number): void {
    if (!currentCard.value) {
      return;
    }

    const gradedEntry = currentCard.value;
    const source = currentCardSource.value;

    gradeCard(cards.value, session.value, gradedEntry, grade, now);

    if (source === 'due' || source === 'relearning') {
      session.value.reviewStreakInCycle += 1;
    } else if (source === 'new') {
      session.value.reviewStreakInCycle = 0;
    }

    lastCardId.value = gradedEntry.id;
    persistNow();

    if (settingsStore.settings.vocalMode) {
      playZenTone(grade === 'forgot' ? 'forgot' : 'next');
    }

    loadNextEncodeCard(now);
  }

  function markKnownDuringEncode(now: number = Date.now()): boolean {
    if (!currentCard.value || !isEncodeInputReady(now)) {
      return false;
    }

    commitGradeAndAdvance('known', now);
    return true;
  }

  function gradeCurrentCard(grade: ReviewGrade, now: number = Date.now()): boolean {
    if (!currentCard.value || !isRevealInputReady(now)) {
      return false;
    }

    commitGradeAndAdvance(grade, now);
    return true;
  }

  function updateTheme(theme: ThemeMode): void {
    settingsStore.setTheme(theme);
    persistNow();
  }

  function updateEncodeDuration(duration: EncodeDurationSeconds): void {
    settingsStore.setEncodeDuration(duration);
    persistNow();
  }

  function toggleVocalMode(): void {
    settingsStore.toggleVocalMode();
    if (settingsStore.settings.vocalMode) {
      playZenTone('reveal');
    } else {
      cancelSpeech();
    }
    persistNow();
  }

  function updateVoiceURI(voiceURI: string | null): void {
    settingsStore.setVoiceURI(voiceURI);
    persistNow();
  }

  function updateSpeechRate(rate: SpeechRateOption): void {
    settingsStore.setSpeechRate(rate);
    resetReplayCounts();
    persistNow();
  }

  function findDuplicateWord(es: string, en: string): DuplicateWordMatch | null {
    const normEs = normalizeMatchText(es);
    const baseEs = stripLeadingSpanishArticle(normEs);
    const normEn = normalizeMatchText(en);
    const enParts = normEn
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean);

    if (!normEs && !normEn) {
      return null;
    }

    for (const entry of catalog.value) {
      const entryEs = normalizeMatchText(entry.es);
      const entryBaseEs = stripLeadingSpanishArticle(entryEs);
      const spanishMatched =
        normEs.length > 0 && (entryEs === normEs || (baseEs.length > 0 && entryBaseEs === baseEs));

      const entryEn = normalizeMatchText(entry.en);
      const entryEnParts = entryEn
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean);
      const englishMatched =
        normEn.length > 0 &&
        (entryEn === normEn ||
          entryEnParts.includes(normEn) ||
          enParts.some((part) => entryEnParts.includes(part)));

      if (spanishMatched || englishMatched) {
        return {
          entry,
          origin: entry.isCustom ? 'custom' : 'built-in',
          matchedOn:
            spanishMatched && englishMatched ? 'both' : spanishMatched ? 'spanish' : 'english',
        };
      }
    }

    return null;
  }

  function addCustomWord(es: string, en: string, exampleEs: string = ''): boolean {
    const cleanEs = es.trim();
    const cleanEn = en.trim();
    const cleanSentence = exampleEs.trim();
    if (!cleanEs || !cleanEn) {
      return false;
    }

    const timestamp = Date.now();
    const lowestExistingRank = customWords.value.reduce((min, item) => Math.min(min, item.rank), 0);

    const created: VocabEntryDTO = {
      id: `custom-${timestamp}-${customWords.value.length + 1}`,
      rank: lowestExistingRank - 1,
      es: cleanEs,
      en: cleanEn,
      exampleEs: cleanSentence,
      exampleEn: '',
      isCustom: true,
    };

    customWords.value = [created, ...customWords.value];
    persistNow();
    return true;
  }

  function updateCustomWord(
    id: string,
    updates: { es?: string; en?: string; exampleEs?: string },
  ): boolean {
    const idx = customWords.value.findIndex((item) => item.id === id);
    if (idx === -1) {
      return false;
    }

    const existing = customWords.value[idx];
    if (!existing) {
      return false;
    }

    const nextEs = updates.es !== undefined ? updates.es.trim() : existing.es;
    const nextEn = updates.en !== undefined ? updates.en.trim() : existing.en;
    const nextExampleEs =
      updates.exampleEs !== undefined ? updates.exampleEs.trim() : existing.exampleEs;
    if (!nextEs || !nextEn) {
      return false;
    }

    if (nextEs === existing.es && nextEn === existing.en && nextExampleEs === existing.exampleEs) {
      return true;
    }

    const updatedEntry: VocabEntryDTO = {
      ...existing,
      es: nextEs,
      en: nextEn,
      exampleEs: nextExampleEs,
    };

    const nextList = [...customWords.value];
    nextList[idx] = updatedEntry;
    customWords.value = nextList;

    if (currentCard.value?.id === id) {
      currentCard.value = updatedEntry;
    }

    persistNow();
    return true;
  }

  function removeCustomWord(id: string): boolean {
    const exists = customWords.value.some((item) => item.id === id);
    if (!exists) {
      return false;
    }

    customWords.value = customWords.value.filter((item) => item.id !== id);
    if (cards.value[id]) {
      const nextCards = { ...cards.value };
      delete nextCards[id];
      cards.value = nextCards;
    }
    persistNow();

    if (currentCard.value?.id === id && streamState.value !== 'IDLE') {
      loadNextEncodeCard(Date.now());
    }
    return true;
  }

  function addCustomWords(rawText: string): { added: number; skipped: number } {
    const parsed = parseCustomWordsInput(rawText);
    if (parsed.entries.length === 0) {
      return { added: 0, skipped: parsed.skippedLines };
    }

    const timestamp = Date.now();
    // Place custom words ahead of the built-in frequency list (rank <= 0) so they enter promptly
    const lowestExistingRank = customWords.value.reduce((min, item) => Math.min(min, item.rank), 0);

    const created: VocabEntryDTO[] = parsed.entries.map((entry, idx) => ({
      id: `custom-${timestamp}-${idx + 1}`,
      rank: lowestExistingRank - parsed.entries.length + idx,
      es: entry.es,
      en: entry.en,
      exampleEs: entry.exampleEs,
      exampleEn: entry.exampleEn,
      isCustom: true,
    }));

    customWords.value = [...created, ...customWords.value];
    persistNow();

    return { added: created.length, skipped: parsed.skippedLines };
  }

  async function chooseLocalFolder(): Promise<void> {
    const loadedFromDisk = await storageStore.chooseFolder(buildSnapshot());
    if (loadedFromDisk) {
      applyHydratedData(loadedFromDisk);
      runWakeHygiene(Date.now());
    }
  }

  async function reconnectLocalFolder(): Promise<void> {
    const loadedFromDisk = await storageStore.reconnectFolder(buildSnapshot());
    if (loadedFromDisk) {
      applyHydratedData(loadedFromDisk);
      runWakeHygiene(Date.now());
    }
  }

  async function revealLocalFolder(): Promise<void> {
    await storageStore.revealFolder();
  }

  async function disconnectLocalFolder(): Promise<void> {
    await storageStore.disconnectFolder();
  }

  function exportBackupJson(): string {
    return JSON.stringify(buildSnapshot(), null, 2);
  }

  function importBackupJson(rawText: string): boolean {
    try {
      const parsed: unknown = JSON.parse(rawText);
      const valid = validatePersistedData(parsed);
      if (!valid) {
        return false;
      }
      applyHydratedData(valid);
      runWakeHygiene(Date.now());
      persistNow();
      return true;
    } catch {
      return false;
    }
  }

  return {
    customWords,
    cards,
    session,
    streamState,
    currentCard,
    currentCardSource,
    lastCardId,
    encodeEnteredAt,
    revealEnteredAt,
    encodeCycleId,
    catalog,
    dailyProgress,
    todayNewWords,
    todayModalOpen,
    openTodayModal,
    closeTodayModal,
    hydrate,
    runWakeHygiene,
    speakCurrentWord,
    speakCurrentSentence,
    speakPreviewPhrase,
    openGoogleTranslate,
    startStream,
    returnHome,
    enterMasked,
    enterReveal,
    isEncodeInputReady,
    isRevealInputReady,
    markKnownDuringEncode,
    gradeCurrentCard,
    updateTheme,
    updateEncodeDuration,
    toggleVocalMode,
    updateVoiceURI,
    updateSpeechRate,
    findDuplicateWord,
    addCustomWord,
    updateCustomWord,
    removeCustomWord,
    addCustomWords,
    chooseLocalFolder,
    reconnectLocalFolder,
    revealLocalFolder,
    disconnectLocalFolder,
    exportBackupJson,
    importBackupJson,
  };
});
