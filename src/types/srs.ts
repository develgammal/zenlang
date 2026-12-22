export type StreamState = 'IDLE' | 'ENCODE' | 'MASKED' | 'REVEAL';

export type ReviewGrade = 'remembered' | 'forgot' | 'known';

export interface CardStateDTO {
  id: string;
  rank: number;
  stage: number;
  intervalDays: number;
  recoveryIntervalDays: number | null;
  lastReviewedAt: number | null;
  nextDueAt: number | null;
  lapsedToday: boolean;
  cardsSinceLapse: number;
  lapsesTodayCount: number;
}

export interface GlobalSessionStateDTO {
  lastActivityAt: number;
  reviewStreakInCycle: number;
}

export interface CardStateMap {
  [cardId: string]: CardStateDTO;
}

export interface SrsSnapshotDTO {
  cards: CardStateMap;
  session: GlobalSessionStateDTO;
}
