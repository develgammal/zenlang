import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { useEncodeTimer } from '@/composables/useEncodeTimer';
import type { StreamState } from '@/types';

describe('useEncodeTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shrinks remainingRatio during ENCODE and invokes onComplete when elapsed', async () => {
    const scope = effectScope();
    const streamState = ref<StreamState>('IDLE');
    const encodeCycleId = ref<number>(0);
    const durationSeconds = ref<number>(10);
    const onComplete = vi.fn();

    const timer = scope.run(() =>
      useEncodeTimer({
        streamState,
        encodeCycleId,
        durationSeconds,
        onComplete,
      }),
    );

    expect(timer?.remainingRatio.value).toBe(1);

    streamState.value = 'ENCODE';
    encodeCycleId.value = 1;
    await nextTick();

    vi.advanceTimersByTime(5000);
    expect(timer?.remainingRatio.value).toBeCloseTo(0.5, 1);
    expect(onComplete).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(timer?.remainingRatio.value).toBe(0);

    scope.stop();
  });

  it('stops timers immediately when leaving ENCODE state', async () => {
    const scope = effectScope();
    const streamState = ref<StreamState>('ENCODE');
    const encodeCycleId = ref<number>(1);
    const durationSeconds = ref<number>(30);
    const onComplete = vi.fn();

    scope.run(() =>
      useEncodeTimer({
        streamState,
        encodeCycleId,
        durationSeconds,
        onComplete,
      }),
    );

    vi.advanceTimersByTime(5000);
    streamState.value = 'MASKED';
    await nextTick();

    vi.advanceTimersByTime(30_000);
    expect(onComplete).not.toHaveBeenCalled();

    scope.stop();
  });
});
