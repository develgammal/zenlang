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
  type SelectionSource,
} from '@/utils/srs';
import { loadFromLocalStorage } from '@/utils/storage';
import { useSettingsStore } from './useSettingsStore';
import { useStorageStore } from './useStorageStore';

export const REVEAL_INPUT_DEBOUNCE_MS = 350;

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

  const catalog = computed<readonly VocabEntryDTO[]>(() => [...customWords.value, ...builtInVocab]);

  function buildSnapshot(): PersistedDataDTO {
    return {
      version: 1,
      updatedAt: Date.now(),
      settings: { ...settingsStore.settings },
      session: { ...session.value },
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

    const sanitized = applyStaleStateHygiene(cards.value, session.value, Date.now());
    if (sanitized) {
      persistNow();
    }
  }

  function runWakeHygiene(now: number = Date.now()): void {
    const sanitized = applyStaleStateHygiene(cards.value, session.value, now);
    if (sanitized) {
      persistNow();
    }
  }

  function speakCurrentWord(): void {
    if (!currentCard.value) {
      return;
    }
    speakSpanish(
      currentCard.value.es,
      settingsStore.settings.voiceURI,
      settingsStore.settings.speechRate,
    );
  }

  function speakCurrentSentence(): void {
    if (!currentCard.value?.exampleEs) {
      return;
    }
    speakSpanish(
      currentCard.value.exampleEs,
      settingsStore.settings.voiceURI,
      settingsStore.settings.speechRate,
    );
  }

  function speakPreviewPhrase(phrase: string): void {
    speakSpanish(phrase, settingsStore.settings.voiceURI, settingsStore.settings.speechRate);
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

    if (source === 'due') {
      session.value.reviewStreakInCycle += 1;
    } else if (source === 'new') {
      session.value.reviewStreakInCycle = 0;
    }

    lastCardId.value = gradedEntry.id;
    persistNow();

    if (settingsStore.settings.vocalMode) {
      playZenTone(grade === 'remembered' ? 'next' : 'forgot');
    }

    loadNextEncodeCard(now);
  }

  function markKnownDuringEncode(now: number = Date.now()): boolean {
    if (!currentCard.value || !isEncodeInputReady(now)) {
      return false;
    }

    commitGradeAndAdvance('remembered', now);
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
    persistNow();
  }

  function addCustomWord(es: string, en: string): boolean {
    const cleanEs = es.trim();
    const cleanEn = en.trim();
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
      exampleEs: '',
      exampleEn: '',
      isCustom: true,
    };

    customWords.value = [created, ...customWords.value];
    persistNow();
    return true;
  }

  function updateCustomWord(id: string, updates: { es?: string; en?: string }): boolean {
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
    if (!nextEs || !nextEn) {
      return false;
    }

    if (nextEs === existing.es && nextEn === existing.en) {
      return true;
    }

    const updatedEntry: VocabEntryDTO = {
      ...existing,
      es: nextEs,
      en: nextEn,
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
    hydrate,
    runWakeHygiene,
    speakCurrentWord,
    speakCurrentSentence,
    speakPreviewPhrase,
    startStream,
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
    addCustomWord,
    updateCustomWord,
    removeCustomWord,
    addCustomWords,
    chooseLocalFolder,
    reconnectLocalFolder,
    disconnectLocalFolder,
    exportBackupJson,
    importBackupJson,
  };
});
