import type {
  CardStateDTO,
  CardStateMap,
  GlobalSessionStateDTO,
  ReviewGrade,
  VocabEntryDTO,
} from '@/types';

export const MS_PER_DAY = 86_400_000;
export const STALE_ACTIVITY_MS = 12 * 3_600_000;
export const STAGE_DAYS: readonly number[] = [1, 3, 7, 16, 35];
export const MAX_INTERVAL_DAYS = 365;
export const MIN_FUZZ_INTERVAL_DAYS = 3;
export const MIN_CARDS_SINCE_LAPSE = 3;
export const MAX_LAPSES_BEFORE_DAMPEN = 3;
export const OVERLOAD_DUE_THRESHOLD = 12;
export const OVERLOAD_UNSTABLE_THRESHOLD = 20;
export const REVIEWS_PER_NEW_CARD = 3;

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

export function createInitialSessionState(now: number = Date.now()): GlobalSessionStateDTO {
  return {
    lastActivityAt: now,
    reviewStreakInCycle: 0,
  };
}

/**
 * Returns the highest stage index whose base interval is <= `days`,
 * keeping `stage` synchronised after overdue jumps or maturity recovery.
 */
export function stageForInterval(days: number): number {
  if (days < 1) {
    return 0;
  }

  let matchedStage = 0;
  for (let i = 0; i < STAGE_DAYS.length; i += 1) {
    const stageDay = STAGE_DAYS[i];
    if (stageDay !== undefined && days >= stageDay) {
      matchedStage = i + 1;
    }
  }

  if (matchedStage < STAGE_DAYS.length) {
    return matchedStage;
  }

  let threshold = STAGE_DAYS[STAGE_DAYS.length - 1] ?? 35;
  while (matchedStage < 12) {
    const nextThreshold = Math.min(MAX_INTERVAL_DAYS, Math.round(threshold * 2.2));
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
  if (session.lastActivityAt <= 0) {
    return false;
  }

  const isStale =
    now - session.lastActivityAt > STALE_ACTIVITY_MS ||
    hasCalendarDateChanged(session.lastActivityAt, now);

  if (!isStale) {
    return false;
  }

  let mutated = false;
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
 * Apply ±10% fuzz for intervals >= 3 days, clamped strictly to [3, 365].
 */
export function applyIntervalFuzz(days: number, rng: () => number = Math.random): number {
  if (days < MIN_FUZZ_INTERVAL_DAYS) {
    return days;
  }
  const fuzzed = days * (0.9 + rng() * 0.2);
  return Math.min(MAX_INTERVAL_DAYS, Math.max(MIN_FUZZ_INTERVAL_DAYS, fuzzed));
}

/**
 * Grade a card as `remembered` or `forgot`, updating card SRS state,
 * `cardsSinceLapse` counters on all other lapsed cards, and session timestamps.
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
  const card: CardStateDTO = existing ?? createInitialCardState(entry.id, entry.rank);
  cards[entry.id] = card;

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
    if (card.intervalDays >= 7 && card.recoveryIntervalDays === null) {
      card.recoveryIntervalDays = Math.max(3, Math.round(card.intervalDays * 0.3));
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

  // Remembered (Success)
  const elapsedDays = card.lastReviewedAt !== null ? (now - card.lastReviewedAt) / MS_PER_DAY : 0;

  // Case A — Passing an Intra-Day Relearning Card
  if (card.lapsedToday) {
    card.lapsedToday = false;
    card.cardsSinceLapse = 0;
    card.intervalDays = 1;
    card.lastReviewedAt = now;
    session.lastActivityAt = now;
    card.nextDueAt = now + MS_PER_DAY;
    return card;
  }

  let nextInterval: number;

  // Case B — Passing Post-Sleep Check of a Previously Mature Word
  if (card.recoveryIntervalDays !== null) {
    nextInterval = card.recoveryIntervalDays;
    card.recoveryIntervalDays = null;
    card.stage = stageForInterval(nextInterval);
  } else if (
    card.lastReviewedAt === null ||
    card.intervalDays <= 0 ||
    elapsedDays <= card.intervalDays + 0.5
  ) {
    // Case C — Normal On-Time Review (or first-ever review)
    card.stage += 1;
    if (card.stage <= STAGE_DAYS.length) {
      nextInterval = STAGE_DAYS[card.stage - 1] ?? 1;
    } else {
      nextInterval = Math.min(MAX_INTERVAL_DAYS, Math.round(card.intervalDays * 2.2));
    }
  } else {
    // Case D — Overdue Return After Weekend / Holiday
    const overdueDays = elapsedDays - card.intervalDays;
    const cappedOverdue = Math.min(overdueDays, Math.max(7, card.intervalDays * 3));
    const effectiveBase = card.intervalDays + cappedOverdue * 0.7;
    const standardNext =
      card.stage < STAGE_DAYS.length
        ? (STAGE_DAYS[card.stage] ?? 1)
        : Math.round(card.intervalDays * 2.2);
    nextInterval = Math.min(
      MAX_INTERVAL_DAYS,
      Math.max(standardNext, Math.round(effectiveBase * 1.8)),
    );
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
 * 1. Intra-day relearning (`lapsedToday && cardsSinceLapse >= 3`, oldest first)
 * 2. Overload / post-break brake (`dueCount > 12 || unstableCount >= 20`) -> 100% due reviews
 * 3. Steady-state 3:1 interleaving (Due Reviews sorted by ascending relative overdueness vs. New Unseen ascending by rank)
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
  let unstableCount = 0;

  for (const card of Object.values(cards)) {
    if (!entryById.has(card.id)) {
      continue;
    }

    const isSeen = card.lastReviewedAt !== null;
    if (isSeen && (card.stage <= 1 || card.lapsedToday)) {
      unstableCount += 1;
    }

    if (card.lapsedToday) {
      if (card.cardsSinceLapse >= MIN_CARDS_SINCE_LAPSE && card.id !== avoidId) {
        relearningCandidates.push(card);
      }
      continue;
    }

    if (card.nextDueAt !== null && card.nextDueAt <= now) {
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

  const overloadBrakeActive =
    dueCount > OVERLOAD_DUE_THRESHOLD || unstableCount >= OVERLOAD_UNSTABLE_THRESHOLD;

  // 2. Post-Break Re-entry / Overload Brake: 100% due reviews while overloaded
  if (overloadBrakeActive && dueCandidates.length > 0) {
    const chosen = dueCandidates[0];
    if (chosen) {
      const entry = entryById.get(chosen.id);
      if (entry) {
        return { entry, source: 'due' };
      }
    }
  }

  // 3. Steady-State Interleaving: 3 Due Reviews : 1 New Unseen Word
  if (dueCandidates.length > 0) {
    const shouldServeNew =
      !overloadBrakeActive &&
      nextNewEntry !== null &&
      session.reviewStreakInCycle >= REVIEWS_PER_NEW_CARD;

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
