import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

const COARSE_POINTER_QUERY = '(hover: none) and (pointer: coarse)';
const FINE_POINTER_QUERY = '(any-pointer: fine)';

function detectTouchOnly(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return (
    window.matchMedia(COARSE_POINTER_QUERY).matches &&
    !window.matchMedia(FINE_POINTER_QUERY).matches
  );
}

/**
 * Reactively distinguishes PC (keyboard/mouse) from phones and touchscreens:
 * - Starts in touch mode only on coarse-pointer devices without a fine mouse/trackpad
 *   (phones, tablets without mouse, mobile DevTools emulation).
 * - Automatically adapts live when switching between touch input and mouse/keyboard.
 */
export function useTouchDevice(): { isTouchDevice: Ref<boolean> } {
  const isTouchDevice = ref<boolean>(detectTouchOnly());
  let coarseQuery: MediaQueryList | null = null;
  let fineQuery: MediaQueryList | null = null;

  function syncFromMedia(): void {
    isTouchDevice.value = detectTouchOnly();
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      isTouchDevice.value = true;
    } else if (event.pointerType === 'mouse') {
      isTouchDevice.value = false;
    }
  }

  function handleKeyDown(): void {
    isTouchDevice.value = false;
  }

  onMounted(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (typeof window.matchMedia === 'function') {
      coarseQuery = window.matchMedia(COARSE_POINTER_QUERY);
      fineQuery = window.matchMedia(FINE_POINTER_QUERY);
      syncFromMedia();
      coarseQuery.addEventListener('change', syncFromMedia);
      fineQuery.addEventListener('change', syncFromMedia);
    }
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { passive: true });
  });

  onBeforeUnmount(() => {
    coarseQuery?.removeEventListener('change', syncFromMedia);
    fineQuery?.removeEventListener('change', syncFromMedia);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    }
  });

  return { isTouchDevice };
}
