import { onScopeDispose, ref, watch, type Ref } from 'vue';
import type { StreamState } from '@/types';

export interface UseEncodeTimerOptions {
  streamState: Ref<StreamState>;
  encodeCycleId: Ref<number>;
  durationSeconds: Ref<number>;
  onComplete: () => void;
}

export interface UseEncodeTimerReturn {
  remainingRatio: Ref<number>;
}

const TICK_INTERVAL_MS = 50;

/**
 * Drives the ENCODE phase countdown using wall-clock timestamps so tab throttling
 * or sleep never freezes the transition to MASKED. Never runs in MASKED or REVEAL.
 */
export function useEncodeTimer(options: UseEncodeTimerOptions): UseEncodeTimerReturn {
  const remainingRatio = ref<number>(1);
  let startTimeMs: number | null = null;
  let durationMs = 0;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  function stopTimers(): void {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    startTimeMs = null;
  }

  function finishCycle(): void {
    stopTimers();
    remainingRatio.value = 0;
    if (options.streamState.value === 'ENCODE') {
      options.onComplete();
    }
  }

  function syncProgress(): void {
    if (startTimeMs === null || durationMs <= 0) {
      return;
    }
    const elapsed = Date.now() - startTimeMs;
    if (elapsed >= durationMs) {
      finishCycle();
      return;
    }
    remainingRatio.value = Math.max(0, Math.min(1, 1 - elapsed / durationMs));
  }

  function startCycle(): void {
    stopTimers();
    durationMs = Math.max(1000, options.durationSeconds.value * 1000);
    startTimeMs = Date.now();
    remainingRatio.value = 1;

    timeoutId = setTimeout(finishCycle, durationMs);
    intervalId = setInterval(syncProgress, TICK_INTERVAL_MS);
  }

  function handleVisibilityChange(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      syncProgress();
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  watch(
    [options.streamState, options.encodeCycleId],
    ([state]) => {
      if (state === 'ENCODE') {
        startCycle();
      } else {
        stopTimers();
        remainingRatio.value = state === 'IDLE' ? 1 : 0;
      }
    },
    { immediate: true },
  );

  onScopeDispose(() => {
    stopTimers();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  });

  return {
    remainingRatio,
  };
}
