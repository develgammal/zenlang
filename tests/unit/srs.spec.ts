import { describe, expect, it } from 'vitest';
import type { CardStateMap, GlobalSessionStateDTO, VocabEntryDTO } from '@/types';
import {
  applyIntervalFuzz,
  applyStaleStateHygiene,
  createInitialCardState,
  createInitialSessionState,
  getReviewsPerNewCard,
  gradeCard,
  KNOWN_NEW_CARD_STAGE,
  MS_PER_DAY,
  selectNextCard,
  STAGE_DAYS,
  stageForInterval,
  toLocalDateKey,
} from '@/utils/srs';

function makeVocab(count: number): VocabEntryDTO[] {
  return Array.from({ length: count }, (_, idx) => {
    const rank = idx + 1;
    return {
      id: `es-${String(rank).padStart(4, '0')}`,
      rank,
      es: `palabra${rank}`,
      en: `word ${rank}`,
      exampleEs: `Ejemplo con palabra${rank}.`,
      exampleEn: `Example with word ${rank}.`,
    };
  });
}

// Deterministic mid-point RNG (0.5 -> fuzz factor = 1.0, zero distortion)
const neutralRng = (): number => 0.5;

describe('SRS Scheduler', () => {
  describe('stageForInterval', () => {
    it('maps interval days accurately across stages 0 through 7', () => {
      expect(stageForInterval(0)).toBe(0);
      expect(stageForInterval(0.5)).toBe(0);
      expect(stageForInterval(1)).toBe(1);
      expect(stageForInterval(1.76)).toBe(1);
      expect(stageForInterval(2)).toBe(1);
      expect(stageForInterval(6.9)).toBe(1);
      expect(stageForInterval(7)).toBe(2);
      expect(stageForInterval(20)).toBe(3);
      expect(stageForInterval(52)).toBe(4);
      expect(stageForInterval(130)).toBe(5);
      expect(stageForInterval(325)).toBe(6);
      expect(stageForInterval(365)).toBe(7);
    });
  });

  describe('applyStaleStateHygiene', () => {
    it('does nothing when activity is recent on the same calendar day', () => {
      const baseTime = new Date(2026, 4, 15, 10, 0, 0).getTime();
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          lapsesTodayCount: 1,
          cardsSinceLapse: 2,
          nextDueAt: baseTime + MS_PER_DAY,
        },
      };
      const session: GlobalSessionStateDTO = {
        lastActivityAt: baseTime,
        reviewStreakInCycle: 1,
      };

      const changed = applyStaleStateHygiene(cards, session, baseTime + 2 * 3_600_000);
      expect(changed).toBe(false);
      expect(cards['es-0001']?.lapsedToday).toBe(true);
      expect(cards['es-0001']?.lapsesTodayCount).toBe(1);
    });

    it('clears Friday lapses on Monday return and ensures nextDueAt <= now', () => {
      const friday = new Date(2026, 4, 15, 16, 0, 0).getTime();
      const monday = new Date(2026, 4, 18, 9, 0, 0).getTime();
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          lapsesTodayCount: 1,
          cardsSinceLapse: 2,
          nextDueAt: monday + MS_PER_DAY,
        },
      };
      const session: GlobalSessionStateDTO = {
        lastActivityAt: friday,
        reviewStreakInCycle: 2,
      };

      const changed = applyStaleStateHygiene(cards, session, monday);
      expect(changed).toBe(true);
      expect(cards['es-0001']?.lapsedToday).toBe(false);
      expect(cards['es-0001']?.lapsesTodayCount).toBe(0);
      expect(cards['es-0001']?.cardsSinceLapse).toBe(0);
      expect(cards['es-0001']?.nextDueAt).toBe(monday);
    });

    it('clears lapsed flags when calendar date changes even if under 12 hours', () => {
      const lateNight = new Date(2026, 4, 15, 23, 30, 0).getTime();
      const nextMorning = new Date(2026, 4, 16, 7, 0, 0).getTime();
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          lapsesTodayCount: 1,
          cardsSinceLapse: 0,
          nextDueAt: null,
        },
      };
      const session: GlobalSessionStateDTO = {
        lastActivityAt: lateNight,
        reviewStreakInCycle: 0,
      };

      const changed = applyStaleStateHygiene(cards, session, nextMorning);
      expect(changed).toBe(true);
      expect(cards['es-0001']?.lapsedToday).toBe(false);
      expect(cards['es-0001']?.nextDueAt).toBe(nextMorning);
    });
  });

  describe('gradeCard — Forgot (Lapse)', () => {
    it('preserves 40% partial stability for mature cards (intervalDays >= 6, min 4)', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 4,
          intervalDays: 30,
          lastReviewedAt: now - 30 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'forgot', now, neutralRng);
      expect(updated.recoveryIntervalDays).toBe(12); // round(30 * 0.4)
      expect(updated.lapsedToday).toBe(true);
      expect(updated.lapsesTodayCount).toBe(1);
      expect(updated.cardsSinceLapse).toBe(0);
    });

    it('resets immature cards to stage 0 without recovery interval', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 1,
          intervalDays: 2,
          lastReviewedAt: now - 2 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'forgot', now, neutralRng);
      expect(updated.recoveryIntervalDays).toBeNull();
      expect(updated.stage).toBe(0);
      expect(updated.lapsedToday).toBe(true);
    });

    it('applies stubborn-word dampening on 2nd lapse today (defers to sleep consolidation)', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          lapsedToday: true,
          lapsesTodayCount: 1,
          cardsSinceLapse: 5,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'forgot', now, neutralRng);
      expect(updated.lapsesTodayCount).toBe(2);
      expect(updated.lapsedToday).toBe(false);
      expect(updated.nextDueAt).toBe(now + MS_PER_DAY);
    });

    it('increments cardsSinceLapse on all other lapsedToday cards when grading any card', () => {
      const [word1, word2] = makeVocab(2);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word1!.id]: {
          ...createInitialCardState(word1!.id, word1!.rank),
          lapsedToday: true,
          lapsesTodayCount: 1,
          cardsSinceLapse: 0,
        },
      };
      const session = createInitialSessionState(now);

      gradeCard(cards, session, word2!, 'remembered', now, neutralRng);
      expect(cards[word1!.id]?.cardsSinceLapse).toBe(1);
    });
  });

  describe('gradeCard — Remembered & Known (Cases A, B, C, D, K & Fuzzing)', () => {
    it('Case A: passing intra-day relearning schedules 1-day check, keeps recoveryIntervalDays, and sets stage 1 for immature cards', () => {
      const [matureWord, immatureWord] = makeVocab(2);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [matureWord!.id]: {
          ...createInitialCardState(matureWord!.id, matureWord!.rank),
          intervalDays: 30,
          recoveryIntervalDays: 12,
          lapsedToday: true,
          cardsSinceLapse: 5,
          lapsesTodayCount: 1,
          lastReviewedAt: now - 300_000,
        },
        [immatureWord!.id]: {
          ...createInitialCardState(immatureWord!.id, immatureWord!.rank),
          stage: 0,
          intervalDays: 2,
          recoveryIntervalDays: null,
          lapsedToday: true,
          cardsSinceLapse: 5,
          lapsesTodayCount: 1,
          lastReviewedAt: now - 300_000,
        },
      };
      const session = createInitialSessionState(now);

      const updatedMature = gradeCard(cards, session, matureWord!, 'remembered', now, neutralRng);
      expect(updatedMature.lapsedToday).toBe(false);
      expect(updatedMature.cardsSinceLapse).toBe(0);
      expect(updatedMature.intervalDays).toBe(1);
      expect(updatedMature.nextDueAt).toBe(now + MS_PER_DAY);
      expect(updatedMature.recoveryIntervalDays).toBe(12);

      // Immature card moves to stage 1 so passing tomorrow jumps straight to Stage 2 (7d), avoiding a double 1-day loop
      const updatedImmature = gradeCard(
        cards,
        session,
        immatureWord!,
        'remembered',
        now,
        neutralRng,
      );
      expect(updatedImmature.stage).toBe(1);
      expect(updatedImmature.intervalDays).toBe(1);

      const nextDay = gradeCard(
        cards,
        session,
        immatureWord!,
        'remembered',
        now + MS_PER_DAY,
        neutralRng,
      );
      expect(nextDay.stage).toBe(2);
      expect(nextDay.intervalDays).toBe(STAGE_DAYS[1]); // 7 days
    });

    it('Case B: passing post-sleep check restores recoveryIntervalDays and syncs stage', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 1,
          intervalDays: 1,
          recoveryIntervalDays: 12,
          lapsedToday: false,
          lastReviewedAt: now - MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(updated.recoveryIntervalDays).toBeNull();
      expect(updated.intervalDays).toBe(12);
      expect(updated.stage).toBe(stageForInterval(12)); // stage 2 (7..19)
      expect(updated.nextDueAt).toBe(now + 12 * MS_PER_DAY);
    });

    it('Case C: normal on-time progression follows STAGE_DAYS then 2.5x up to 365', () => {
      const [word] = makeVocab(1);
      let now = 1_700_000_000_000;
      const cards: CardStateMap = {};
      const session = createInitialSessionState(now);

      for (let i = 0; i < STAGE_DAYS.length; i += 1) {
        const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
        expect(updated.stage).toBe(i + 1);
        expect(updated.intervalDays).toBe(STAGE_DAYS[i]);
        now += (STAGE_DAYS[i] ?? 2) * MS_PER_DAY;
      }

      // Stage 6 -> round(130 * 2.5) = 325
      const stage6 = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(stage6.stage).toBe(6);
      expect(stage6.intervalDays).toBe(325);
    });

    it('Case D: overdue return grants capped spacing bonus and synchronises stage', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      // Card had interval 7 (stage 2), reviewed 21 days ago (overdueDays = 14)
      // cappedOverdue = min(14, max(7, 21)) = 14
      // effectiveBase = 7 + 14 * 0.7 = 16.8
      // standardNext = STAGE_DAYS[2] = 20
      // nextInterval = max(20, round(16.8 * 1.8)) = max(20, 30) = 30
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 2,
          intervalDays: 7,
          lastReviewedAt: now - 21 * MS_PER_DAY,
          nextDueAt: now - 14 * MS_PER_DAY,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(updated.intervalDays).toBe(30);
      expect(updated.stage).toBe(3); // stageForInterval(30) === 3
    });

    it('Case K: marking an unseen word as known fast-tracks to Stage 3, while reviewed/lapsed cards get bounded easy bonus or sleep check', () => {
      const [unseen, dueWord, lapsedWord] = makeVocab(3);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [dueWord!.id]: {
          ...createInitialCardState(dueWord!.id, dueWord!.rank),
          stage: 2,
          intervalDays: 7,
          lastReviewedAt: now - 7 * MS_PER_DAY,
          nextDueAt: now,
        },
        [lapsedWord!.id]: {
          ...createInitialCardState(lapsedWord!.id, lapsedWord!.rank),
          stage: 0,
          intervalDays: 2,
          lapsedToday: true,
          cardsSinceLapse: 5,
          lapsesTodayCount: 1,
          lastReviewedAt: now - 60_000,
        },
      };
      const session = createInitialSessionState(now);

      // Unseen word marked known jumps straight to Stage 3 (20 days)
      const fastTracked = gradeCard(cards, session, unseen!, 'known', now, neutralRng);
      expect(fastTracked.stage).toBe(KNOWN_NEW_CARD_STAGE);
      expect(fastTracked.intervalDays).toBe(STAGE_DAYS[KNOWN_NEW_CARD_STAGE - 1]); // 20

      // Existing due review marked known gets 1.4x easy bonus on top of Stage 3 (20 * 1.4 = 28)
      const easyReview = gradeCard(cards, session, dueWord!, 'known', now, neutralRng);
      expect(easyReview.intervalDays).toBe(28);
      expect(easyReview.stage).toBe(3);

      // Lapsed word marked known still requires 1-day post-sleep consolidation check
      const relearned = gradeCard(cards, session, lapsedWord!, 'known', now, neutralRng);
      expect(relearned.lapsedToday).toBe(false);
      expect(relearned.intervalDays).toBe(1);
      expect(relearned.stage).toBe(1);
    });

    it('applies ±12% fuzzing clamped to [1.5, 365] for intervals >= 2', () => {
      expect(applyIntervalFuzz(1, () => 0)).toBe(1);
      expect(applyIntervalFuzz(2, () => 0)).toBeCloseTo(1.76, 5);
      expect(applyIntervalFuzz(2, () => 0.5)).toBeCloseTo(2, 5);
      expect(applyIntervalFuzz(2, () => 1)).toBeCloseTo(2.24, 5);
      expect(applyIntervalFuzz(10, () => 0)).toBeCloseTo(8.8, 5);
      expect(applyIntervalFuzz(10, () => 1)).toBeCloseTo(11.2, 5);
      expect(applyIntervalFuzz(365, () => 1)).toBe(365);
    });
  });

  describe('selectNextCard — Invisible Priority Queue', () => {
    it('prioritizes intra-day relearning cards only once cardsSinceLapse >= 5 (oldest first)', () => {
      const vocab = makeVocab(5);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          cardsSinceLapse: 4, // not ready yet (needs 5)
          lastReviewedAt: now - 500_000,
        },
        'es-0002': {
          ...createInitialCardState('es-0002', 2),
          lapsedToday: true,
          cardsSinceLapse: 6,
          lastReviewedAt: now - 200_000,
        },
        'es-0003': {
          ...createInitialCardState('es-0003', 3),
          lapsedToday: true,
          cardsSinceLapse: 5,
          lastReviewedAt: now - 400_000, // older than es-0002
        },
      };
      const session = createInitialSessionState(now);

      const selection = selectNextCard(vocab, cards, session, null, now);
      expect(selection?.source).toBe('relearning');
      expect(selection?.entry.id).toBe('es-0003');
    });

    it('sorts due multi-day reviews by ascending relative overdueness (descending retrievability)', () => {
      const vocab = makeVocab(4);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        // Severely overdue: elapsed 10d on 1d interval -> overdueness = 10.0
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          stage: 1,
          intervalDays: 1,
          lastReviewedAt: now - 10 * MS_PER_DAY,
          nextDueAt: now - 9 * MS_PER_DAY,
        },
        // Gently overdue: elapsed 11d on 10d interval -> overdueness = 1.1 (most savable!)
        'es-0002': {
          ...createInitialCardState('es-0002', 2),
          stage: 3,
          intervalDays: 10,
          lastReviewedAt: now - 11 * MS_PER_DAY,
          nextDueAt: now - 1 * MS_PER_DAY,
        },
      };
      const session = createInitialSessionState(now);

      const selection = selectNextCard(vocab, cards, session, null, now);
      expect(selection?.source).toBe('due');
      expect(selection?.entry.id).toBe('es-0002');
    });

    it('interleaves 1 due review : 1 new unseen word in normal steady state (50% fresh)', () => {
      const vocab = makeVocab(10);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          stage: 2,
          intervalDays: 7,
          lastReviewedAt: now - 7 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session: GlobalSessionStateDTO = {
        lastActivityAt: now,
        reviewStreakInCycle: 0,
      };

      const firstReview = selectNextCard(vocab, cards, session, null, now);
      expect(firstReview?.source).toBe('due');
      expect(firstReview?.entry.id).toBe('es-0001');

      session.reviewStreakInCycle = 1;
      const newWord = selectNextCard(vocab, cards, session, 'es-0001', now);
      expect(newWord?.source).toBe('new');
      expect(newWord?.entry.id).toBe('es-0002'); // ascending by rank
    });

    it('tapers smoothly across moderate/heavy/severe backlogs without slamming a 0%-new wall', () => {
      expect(getReviewsPerNewCard(5, 3)).toBe(1);
      expect(getReviewsPerNewCard(15, 0)).toBe(2);
      expect(getReviewsPerNewCard(5, 12)).toBe(2);
      expect(getReviewsPerNewCard(27, 0)).toBe(3);
      expect(getReviewsPerNewCard(41, 0)).toBe(6);

      const vocab = makeVocab(50);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {};
      // 16 due cards -> moderate tier (2:1)
      for (let i = 1; i <= 16; i += 1) {
        const id = `es-${String(i).padStart(4, '0')}`;
        cards[id] = {
          ...createInitialCardState(id, i),
          stage: 3,
          intervalDays: 20,
          lastReviewedAt: now - 21 * MS_PER_DAY,
          nextDueAt: now - MS_PER_DAY,
        };
      }
      const session: GlobalSessionStateDTO = {
        lastActivityAt: now,
        reviewStreakInCycle: 1,
      };

      // At streak 1 under moderate load (needs 2), serves due review
      expect(selectNextCard(vocab, cards, session, null, now)?.source).toBe('due');
      // At streak 2 under moderate load, introduces a fresh word instead of blocking to 0%
      session.reviewStreakInCycle = 2;
      expect(selectNextCard(vocab, cards, session, null, now)?.source).toBe('new');
    });

    it('does not penalize healthy non-due Stage 1 cards sleeping in consolidation as fragile', () => {
      const vocab = makeVocab(30);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        // 1 due card
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          stage: 2,
          intervalDays: 7,
          lastReviewedAt: now - 7 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      // 20 newly learned Stage 1 cards scheduled 2 days in the future (NOT due, NOT lapsed)
      for (let i = 2; i <= 21; i += 1) {
        const id = `es-${String(i).padStart(4, '0')}`;
        cards[id] = {
          ...createInitialCardState(id, i),
          stage: 1,
          intervalDays: 2,
          lastReviewedAt: now - 3_600_000,
          nextDueAt: now + 2 * MS_PER_DAY,
        };
      }
      const session: GlobalSessionStateDTO = {
        lastActivityAt: now,
        reviewStreakInCycle: 1,
      };

      // Still 1:1 pace because those 20 cards are peacefully consolidating, not fragile!
      const selection = selectNextCard(vocab, cards, session, 'es-0001', now);
      expect(selection?.source).toBe('new');
      expect(selection?.entry.id).toBe('es-0022');
    });

    it('never serves the exact same card twice in a row when another card exists', () => {
      const vocab = makeVocab(2);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          stage: 1,
          intervalDays: 2,
          lastReviewedAt: now - 2 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const selection = selectNextCard(vocab, cards, session, 'es-0001', now);
      expect(selection?.entry.id).toBe('es-0002');
    });
  });

  describe('Daily progress tracking & midnight reset', () => {
    it('counts first-time words as new, previously-seen words as reviewed, and resets on a new local day', () => {
      const [word1, word2] = makeVocab(2);
      const day1 = new Date(2026, 4, 15, 14, 0, 0).getTime();
      const day2 = new Date(2026, 4, 16, 9, 0, 0).getTime();
      const cards: CardStateMap = {
        // word2 was already seen before today
        [word2!.id]: {
          ...createInitialCardState(word2!.id, word2!.rank),
          stage: 1,
          intervalDays: 2,
          lastReviewedAt: day1 - 2 * MS_PER_DAY,
          nextDueAt: day1,
        },
      };
      const session = createInitialSessionState(day1);

      // First-time word -> newCount = 1, recorded in newWordIds
      gradeCard(cards, session, word1!, 'remembered', day1, neutralRng);
      expect(session.dailyProgress).toEqual({
        dateKey: toLocalDateKey(day1),
        newCount: 1,
        reviewedCount: 0,
        newWordIds: [word1!.id],
      });

      // Previously seen word -> reviewedCount = 1 (newWordIds unchanged)
      gradeCard(cards, session, word2!, 'remembered', day1 + 60_000, neutralRng);
      expect(session.dailyProgress).toEqual({
        dateKey: toLocalDateKey(day1),
        newCount: 1,
        reviewedCount: 1,
        newWordIds: [word1!.id],
      });

      // Stale-state hygiene on the next calendar day resets daily counts & word list
      const changed = applyStaleStateHygiene(cards, session, day2);
      expect(changed).toBe(true);
      expect(session.dailyProgress).toEqual({
        dateKey: toLocalDateKey(day2),
        newCount: 0,
        reviewedCount: 0,
        newWordIds: [],
      });

      // Grading word1 again on day2 (now previously seen) counts as reviewed for day2
      gradeCard(cards, session, word1!, 'remembered', day2 + 60_000, neutralRng);
      expect(session.dailyProgress).toEqual({
        dateKey: toLocalDateKey(day2),
        newCount: 0,
        reviewedCount: 1,
        newWordIds: [],
      });
    });
  });
});
