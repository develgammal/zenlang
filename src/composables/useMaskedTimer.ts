import { computed, onScopeDispose, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { StreamState } from '@/types';

const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3_600;
const SECONDS_PER_DAY = 86_400;

/**
 * Formats an elapsed duration in an ultra-minimal human-readable form
 * supporting seconds, minutes, hours, and days:
 * - < 1m:  `0s`, `42s`
 * - < 1h:  `1m 05s`, `14m 30s`
 * - < 24h: `1h`, `2h 15m`
 * - >= 1d: `1d`, `3d 4h`
 */
export function formatElapsedCompact(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / MS_PER_SECOND));

  if (totalSeconds < SECONDS_PER_MINUTE) {
    return `${totalSeconds}s`;
  }

  if (totalSeconds < SECONDS_PER_HOUR) {
    const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
    const seconds = totalSeconds % SECONDS_PER_MINUTE;
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }

  if (totalSeconds < SECONDS_PER_DAY) {
    const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
    const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }

  const days = Math.floor(totalSeconds / SECONDS_PER_DAY);
  const hours = Math.floor((totalSeconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

export interface UseMaskedTimerOptions {
  streamState: Ref<StreamState>;
  encodeCycleId: Ref<number>;
}

export interface UseMaskedTimerReturn {
  elapsedMs: Ref<number>;
  formattedElapsed: ComputedRef<string>;
}

/**
 * Wall-clock elapsed timer that starts fresh at 0 whenever a card enters
 * MASKED (English-only) mode and accurately tracks elapsed seconds, minutes,
 * hours, and days even across tab sleep or device lock.
 */
export function useMaskedTimer(options: UseMaskedTimerOptions): UseMaskedTimerReturn {
  const elapsedMs = ref<number>(0);
  let startTimeMs: number | null = null;
  let intervalId: ReturnType<typeof setInterval> | null = null;

  function stopTimer(): void {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    startTimeMs = null;
  }

  function syncElapsed(): void {
    if (startTimeMs === null) {
      return;
    }
    elapsedMs.value = Math.max(0, Date.now() - startTimeMs);
  }

  function startTimer(): void {
    stopTimer();
    startTimeMs = Date.now();
    elapsedMs.value = 0;
    intervalId = setInterval(syncElapsed, MS_PER_SECOND);
  }

  function handleVisibilityChange(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      syncElapsed();
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  watch(
    [options.streamState, options.encodeCycleId],
    ([state]) => {
      if (state === 'MASKED') {
        startTimer();
      } else {
        stopTimer();
        elapsedMs.value = 0;
      }
    },
    { immediate: true },
  );

  onScopeDispose(() => {
    stopTimer();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  });

  const formattedElapsed = computed<string>(() => formatElapsedCompact(elapsedMs.value));

  return {
    elapsedMs,
    formattedElapsed,
  };
}
