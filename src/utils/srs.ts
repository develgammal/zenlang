import type {
  CardStateDTO,
  CardStateMap,
  GlobalSessionStateDTO,
  ReviewGrade,
  VocabEntryDTO,
} from '@/types';

export const MS_PER_DAY = 86_400_000;
export const STALE_ACTIVITY_MS = 12 * 3_600_000;

/**
 * Desirable-difficulty expanding spacing schedule (~85-87% target retrievability,
 * aligned with Cepeda et al. 2008 & FSRS efficiency frontier): cuts repetitive
 * review churn ~40% while keeping retrieval effortful and long-term retention high.
 */
export const STAGE_DAYS: readonly number[] = [2, 7, 20, 52, 130];
export const MATURE_GROWTH_FACTOR = 2.5;
export const MAX_INTERVAL_DAYS = 365;
export const MIN_FUZZ_INTERVAL_DAYS = 2;
export const MIN_FUZZED_DAYS = 1.5;
export const INTERVAL_FUZZ_SPAN = 0.12;

/**
 * Intra-day relearning waits 5 intervening cards to clear short-term working memory
 * for genuine retrieval practice, and defers to sleep consolidation after 2 lapses.
 */
export const MIN_CARDS_SINCE_LAPSE = 5;
export const MAX_LAPSES_BEFORE_DAMPEN = 2;
export const MATURE_LAPSE_MIN_DAYS = 6;
export const RECOVERY_INTERVAL_RATIO = 0.4;
export const MIN_RECOVERY_INTERVAL_DAYS = 4;

/**
 * Prior-knowledge & effortless-recognition fast-track when user marks a word
 * as already known during ENCODE.
 */
export const KNOWN_NEW_CARD_STAGE = 3;
export const KNOWN_EASY_MULTIPLIER = 1.4;

/**
 * Graded review-to-new pacing: keeps novelty flowing (50% fresh in steady state)
 * and tapers smoothly under backlog without ever hitting a monotonous 0%-new wall.
 */
export const REVIEWS_PER_NEW_CARD = 1;
export const MODERATE_DUE_THRESHOLD = 14;
export const MODERATE_FRAGILE_THRESHOLD = 12;
export const MODERATE_REVIEWS_PER_NEW_CARD = 2;
export const HEAVY_DUE_THRESHOLD = 26;
export const HEAVY_FRAGILE_THRESHOLD = 20;
export const HEAVY_REVIEWS_PER_NEW_CARD = 3;
export const SEVERE_DUE_THRESHOLD = 40;
export const SEVERE_FRAGILE_THRESHOLD = 28;
export const SEVERE_REVIEWS_PER_NEW_CARD = 6;

export function createInitialCardState(id: string, rank: number): CardStateDTO {
  return {
    id,
    rank,
    stage: 0,
    intervalDays: 0,
    recoveryIntervalDays: null,
    lastReviewedAt: null,
    nextDueAt: null,
    lapsedToday: false,
    cardsSinceLapse: 0,
    lapsesTodayCount: 0,
  };
}

export function toLocalDateKey(timestamp: number = Date.now()): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createInitialSessionState(now: number = Date.now()): GlobalSessionStateDTO {
  return {
    lastActivityAt: now,
    reviewStreakInCycle: 0,
    dailyProgress: {
      dateKey: toLocalDateKey(now),
      newCount: 0,
      reviewedCount: 0,
      newWordIds: [],
    },
  };
}

/**
 * Ensures `session.dailyProgress` is initialized for `now`'s local calendar date,
 * resetting `newCount`, `reviewedCount`, and `newWordIds` whenever the date changes.
 */
export function syncDailyProgressDate(
  session: GlobalSessionStateDTO,
  now: number = Date.now(),
): boolean {
  const todayKey = toLocalDateKey(now);
  if (!session.dailyProgress || session.dailyProgress.dateKey !== todayKey) {
    session.dailyProgress = {
      dateKey: todayKey,
      newCount: 0,
      reviewedCount: 0,
      newWordIds: [],
    };
    return true;
  }
  if (!Array.isArray(session.dailyProgress.newWordIds)) {
    session.dailyProgress.newWordIds = [];
  }
  return false;
}

/**
 * Returns the highest stage index whose base interval is <= `days` (with any
 * interval in [1, STAGE_DAYS[1]) mapped to stage 1 so post-lapse 1-day checks
 * and fuzzed stage-1 cards stay aligned).
 */
export function stageForInterval(days: number): number {
  if (days < 1) {
    return 0;
  }

  let matchedStage = 1;
  for (let i = 1; i < STAGE_DAYS.length; i += 1) {
    const stageDay = STAGE_DAYS[i];
    if (stageDay !== undefined && days >= stageDay) {
      matchedStage = i + 1;
    }
  }

  if (matchedStage < STAGE_DAYS.length) {
    return matchedStage;
  }

  let threshold = STAGE_DAYS[STAGE_DAYS.length - 1] ?? 130;
  while (matchedStage < 12) {
    const nextThreshold = Math.min(MAX_INTERVAL_DAYS, Math.round(threshold * MATURE_GROWTH_FACTOR));
    if (nextThreshold <= threshold || days < nextThreshold) {
      break;
    }
    threshold = nextThreshold;
    matchedStage += 1;
  }

  return matchedStage;
}

export function hasCalendarDateChanged(previousTimestamp: number, now: number): boolean {
  const prev = new Date(previousTimestamp);
  const curr = new Date(now);
  return (
    prev.getFullYear() !== curr.getFullYear() ||
    prev.getMonth() !== curr.getMonth() ||
    prev.getDate() !== curr.getDate()
  );
}

/**
 * Stale State Hygiene run on session start or wake:
 * If more than 12 hours elapsed OR the calendar date changed since `lastActivityAt`,
 * clear intra-day lapse flags so Friday lapses become normal Monday reviews.
 */
export function applyStaleStateHygiene(
  cards: CardStateMap,
  session: GlobalSessionStateDTO,
  now: number = Date.now(),
): boolean {
  let mutated = false;

  if (session.dailyProgress && session.dailyProgress.dateKey !== toLocalDateKey(now)) {
    syncDailyProgressDate(session, now);
    mutated = true;
  }

  if (session.lastActivityAt <= 0) {
    return mutated;
  }

  const isStale =
    now - session.lastActivityAt > STALE_ACTIVITY_MS ||
    hasCalendarDateChanged(session.lastActivityAt, now);

  if (!isStale) {
    return mutated;
  }

  for (const card of Object.values(cards)) {
    if (card.lapsedToday) {
      card.lapsedToday = false;
      card.lapsesTodayCount = 0;
      card.cardsSinceLapse = 0;
      card.nextDueAt = Math.min(card.nextDueAt ?? now, now);
      mutated = true;
    } else if (card.lapsesTodayCount > 0 || card.cardsSinceLapse > 0) {
      card.lapsesTodayCount = 0;
      card.cardsSinceLapse = 0;
      mutated = true;
    }
  }

  return mutated;
}

/**
 * Apply ±12% fuzz for intervals >= 2 days, clamped to [1.5, 365],
 * dispersing words learned in the same sitting so they do not return in lockstep.
 */
export function applyIntervalFuzz(days: number, rng: () => number = Math.random): number {
  if (days < MIN_FUZZ_INTERVAL_DAYS) {
    return days;
  }
  const factor = 1 - INTERVAL_FUZZ_SPAN + rng() * INTERVAL_FUZZ_SPAN * 2;
  const fuzzed = days * factor;
  return Math.min(MAX_INTERVAL_DAYS, Math.max(MIN_FUZZED_DAYS, fuzzed));
}

/**
 * Computes how many reviews to interleave before introducing the next fresh word
 * based on current due backlog and fragile (lapsed / reset / pending stage-1) count.
 */
export function getReviewsPerNewCard(dueCount: number, fragileCount: number): number {
  if (dueCount > SEVERE_DUE_THRESHOLD || fragileCount >= SEVERE_FRAGILE_THRESHOLD) {
    return SEVERE_REVIEWS_PER_NEW_CARD;
  }
  if (dueCount > HEAVY_DUE_THRESHOLD || fragileCount >= HEAVY_FRAGILE_THRESHOLD) {
    return HEAVY_REVIEWS_PER_NEW_CARD;
  }
  if (dueCount > MODERATE_DUE_THRESHOLD || fragileCount >= MODERATE_FRAGILE_THRESHOLD) {
    return MODERATE_REVIEWS_PER_NEW_CARD;
  }
  return REVIEWS_PER_NEW_CARD;
}

/**
 * Grade a card as `remembered`, `known` (effortless ENCODE recognition / prior knowledge),
 * or `forgot`, updating card SRS state, `cardsSinceLapse` counters on other lapsed cards,
 * and session timestamps.
 */
export function gradeCard(
  cards: CardStateMap,
  session: GlobalSessionStateDTO,
  entry: VocabEntryDTO,
  grade: ReviewGrade,
  now: number = Date.now(),
  rng: () => number = Math.random,
): CardStateDTO {
  const existing = cards[entry.id];
  const isFirstTimeSeen = existing === undefined || existing.lastReviewedAt === null;
  const card: CardStateDTO = existing ?? createInitialCardState(entry.id, entry.rank);
  cards[entry.id] = card;

  syncDailyProgressDate(session, now);
  if (session.dailyProgress) {
    if (isFirstTimeSeen) {
      session.dailyProgress.newCount += 1;
      const ids = session.dailyProgress.newWordIds ?? [];
      if (!ids.includes(entry.id)) {
        ids.push(entry.id);
      }
      session.dailyProgress.newWordIds = ids;
    } else {
      session.dailyProgress.reviewedCount += 1;
    }
  }

  // Increment cardsSinceLapse on all other currently lapsed cards
  for (const other of Object.values(cards)) {
    if (other.id !== card.id && other.lapsedToday) {
      other.cardsSinceLapse += 1;
    }
  }

  if (grade === 'forgot') {
    session.lastActivityAt = now;
    card.lastReviewedAt = now;
    card.lapsesTodayCount += 1;

    // Partial Stability Preservation (Savings in Relearning)
    if (card.intervalDays >= MATURE_LAPSE_MIN_DAYS && card.recoveryIntervalDays === null) {
      card.recoveryIntervalDays = Math.max(
        MIN_RECOVERY_INTERVAL_DAYS,
        Math.round(card.intervalDays * RECOVERY_INTERVAL_RATIO),
      );
    } else {
      card.recoveryIntervalDays = null;
      card.stage = 0;
    }

    // Intra-day Re-injection vs. Stubborn-word dampening
    if (card.lapsesTodayCount < MAX_LAPSES_BEFORE_DAMPEN) {
      card.lapsedToday = true;
      card.cardsSinceLapse = 0;
    } else {
      card.lapsedToday = false;
      card.cardsSinceLapse = 0;
      card.nextDueAt = now + MS_PER_DAY;
    }

    return card;
  }

  // Remembered or Known (Success)
  const isKnown = grade === 'known';
  const elapsedDays = card.lastReviewedAt !== null ? (now - card.lastReviewedAt) / MS_PER_DAY : 0;

  // Case A — Passing an Intra-Day Relearning Card (still requires 1-night sleep consolidation)
  if (card.lapsedToday) {
    card.lapsedToday = false;
    card.cardsSinceLapse = 0;
    card.intervalDays = 1;
    if (card.recoveryIntervalDays === null) {
      card.stage = 1;
    }
    card.lastReviewedAt = now;
    session.lastActivityAt = now;
    card.nextDueAt = now + MS_PER_DAY;
    return card;
  }

  let nextInterval: number;

  if (isKnown && card.lastReviewedAt === null) {
    // Case K — Unseen Prior-Knowledge Fast-Track (skip early infancy reviews)
    card.stage = KNOWN_NEW_CARD_STAGE;
    nextInterval = STAGE_DAYS[KNOWN_NEW_CARD_STAGE - 1] ?? 20;
  } else if (card.recoveryIntervalDays !== null) {
    // Case B — Passing Post-Sleep Check of a Previously Mature Word
    nextInterval = card.recoveryIntervalDays;
    card.recoveryIntervalDays = null;
    if (isKnown) {
      nextInterval = Math.min(MAX_INTERVAL_DAYS, Math.round(nextInterval * KNOWN_EASY_MULTIPLIER));
    }
    card.stage = stageForInterval(nextInterval);
  } else if (
    card.lastReviewedAt === null ||
    card.intervalDays <= 0 ||
    elapsedDays <= card.intervalDays + 0.5
  ) {
    // Case C — Normal On-Time Review (or first-ever active-recall review)
    card.stage += 1;
    if (card.stage <= STAGE_DAYS.length) {
      nextInterval = STAGE_DAYS[card.stage - 1] ?? 2;
    } else {
      nextInterval = Math.min(
        MAX_INTERVAL_DAYS,
        Math.round(card.intervalDays * MATURE_GROWTH_FACTOR),
      );
    }
    if (isKnown) {
      nextInterval = Math.min(MAX_INTERVAL_DAYS, Math.round(nextInterval * KNOWN_EASY_MULTIPLIER));
      card.stage = Math.max(card.stage, stageForInterval(nextInterval));
    }
  } else {
    // Case D — Overdue Return After Weekend / Holiday
    const overdueDays = elapsedDays - card.intervalDays;
    const cappedOverdue = Math.min(overdueDays, Math.max(7, card.intervalDays * 3));
    const effectiveBase = card.intervalDays + cappedOverdue * 0.7;
    const standardNext =
      card.stage < STAGE_DAYS.length
        ? (STAGE_DAYS[card.stage] ?? 2)
        : Math.round(card.intervalDays * MATURE_GROWTH_FACTOR);
    nextInterval = Math.min(
      MAX_INTERVAL_DAYS,
      Math.max(standardNext, Math.round(effectiveBase * 1.8)),
    );
    if (isKnown) {
      nextInterval = Math.min(MAX_INTERVAL_DAYS, Math.round(nextInterval * KNOWN_EASY_MULTIPLIER));
    }
    card.stage = Math.max(card.stage + 1, stageForInterval(nextInterval));
  }

  const finalInterval = applyIntervalFuzz(nextInterval, rng);
  card.intervalDays = finalInterval;
  card.lastReviewedAt = now;
  session.lastActivityAt = now;
  card.nextDueAt = now + finalInterval * MS_PER_DAY;

  return card;
}

export type SelectionSource = 'relearning' | 'due' | 'new' | 'fallback';

export interface NextCardSelection {
  readonly entry: VocabEntryDTO;
  readonly source: SelectionSource;
}

function relativeOverdueness(card: CardStateDTO, now: number): number {
  const referenceTime = card.lastReviewedAt ?? card.nextDueAt ?? now;
  const elapsedDays = Math.max(0, (now - referenceTime) / MS_PER_DAY);
  return elapsedDays / Math.max(1, card.intervalDays);
}

/**
 * Selects the next vocabulary card using ZenLang's invisible priority queue:
 * 1. Intra-day relearning (`lapsedToday && cardsSinceLapse >= 5`, oldest first)
 * 2. Graded interleaving between Due Reviews (ascending relative overdueness /
 *    descending retrievability) and New Unseen words (ascending frequency rank):
 *    - Normal/light load: 1:1 (50% fresh)
 *    - Moderate backlog:  2:1 (33% fresh)
 *    - Heavy backlog:     3:1 (25% fresh)
 *    - Severe backlog:    6:1 (~14% fresh)
 * Never returns the exact same card twice in a row when alternatives exist.
 */
export function selectNextCard(
  catalog: readonly VocabEntryDTO[],
  cards: CardStateMap,
  session: GlobalSessionStateDTO,
  lastCardId: string | null,
  now: number = Date.now(),
): NextCardSelection | null {
  if (catalog.length === 0) {
    return null;
  }

  const entryById = new Map<string, VocabEntryDTO>();
  for (const item of catalog) {
    entryById.set(item.id, item);
  }

  const avoidId = catalog.length > 1 ? lastCardId : null;

  // 1. Intra-day Relearning candidates (oldest lastReviewedAt first)
  const relearningCandidates: CardStateDTO[] = [];
  const dueCandidates: CardStateDTO[] = [];
  let dueCount = 0;
  let fragileCount = 0;

  for (const card of Object.values(cards)) {
    if (!entryById.has(card.id)) {
      continue;
    }

    const isSeen = card.lastReviewedAt !== null;
    const isDue = !card.lapsedToday && card.nextDueAt !== null && card.nextDueAt <= now;

    if (card.lapsedToday || (isSeen && card.stage === 0) || (isSeen && card.stage === 1 && isDue)) {
      fragileCount += 1;
    }

    if (card.lapsedToday) {
      if (card.cardsSinceLapse >= MIN_CARDS_SINCE_LAPSE && card.id !== avoidId) {
        relearningCandidates.push(card);
      }
      continue;
    }

    if (isDue) {
      dueCount += 1;
      if (card.id !== avoidId) {
        dueCandidates.push(card);
      }
    }
  }

  if (relearningCandidates.length > 0) {
    relearningCandidates.sort((a, b) => {
      const timeDiff = (a.lastReviewedAt ?? 0) - (b.lastReviewedAt ?? 0);
      return timeDiff !== 0 ? timeDiff : a.rank - b.rank;
    });
    const chosen = relearningCandidates[0];
    if (chosen) {
      const entry = entryById.get(chosen.id);
      if (entry) {
        return { entry, source: 'relearning' };
      }
    }
  }

  // Sort due multi-day reviews by ascending relative overdueness (descending retrievability)
  dueCandidates.sort((a, b) => {
    const overdueDiff = relativeOverdueness(a, now) - relativeOverdueness(b, now);
    if (Math.abs(overdueDiff) > 1e-9) {
      return overdueDiff;
    }
    return a.rank - b.rank;
  });

  // Next unseen word strictly ascending by frequency rank (custom words have rank <= 0 so they surface promptly)
  let nextNewEntry: VocabEntryDTO | null = null;
  for (const item of catalog) {
    if (item.id === avoidId) {
      continue;
    }
    const existing = cards[item.id];
    if (!existing || existing.lastReviewedAt === null) {
      if (nextNewEntry === null || item.rank < nextNewEntry.rank) {
        nextNewEntry = item;
      }
    }
  }

  // 2. Graded Interleaving: smoothly balance Due Reviews with New Unseen Words
  if (dueCandidates.length > 0) {
    const reviewsNeeded = getReviewsPerNewCard(dueCount, fragileCount);
    const shouldServeNew = nextNewEntry !== null && session.reviewStreakInCycle >= reviewsNeeded;

    if (shouldServeNew && nextNewEntry) {
      return { entry: nextNewEntry, source: 'new' };
    }

    const chosen = dueCandidates[0];
    if (chosen) {
      const entry = entryById.get(chosen.id);
      if (entry) {
        return { entry, source: 'due' };
      }
    }
  }

  // No multi-day due cards right now -> serve next unseen word
  if (nextNewEntry) {
    return { entry: nextNewEntry, source: 'new' };
  }

  // Fallback if all 5,000+ words have been seen and none are currently due:
  // serve any pending lapsed card first, otherwise the soonest-due card (avoiding immediate repeat).
  const allFallbackCandidates = catalog.filter((item) => item.id !== avoidId);
  const pool = allFallbackCandidates.length > 0 ? allFallbackCandidates : catalog;

  const sortedFallback = [...pool].sort((a, b) => {
    const cardA = cards[a.id];
    const cardB = cards[b.id];
    if (cardA?.lapsedToday && !cardB?.lapsedToday) return -1;
    if (!cardA?.lapsedToday && cardB?.lapsedToday) return 1;
    const dueA = cardA?.nextDueAt ?? Number.MAX_SAFE_INTEGER;
    const dueB = cardB?.nextDueAt ?? Number.MAX_SAFE_INTEGER;
    return dueA !== dueB ? dueA - dueB : a.rank - b.rank;
  });

  const fallbackEntry = sortedFallback[0];
  return fallbackEntry ? { entry: fallbackEntry, source: 'fallback' } : null;
}
