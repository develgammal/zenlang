import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/stores/useSettingsStore';
import {
  buildGoogleTranslateUrl,
  REVEAL_INPUT_DEBOUNCE_MS,
  TRANSLATE_WINDOW_NAME,
  useZenStore,
} from '@/stores/useZenStore';
import { KNOWN_NEW_CARD_STAGE } from '@/utils/srs';

describe('useZenStore', () => {
  const speakSpy = vi.fn();
  const cancelSpy = vi.fn();

  beforeEach(() => {
    setActivePinia(createPinia());
    window.localStorage.clear();
    speakSpy.mockReset();
    cancelSpy.mockReset();

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak: speakSpy,
        cancel: cancelSpy,
        getVoices: () => [],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  });

  it('enforces IDLE -> ENCODE -> MASKED -> REVEAL -> ENCODE and 350ms reveal debounce', () => {
    const zen = useZenStore();
    const baseNow = 1_700_000_000_000;

    expect(zen.streamState).toBe('IDLE');
    zen.startStream(baseNow);
    expect(zen.streamState).toBe('ENCODE');
    expect(zen.currentCard).not.toBeNull();
    const firstId = zen.currentCard?.id;

    // Vocal mode is ON by default -> auto-played on ENCODE
    expect(speakSpy).toHaveBeenCalledTimes(1);

    zen.enterMasked();
    expect(zen.streamState).toBe('MASKED');

    zen.enterReveal(baseNow + 30_000);
    expect(zen.streamState).toBe('REVEAL');
    expect(speakSpy).toHaveBeenCalledTimes(2); // auto-played on REVEAL

    // Immediate accidental double-tap within 350ms must be ignored
    const earlyGrade = zen.gradeCurrentCard('remembered', baseNow + 30_000 + 100);
    expect(earlyGrade).toBe(false);
    expect(zen.streamState).toBe('REVEAL');
    expect(zen.currentCard?.id).toBe(firstId);

    // After 350ms debounce, grading succeeds and loads the next word immediately in ENCODE
    const validGrade = zen.gradeCurrentCard(
      'remembered',
      baseNow + 30_000 + REVEAL_INPUT_DEBOUNCE_MS + 10,
    );
    expect(validGrade).toBe(true);
    expect(zen.streamState).toBe('ENCODE');
    expect(zen.currentCard?.id).not.toBe(firstId);
  });

  it('respects Silent Mode for auto-play while keeping on-demand speaker functional', () => {
    const zen = useZenStore();
    const settings = useSettingsStore();

    zen.toggleVocalMode();
    expect(settings.settings.vocalMode).toBe(false);

    zen.startStream(1_700_000_000_000);
    expect(speakSpy).not.toHaveBeenCalled();

    // Speaker button on demand must still play in Silent Mode
    zen.speakCurrentWord();
    expect(speakSpy).toHaveBeenCalledTimes(1);
  });

  it('fast-tracks unseen word as known and advances with autoplay when skipping during ENCODE', () => {
    const zen = useZenStore();
    const baseNow = 1_700_000_000_000;

    zen.startStream(baseNow);
    const firstId = zen.currentCard?.id;
    expect(firstId).toBeDefined();
    expect(speakSpy).toHaveBeenCalledTimes(1);

    // Immediate accidental double-tap within debounce window must be ignored
    expect(zen.markKnownDuringEncode(baseNow + 100)).toBe(false);
    expect(zen.currentCard?.id).toBe(firstId);

    // After debounce window, Right Arrow fast-tracks prior-knowledge word and advances in ENCODE
    expect(zen.markKnownDuringEncode(baseNow + REVEAL_INPUT_DEBOUNCE_MS + 10)).toBe(true);
    expect(zen.streamState).toBe('ENCODE');
    expect(zen.currentCard?.id).not.toBe(firstId);
    expect(firstId && zen.cards[firstId]?.stage).toBe(KNOWN_NEW_CARD_STAGE);
    expect(firstId && (zen.cards[firstId]?.intervalDays ?? 0)).toBeGreaterThanOrEqual(17);
    expect(speakSpy).toHaveBeenCalledTimes(2);
  });

  it('progressively halves speech rate on repeated word/sentence replays (capped at 1/4) without mutating global speed', () => {
    const zen = useZenStore();
    const settings = useSettingsStore();
    const baseNow = 1_700_000_000_000;

    zen.updateSpeechRate(1.0);
    zen.startStream(baseNow); // auto-plays word #1 at 1.0x
    expect((speakSpy.mock.calls[0]?.[0] as { rate?: number })?.rate).toBe(1.0);

    // Manual word replays: 0.5x -> 0.25x -> 0.25x (slowest cap)
    zen.speakCurrentWord();
    zen.speakCurrentWord();
    zen.speakCurrentWord();
    expect((speakSpy.mock.calls[1]?.[0] as { rate?: number })?.rate).toBe(0.5);
    expect((speakSpy.mock.calls[2]?.[0] as { rate?: number })?.rate).toBe(0.25);
    expect((speakSpy.mock.calls[3]?.[0] as { rate?: number })?.rate).toBe(0.25);

    // Sentence has independent replay progression: 1.0x -> 0.5x -> 0.25x -> 0.25x
    zen.speakCurrentSentence();
    zen.speakCurrentSentence();
    zen.speakCurrentSentence();
    zen.speakCurrentSentence();
    expect((speakSpy.mock.calls[4]?.[0] as { rate?: number })?.rate).toBe(1.0);
    expect((speakSpy.mock.calls[5]?.[0] as { rate?: number })?.rate).toBe(0.5);
    expect((speakSpy.mock.calls[6]?.[0] as { rate?: number })?.rate).toBe(0.25);
    expect((speakSpy.mock.calls[7]?.[0] as { rate?: number })?.rate).toBe(0.25);

    // Global speech speed remains untouched
    expect(settings.settings.speechRate).toBe(1.0);

    // Advancing to next card resets replay speed back to global speed
    zen.markKnownDuringEncode(baseNow + REVEAL_INPUT_DEBOUNCE_MS + 10);
    expect((speakSpy.mock.calls[8]?.[0] as { rate?: number })?.rate).toBe(1.0);
  });

  it('speaks the full example sentence and voice preview phrases on demand', () => {
    const zen = useZenStore();
    zen.startStream(1_700_000_000_000);
    speakSpy.mockClear();

    zen.speakCurrentSentence();
    expect(speakSpy).toHaveBeenCalledTimes(1);
    const sentenceUtterance = speakSpy.mock.calls[0]?.[0] as { text?: string } | undefined;
    expect(sentenceUtterance?.text).toBe(zen.currentCard?.exampleEs);

    zen.speakPreviewPhrase('Hola. Esta es la voz System default Spanish.');
    expect(speakSpy).toHaveBeenCalledTimes(2);
    const previewUtterance = speakSpy.mock.calls[1]?.[0] as { text?: string } | undefined;
    expect(previewUtterance?.text).toBe('Hola. Esta es la voz System default Spanish.');
  });

  it('adds, live-edits (including sentence), removes custom words, and detects duplicates', () => {
    const zen = useZenStore();
    expect(zen.addCustomWord('   ', 'stillness')).toBe(false);
    expect(zen.addCustomWord('el sosiego', 'stillness', 'Busco un poco de sosiego.')).toBe(true);
    expect(zen.customWords).toHaveLength(1);
    expect(zen.customWords[0]?.exampleEs).toBe('Busco un poco de sosiego.');

    // Duplicate checker matches built-in words (with or without Spanish article, and English gloss)
    const builtInSpanishMatch = zen.findDuplicateWord('casa', 'cabin');
    expect(builtInSpanishMatch?.origin).toBe('built-in');
    expect(builtInSpanishMatch?.matchedOn).toBe('spanish');
    expect(builtInSpanishMatch?.entry.es).toBe('la casa');

    const builtInEnglishMatch = zen.findDuplicateWord('la vivienda', 'house');
    expect(builtInEnglishMatch?.origin).toBe('built-in');
    expect(builtInEnglishMatch?.matchedOn).toBe('english');

    // Duplicate checker matches custom words too
    const customMatch = zen.findDuplicateWord('sosiego', 'stillness');
    expect(customMatch?.origin).toBe('custom');
    expect(customMatch?.matchedOn).toBe('both');

    const addedId = zen.customWords[0]?.id ?? '';
    expect(
      zen.updateCustomWord(addedId, { en: 'calmness', exampleEs: 'Necesito más sosiego.' }),
    ).toBe(true);
    expect(zen.customWords[0]?.en).toBe('calmness');
    expect(zen.customWords[0]?.exampleEs).toBe('Necesito más sosiego.');

    // Blank edits on es/en are rejected without corrupting existing text, while sentence can be cleared
    expect(zen.updateCustomWord(addedId, { es: '   ' })).toBe(false);
    expect(zen.customWords[0]?.es).toBe('el sosiego');
    expect(zen.updateCustomWord(addedId, { exampleEs: '' })).toBe(true);
    expect(zen.customWords[0]?.exampleEs).toBe('');

    expect(zen.removeCustomWord(addedId)).toBe(true);
    expect(zen.customWords).toHaveLength(0);
  });

  it('returns to IDLE home screen when returnHome is called', () => {
    const zen = useZenStore();
    zen.startStream(1_700_000_000_000);
    expect(zen.streamState).toBe('ENCODE');
    expect(zen.currentCard).not.toBeNull();

    zen.returnHome();
    expect(zen.streamState).toBe('IDLE');
    expect(zen.currentCard).toBeNull();
  });

  it('adds custom words and supports JSON backup export/import round-trip', () => {
    const zen = useZenStore();
    const res = zen.addCustomWords(
      'el sosiego | stillness | Busco un poco de sosiego. | I seek a bit of stillness.',
    );
    expect(res.added).toBe(1);

    const exported = zen.exportBackupJson();
    setActivePinia(createPinia());
    const freshStore = useZenStore();
    expect(freshStore.customWords).toHaveLength(0);

    const imported = freshStore.importBackupJson(exported);
    expect(imported).toBe(true);
    expect(freshStore.customWords).toHaveLength(1);
    expect(freshStore.customWords[0]?.es).toBe('el sosiego');
  });

  it('tracks daily total, new, reviewed counts, and new percentage and resets on a new calendar day', () => {
    const zen = useZenStore();
    const day1 = new Date(2026, 4, 15, 10, 0, 0).getTime();
    const day2 = new Date(2026, 4, 16, 8, 0, 0).getTime();

    zen.startStream(day1);
    const firstWordId = zen.currentCard?.id;
    expect(zen.dailyProgress).toEqual({
      total: 0,
      newCount: 0,
      reviewedCount: 0,
      newPercent: 0,
    });
    expect(zen.todayNewWords).toHaveLength(0);

    // Grade first unseen word via known -> new = 1, total = 1 (100% new)
    expect(zen.markKnownDuringEncode(day1 + REVEAL_INPUT_DEBOUNCE_MS + 10)).toBe(true);
    expect(zen.dailyProgress).toEqual({
      total: 1,
      newCount: 1,
      reviewedCount: 0,
      newPercent: 100,
    });
    expect(zen.todayNewWords.map((word) => word.id)).toEqual([firstWordId]);

    // Grade second unseen word via REVEAL -> new = 2, total = 2 (100% new)
    const secondWordId = zen.currentCard?.id;
    zen.enterMasked();
    zen.enterReveal(day1 + 30_000);
    expect(zen.gradeCurrentCard('remembered', day1 + 30_000 + REVEAL_INPUT_DEBOUNCE_MS + 10)).toBe(
      true,
    );
    expect(zen.dailyProgress).toEqual({
      total: 2,
      newCount: 2,
      reviewedCount: 0,
      newPercent: 100,
    });
    expect(zen.todayNewWords.map((word) => word.id)).toEqual([firstWordId, secondWordId]);

    // Seed next card as previously seen and due -> grading it increments reviewedCount (67% new)
    const nextCard = zen.currentCard;
    expect(nextCard).not.toBeNull();
    if (nextCard) {
      zen.cards[nextCard.id] = {
        id: nextCard.id,
        rank: nextCard.rank,
        stage: 1,
        intervalDays: 2,
        recoveryIntervalDays: null,
        lastReviewedAt: day1 - 2 * 86_400_000,
        nextDueAt: day1,
        lapsedToday: false,
        cardsSinceLapse: 0,
        lapsesTodayCount: 0,
      };
    }
    expect(zen.markKnownDuringEncode(day1 + 60_000)).toBe(true);
    expect(zen.dailyProgress).toEqual({
      total: 3,
      newCount: 2,
      reviewedCount: 1,
      newPercent: 67,
    });
    expect(zen.todayNewWords).toHaveLength(2);

    // Wake hygiene on the next calendar day resets all counters & word list cleanly
    zen.runWakeHygiene(day2);
    expect(zen.dailyProgress).toEqual({
      total: 0,
      newCount: 0,
      reviewedCount: 0,
      newPercent: 0,
    });
    expect(zen.todayNewWords).toHaveLength(0);
  });

  it('opens the current Spanish word in Google Translate using a reusable named tab', () => {
    const zen = useZenStore();
    const focusSpy = vi.fn();
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue({ focus: focusSpy } as unknown as Window);

    zen.startStream(1_700_000_000_000);
    const word = zen.currentCard?.es ?? '';
    expect(word.length).toBeGreaterThan(0);

    zen.openGoogleTranslate();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(buildGoogleTranslateUrl(word), TRANSLATE_WINDOW_NAME);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    openSpy.mockRestore();
  });
});
