import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { REVEAL_INPUT_DEBOUNCE_MS, useZenStore } from '@/stores/useZenStore';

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
});
