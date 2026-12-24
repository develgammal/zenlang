import { describe, expect, it } from 'vitest';
import {
  createDefaultSettings,
  parseCustomWordsInput,
  validatePersistedData,
} from '@/utils/customWords';

describe('customWords & backup validation', () => {
  it('parses single and bulk custom word entries with pipe delimiters', () => {
    const input = [
      'el sosiego | stillness; calm | Busco un momento de sosiego. | I seek a moment of stillness.',
      'la brisa | breeze',
      '   ',
      'invalid line without separator',
      'el sendero | trail | Seguimos el sendero. | We followed the trail.',
    ].join('\n');

    const result = parseCustomWordsInput(input);
    expect(result.entries).toHaveLength(3);
    expect(result.skippedLines).toBe(1);
    expect(result.entries[0]).toEqual({
      es: 'el sosiego',
      en: 'stillness; calm',
      exampleEs: 'Busco un momento de sosiego.',
      exampleEn: 'I seek a moment of stillness.',
    });
    expect(result.entries[1]).toEqual({
      es: 'la brisa',
      en: 'breeze',
      exampleEs: '',
      exampleEn: '',
    });
  });

  it('validates well-formed v1 backup payloads and rejects malformed data', () => {
    const validPayload = {
      version: 1,
      updatedAt: 1_700_000_000_000,
      settings: createDefaultSettings(),
      session: { lastActivityAt: 1_700_000_000_000, reviewStreakInCycle: 2 },
      cards: {
        'es-0001': {
          id: 'es-0001',
          rank: 1,
          stage: 2,
          intervalDays: 3,
          recoveryIntervalDays: null,
          lastReviewedAt: 1_700_000_000_000,
          nextDueAt: 1_700_259_200_000,
          lapsedToday: false,
          cardsSinceLapse: 0,
          lapsesTodayCount: 0,
        },
      },
      customWords: [],
    };

    const validated = validatePersistedData(validPayload);
    expect(validated).not.toBeNull();
    expect(validated?.cards['es-0001']?.stage).toBe(2);

    expect(validatePersistedData(null)).toBeNull();
    expect(validatePersistedData({ version: 2 })).toBeNull();
    expect(validatePersistedData({ version: 1, session: 'bad' })).toBeNull();
  });

  it('validates 0.5, 0.7, 1.0 speech rates and migrates legacy 0.85 to 0.7', () => {
    const base = {
      version: 1,
      updatedAt: 1_700_000_000_000,
      session: { lastActivityAt: 1_700_000_000_000, reviewStreakInCycle: 0 },
      cards: {},
      customWords: [],
    };

    expect(
      validatePersistedData({ ...base, settings: { ...createDefaultSettings(), speechRate: 0.5 } })
        ?.settings.speechRate,
    ).toBe(0.5);
    expect(
      validatePersistedData({ ...base, settings: { ...createDefaultSettings(), speechRate: 0.7 } })
        ?.settings.speechRate,
    ).toBe(0.7);
    expect(
      validatePersistedData({ ...base, settings: { ...createDefaultSettings(), speechRate: 0.85 } })
        ?.settings.speechRate,
    ).toBe(0.7);
  });

  it('preserves valid session dailyProgress and tolerates legacy sessions without it', () => {
    const withDaily = {
      version: 1,
      updatedAt: 1_700_000_000_000,
      settings: createDefaultSettings(),
      session: {
        lastActivityAt: 1_700_000_000_000,
        reviewStreakInCycle: 1,
        dailyProgress: {
          dateKey: '2026-12-24',
          newCount: 4,
          reviewedCount: 6,
          newWordIds: ['es-0001', 'es-0002'],
        },
      },
      cards: {},
      customWords: [],
    };

    const validated = validatePersistedData(withDaily);
    expect(validated?.session.dailyProgress).toEqual({
      dateKey: '2026-12-24',
      newCount: 4,
      reviewedCount: 6,
      newWordIds: ['es-0001', 'es-0002'],
    });
  });
});
