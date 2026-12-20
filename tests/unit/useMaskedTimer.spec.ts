import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { formatElapsedCompact, useMaskedTimer } from '@/composables/useMaskedTimer';
import type { StreamState } from '@/types';

describe('formatElapsedCompact', () => {
  it('formats seconds, minutes, hours, and days concisely', () => {
    expect(formatElapsedCompact(0)).toBe('0s');
    expect(formatElapsedCompact(9_400)).toBe('9s');
    expect(formatElapsedCompact(59_999)).toBe('59s');
    expect(formatElapsedCompact(60_000)).toBe('1m 00s');
    expect(formatElapsedCompact(125_000)).toBe('2m 05s');
    expect(formatElapsedCompact(3_600_000)).toBe('1h');
    expect(formatElapsedCompact(3_600_000 + 14 * 60_000)).toBe('1h 14m');
    expect(formatElapsedCompact(86_400_000)).toBe('1d');
    expect(formatElapsedCompact(2 * 86_400_000 + 5 * 3_600_000)).toBe('2d 5h');
  });
});

describe('useMaskedTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts elapsed time during MASKED and resets cleanly for each new card', async () => {
    const scope = effectScope();
    const streamState = ref<StreamState>('ENCODE');
    const encodeCycleId = ref<number>(1);

    const timer = scope.run(() => useMaskedTimer({ streamState, encodeCycleId }));
    expect(timer?.formattedElapsed.value).toBe('0s');

    // Does not count during ENCODE
    vi.advanceTimersByTime(5_000);
    expect(timer?.formattedElapsed.value).toBe('0s');

    // Starts fresh when entering MASKED
    streamState.value = 'MASKED';
    await nextTick();
    expect(timer?.formattedElapsed.value).toBe('0s');

    vi.advanceTimersByTime(65_000);
    expect(timer?.formattedElapsed.value).toBe('1m 05s');

    // Resets when revealed and starts fresh at 0s on the next flipped card
    streamState.value = 'REVEAL';
    await nextTick();
    expect(timer?.formattedElapsed.value).toBe('0s');

    encodeCycleId.value = 2;
    streamState.value = 'ENCODE';
    await nextTick();
    streamState.value = 'MASKED';
    await nextTick();
    expect(timer?.formattedElapsed.value).toBe('0s');

    vi.advanceTimersByTime(12_000);
    expect(timer?.formattedElapsed.value).toBe('12s');

    scope.stop();
  });
});
