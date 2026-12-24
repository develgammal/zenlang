import type {
  CardStateDTO,
  CardStateMap,
  CustomWordInputDTO,
  CustomWordParseResult,
  DailyProgressDTO,
  EncodeDurationSeconds,
  GlobalSessionStateDTO,
  PersistedDataDTO,
  SpeechRateOption,
  ThemeMode,
  UserSettingsDTO,
  VocabEntryDTO,
} from '@/types';

const VALID_DURATIONS: readonly EncodeDurationSeconds[] = [10, 15, 30, 45, 60];
const VALID_SPEECH_RATES: readonly SpeechRateOption[] = [0.5, 0.7, 1.0];
const LOCAL_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function createDefaultSettings(): UserSettingsDTO {
  return {
    encodeDurationSeconds: 30,
    theme: 'light',
    vocalMode: true,
    voiceURI: null,
    speechRate: 1.0,
  };
}

/**
 * Parse single or bulk-pasted custom words in format:
 * `es | en | exampleEs | exampleEn`
 * Lines with at least `es | en` are accepted; example fields default to empty string.
 */
export function parseCustomWordsInput(raw: string): CustomWordParseResult {
  const entries: CustomWordInputDTO[] = [];
  let skippedLines = 0;

  const lines = raw.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const parts = line.split('|').map((part) => part.trim());
    const es = parts[0] ?? '';
    const en = parts[1] ?? '';
    const exampleEs = parts[2] ?? '';
    const exampleEn = parts[3] ?? '';

    if (!es || !en) {
      skippedLines += 1;
      continue;
    }

    entries.push({ es, en, exampleEs, exampleEn });
  }

  return { entries, skippedLines };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function parseSettings(raw: unknown): UserSettingsDTO {
  const defaults = createDefaultSettings();
  if (!isRecord(raw)) {
    return defaults;
  }

  const duration = VALID_DURATIONS.includes(raw.encodeDurationSeconds as EncodeDurationSeconds)
    ? (raw.encodeDurationSeconds as EncodeDurationSeconds)
    : defaults.encodeDurationSeconds;

  const theme: ThemeMode =
    raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : defaults.theme;
  const vocalMode = typeof raw.vocalMode === 'boolean' ? raw.vocalMode : defaults.vocalMode;
  const voiceURI =
    typeof raw.voiceURI === 'string' && raw.voiceURI.length > 0 ? raw.voiceURI : null;
  const rawRate = raw.speechRate === 0.85 ? 0.7 : raw.speechRate;
  const speechRate = VALID_SPEECH_RATES.includes(rawRate as SpeechRateOption)
    ? (rawRate as SpeechRateOption)
    : defaults.speechRate;

  return {
    encodeDurationSeconds: duration,
    theme,
    vocalMode,
    voiceURI,
    speechRate,
  };
}

function parseDailyProgress(raw: unknown): DailyProgressDTO | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  if (
    typeof raw.dateKey !== 'string' ||
    !LOCAL_DATE_KEY_RE.test(raw.dateKey) ||
    !isFiniteNumber(raw.newCount) ||
    !isFiniteNumber(raw.reviewedCount)
  ) {
    return undefined;
  }
  const newWordIds = Array.isArray(raw.newWordIds)
    ? raw.newWordIds.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
  return {
    dateKey: raw.dateKey,
    newCount: Math.max(0, Math.floor(raw.newCount)),
    reviewedCount: Math.max(0, Math.floor(raw.reviewedCount)),
    newWordIds,
  };
}

function parseSession(raw: unknown): GlobalSessionStateDTO | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (!isFiniteNumber(raw.lastActivityAt) || !isFiniteNumber(raw.reviewStreakInCycle)) {
    return null;
  }
  const dailyProgress = parseDailyProgress(raw.dailyProgress);
  return {
    lastActivityAt: raw.lastActivityAt,
    reviewStreakInCycle: Math.max(0, Math.floor(raw.reviewStreakInCycle)),
    ...(dailyProgress ? { dailyProgress } : {}),
  };
}

function parseCard(raw: unknown): CardStateDTO | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.id !== 'string' ||
    !isFiniteNumber(raw.rank) ||
    !isFiniteNumber(raw.stage) ||
    !isFiniteNumber(raw.intervalDays) ||
    !isNullableNumber(raw.recoveryIntervalDays) ||
    !isNullableNumber(raw.lastReviewedAt) ||
    !isNullableNumber(raw.nextDueAt) ||
    typeof raw.lapsedToday !== 'boolean' ||
    !isFiniteNumber(raw.cardsSinceLapse) ||
    !isFiniteNumber(raw.lapsesTodayCount)
  ) {
    return null;
  }

  return {
    id: raw.id,
    rank: raw.rank,
    stage: Math.max(0, Math.floor(raw.stage)),
    intervalDays: Math.max(0, raw.intervalDays),
    recoveryIntervalDays: raw.recoveryIntervalDays,
    lastReviewedAt: raw.lastReviewedAt,
    nextDueAt: raw.nextDueAt,
    lapsedToday: raw.lapsedToday,
    cardsSinceLapse: Math.max(0, Math.floor(raw.cardsSinceLapse)),
    lapsesTodayCount: Math.max(0, Math.floor(raw.lapsesTodayCount)),
  };
}

function parseCustomWord(raw: unknown): VocabEntryDTO | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.id !== 'string' ||
    !isFiniteNumber(raw.rank) ||
    typeof raw.es !== 'string' ||
    typeof raw.en !== 'string' ||
    typeof raw.exampleEs !== 'string' ||
    typeof raw.exampleEn !== 'string'
  ) {
    return null;
  }

  return {
    id: raw.id,
    rank: raw.rank,
    es: raw.es,
    en: raw.en,
    exampleEs: raw.exampleEs,
    exampleEn: raw.exampleEn,
    pos: typeof raw.pos === 'string' ? raw.pos : undefined,
    isCustom: true,
  };
}

export function validatePersistedData(raw: unknown): PersistedDataDTO | null {
  if (!isRecord(raw) || raw.version !== 1) {
    return null;
  }

  const session = parseSession(raw.session);
  if (!session || !isRecord(raw.cards) || !Array.isArray(raw.customWords)) {
    return null;
  }

  const cards: CardStateMap = {};
  for (const [key, value] of Object.entries(raw.cards)) {
    const parsedCard = parseCard(value);
    if (parsedCard) {
      cards[key] = parsedCard;
    }
  }

  const customWords: VocabEntryDTO[] = [];
  for (const item of raw.customWords) {
    const parsedWord = parseCustomWord(item);
    if (parsedWord) {
      customWords.push(parsedWord);
    }
  }

  return {
    version: 1,
    updatedAt: isFiniteNumber(raw.updatedAt) ? raw.updatedAt : Date.now(),
    settings: parseSettings(raw.settings),
    session,
    cards,
    customWords,
  };
}
