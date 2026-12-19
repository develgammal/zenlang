export interface SwipeHandlers {
  readonly onSwipeLeft?: () => void;
  readonly onSwipeRight?: () => void;
  readonly onSwipeUp?: () => void;
  readonly onSwipeDown?: () => void;
}

export interface UseSwipeStreamReturn {
  readonly onTouchStart: (event: TouchEvent) => void;
  readonly onTouchEnd: (event: TouchEvent) => void;
  readonly onTouchCancel: () => void;
  readonly wasRecentSwipe: () => boolean;
}

const MIN_SWIPE_DISTANCE_PX = 40;
const AXIS_DOMINANCE_RATIO = 1.25;
const CLICK_SUPPRESSION_MS = 350;

/**
 * Recognizes single-finger directional swipes (left, right, up, down) on the
 * vocabulary card while suppressing any trailing synthetic click after a swipe.
 */
export function useSwipeStream(handlers: SwipeHandlers): UseSwipeStreamReturn {
  let startX: number | null = null;
  let startY: number | null = null;
  let lastSwipeAt = 0;

  function resetTouch(): void {
    startX = null;
    startY = null;
  }

  function onTouchStart(event: TouchEvent): void {
    if (event.touches.length !== 1) {
      resetTouch();
      return;
    }
    const touch = event.touches[0];
    if (!touch) {
      resetTouch();
      return;
    }
    startX = touch.clientX;
    startY = touch.clientY;
  }

  function onTouchEnd(event: TouchEvent): void {
    if (startX === null || startY === null) {
      return;
    }
    const touch = event.changedTouches[0];
    if (!touch) {
      resetTouch();
      return;
    }

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    resetTouch();

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX >= MIN_SWIPE_DISTANCE_PX && absX > absY * AXIS_DOMINANCE_RATIO) {
      lastSwipeAt = Date.now();
      if (dx > 0) {
        handlers.onSwipeRight?.();
      } else {
        handlers.onSwipeLeft?.();
      }
      return;
    }

    if (absY >= MIN_SWIPE_DISTANCE_PX && absY > absX * AXIS_DOMINANCE_RATIO) {
      lastSwipeAt = Date.now();
      if (dy < 0) {
        handlers.onSwipeUp?.();
      } else {
        handlers.onSwipeDown?.();
      }
    }
  }

  function onTouchCancel(): void {
    resetTouch();
  }

  function wasRecentSwipe(): boolean {
    return Date.now() - lastSwipeAt < CLICK_SUPPRESSION_MS;
  }

  return {
    onTouchStart,
    onTouchEnd,
    onTouchCancel,
    wasRecentSwipe,
  };
}
