import { describe, expect, it, vi } from 'vitest';
import { useSwipeStream } from '@/composables/useSwipeStream';

function makeTouchEvent(x: number, y: number, type: 'start' | 'end'): TouchEvent {
  const touch = { clientX: x, clientY: y } as Touch;
  if (type === 'start') {
    return { touches: [touch] as unknown as TouchList } as TouchEvent;
  }
  return { changedTouches: [touch] as unknown as TouchList } as TouchEvent;
}

describe('useSwipeStream', () => {
  it('detects left, right, up, and down swipes and ignores small taps', () => {
    const onSwipeLeft = vi.fn();
    const onSwipeRight = vi.fn();
    const onSwipeUp = vi.fn();
    const onSwipeDown = vi.fn();

    const swipe = useSwipeStream({ onSwipeLeft, onSwipeRight, onSwipeUp, onSwipeDown });

    // Small movement (tap) must not trigger any swipe
    swipe.onTouchStart(makeTouchEvent(100, 100, 'start'));
    swipe.onTouchEnd(makeTouchEvent(112, 105, 'end'));
    expect(onSwipeLeft).not.toHaveBeenCalled();
    expect(onSwipeRight).not.toHaveBeenCalled();
    expect(onSwipeUp).not.toHaveBeenCalled();
    expect(onSwipeDown).not.toHaveBeenCalled();
    expect(swipe.wasRecentSwipe()).toBe(false);

    // Swipe right
    swipe.onTouchStart(makeTouchEvent(100, 100, 'start'));
    swipe.onTouchEnd(makeTouchEvent(180, 105, 'end'));
    expect(onSwipeRight).toHaveBeenCalledTimes(1);
    expect(swipe.wasRecentSwipe()).toBe(true);

    // Swipe left
    swipe.onTouchStart(makeTouchEvent(180, 100, 'start'));
    swipe.onTouchEnd(makeTouchEvent(100, 104, 'end'));
    expect(onSwipeLeft).toHaveBeenCalledTimes(1);

    // Swipe up
    swipe.onTouchStart(makeTouchEvent(100, 200, 'start'));
    swipe.onTouchEnd(makeTouchEvent(105, 110, 'end'));
    expect(onSwipeUp).toHaveBeenCalledTimes(1);

    // Swipe down
    swipe.onTouchStart(makeTouchEvent(100, 100, 'start'));
    swipe.onTouchEnd(makeTouchEvent(104, 190, 'end'));
    expect(onSwipeDown).toHaveBeenCalledTimes(1);
  });
});
