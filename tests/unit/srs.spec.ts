import { describe, expect, it } from 'vitest';
import type { CardStateMap, GlobalSessionStateDTO, VocabEntryDTO } from '@/types';
import {
  applyIntervalFuzz,
  applyStaleStateHygiene,
  createInitialCardState,
  createInitialSessionState,
  gradeCard,
  MS_PER_DAY,
  selectNextCard,
  STAGE_DAYS,
  stageForInterval,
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
      expect(stageForInterval(2.9)).toBe(1);
      expect(stageForInterval(3)).toBe(2);
      expect(stageForInterval(7)).toBe(3);
      expect(stageForInterval(16)).toBe(4);
      expect(stageForInterval(35)).toBe(5);
      expect(stageForInterval(77)).toBe(6);
      expect(stageForInterval(169)).toBe(7);
    });
  });

  describe('applyStaleStateHygiene', () => {
    it('does nothing when activity is recent on the same calendar day', () => {
      const baseTime = new Date(2026, 4, 15, 10, 0, 0).getTime();
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          lapsesTodayCount: 2,
          cardsSinceLapse: 1,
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
      expect(cards['es-0001']?.lapsesTodayCount).toBe(2);
    });

    it('clears Friday lapses on Monday return and ensures nextDueAt <= now', () => {
      const friday = new Date(2026, 4, 15, 16, 0, 0).getTime();
      const monday = new Date(2026, 4, 18, 9, 0, 0).getTime();
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          lapsesTodayCount: 2,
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
    it('preserves partial stability for mature cards (intervalDays >= 7)', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 5,
          intervalDays: 30,
          lastReviewedAt: now - 30 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'forgot', now, neutralRng);
      expect(updated.recoveryIntervalDays).toBe(9); // round(30 * 0.3)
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
          stage: 2,
          intervalDays: 3,
          lastReviewedAt: now - 3 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'forgot', now, neutralRng);
      expect(updated.recoveryIntervalDays).toBeNull();
      expect(updated.stage).toBe(0);
      expect(updated.lapsedToday).toBe(true);
    });

    it('applies stubborn-word dampening on 3rd lapse today', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          lapsedToday: true,
          lapsesTodayCount: 2,
          cardsSinceLapse: 3,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'forgot', now, neutralRng);
      expect(updated.lapsesTodayCount).toBe(3);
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

  describe('gradeCard — Remembered (Cases A, B, C, D & Fuzzing)', () => {
    it('Case A: passing intra-day relearning schedules 1-day post-sleep check and keeps recoveryIntervalDays', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          intervalDays: 30,
          recoveryIntervalDays: 9,
          lapsedToday: true,
          cardsSinceLapse: 4,
          lapsesTodayCount: 1,
          lastReviewedAt: now - 300_000,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(updated.lapsedToday).toBe(false);
      expect(updated.cardsSinceLapse).toBe(0);
      expect(updated.intervalDays).toBe(1);
      expect(updated.nextDueAt).toBe(now + MS_PER_DAY);
      expect(updated.recoveryIntervalDays).toBe(9);
    });

    it('Case B: passing post-sleep check restores recoveryIntervalDays and syncs stage', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 1,
          intervalDays: 1,
          recoveryIntervalDays: 9,
          lapsedToday: false,
          lastReviewedAt: now - MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(updated.recoveryIntervalDays).toBeNull();
      expect(updated.intervalDays).toBe(9);
      expect(updated.stage).toBe(stageForInterval(9)); // stage 3 (7..15)
      expect(updated.nextDueAt).toBe(now + 9 * MS_PER_DAY);
    });

    it('Case C: normal on-time progression follows STAGE_DAYS then 2.2x up to 365', () => {
      const [word] = makeVocab(1);
      let now = 1_700_000_000_000;
      const cards: CardStateMap = {};
      const session = createInitialSessionState(now);

      for (let i = 0; i < STAGE_DAYS.length; i += 1) {
        const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
        expect(updated.stage).toBe(i + 1);
        expect(updated.intervalDays).toBe(STAGE_DAYS[i]);
        now += (STAGE_DAYS[i] ?? 1) * MS_PER_DAY;
      }

      // Stage 6 -> round(35 * 2.2) = 77
      const stage6 = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(stage6.stage).toBe(6);
      expect(stage6.intervalDays).toBe(77);
    });

    it('Case D: overdue return grants capped spacing bonus and synchronises stage', () => {
      const [word] = makeVocab(1);
      const now = 1_700_000_000_000;
      // Card had interval 3 (stage 2), reviewed 13 days ago (overdueDays = 10)
      // cappedOverdue = min(10, max(7, 9)) = 9
      // effectiveBase = 3 + 9 * 0.7 = 9.3
      // standardNext = STAGE_DAYS[2] = 7
      // nextInterval = max(7, round(9.3 * 1.8)) = max(7, 17) = 17
      const cards: CardStateMap = {
        [word!.id]: {
          ...createInitialCardState(word!.id, word!.rank),
          stage: 2,
          intervalDays: 3,
          lastReviewedAt: now - 13 * MS_PER_DAY,
          nextDueAt: now - 10 * MS_PER_DAY,
        },
      };
      const session = createInitialSessionState(now);

      const updated = gradeCard(cards, session, word!, 'remembered', now, neutralRng);
      expect(updated.intervalDays).toBe(17);
      expect(updated.stage).toBe(4); // stageForInterval(17) === 4 > 2 + 1
    });

    it('applies ±10% fuzzing clamped to [3, 365] for intervals >= 3', () => {
      expect(applyIntervalFuzz(1, () => 0)).toBe(1);
      expect(applyIntervalFuzz(3, () => 0)).toBe(3); // 2.7 clamped to 3
      expect(applyIntervalFuzz(10, () => 0)).toBeCloseTo(9, 5);
      expect(applyIntervalFuzz(10, () => 1)).toBeCloseTo(11, 5);
      expect(applyIntervalFuzz(365, () => 1)).toBe(365);
    });
  });

  describe('selectNextCard — Invisible Priority Queue', () => {
    it('prioritizes intra-day relearning cards only once cardsSinceLapse >= 3 (oldest first)', () => {
      const vocab = makeVocab(5);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          lapsedToday: true,
          cardsSinceLapse: 2, // not ready yet
          lastReviewedAt: now - 500_000,
        },
        'es-0002': {
          ...createInitialCardState('es-0002', 2),
          lapsedToday: true,
          cardsSinceLapse: 4,
          lastReviewedAt: now - 200_000,
        },
        'es-0003': {
          ...createInitialCardState('es-0003', 3),
          lapsedToday: true,
          cardsSinceLapse: 3,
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

    it('interleaves 3 due reviews : 1 new unseen word in steady state', () => {
      const vocab = makeVocab(10);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          stage: 2,
          intervalDays: 3,
          lastReviewedAt: now - 3 * MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session: GlobalSessionStateDTO = {
        lastActivityAt: now,
        reviewStreakInCycle: 2,
      };

      const thirdReview = selectNextCard(vocab, cards, session, null, now);
      expect(thirdReview?.source).toBe('due');
      expect(thirdReview?.entry.id).toBe('es-0001');

      session.reviewStreakInCycle = 3;
      const newWord = selectNextCard(vocab, cards, session, 'es-0001', now);
      expect(newWord?.source).toBe('new');
      expect(newWord?.entry.id).toBe('es-0002'); // ascending by rank
    });

    it('engages invisible overload brake when dueCount > 12 (serves 100% due reviews)', () => {
      const vocab = makeVocab(20);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {};
      for (let i = 1; i <= 13; i += 1) {
        const id = `es-${String(i).padStart(4, '0')}`;
        cards[id] = {
          ...createInitialCardState(id, i),
          stage: 3,
          intervalDays: 7,
          lastReviewedAt: now - 8 * MS_PER_DAY,
          nextDueAt: now - MS_PER_DAY,
        };
      }
      const session: GlobalSessionStateDTO = {
        lastActivityAt: now,
        reviewStreakInCycle: 5, // would normally pull a new word, but brake is active
      };

      const selection = selectNextCard(vocab, cards, session, null, now);
      expect(selection?.source).toBe('due');
    });

    it('never serves the exact same card twice in a row when another card exists', () => {
      const vocab = makeVocab(2);
      const now = 1_700_000_000_000;
      const cards: CardStateMap = {
        'es-0001': {
          ...createInitialCardState('es-0001', 1),
          stage: 1,
          intervalDays: 1,
          lastReviewedAt: now - MS_PER_DAY,
          nextDueAt: now,
        },
      };
      const session = createInitialSessionState(now);

      const selection = selectNextCard(vocab, cards, session, 'es-0001', now);
      expect(selection?.entry.id).toBe('es-0002');
    });
  });
});
