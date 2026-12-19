import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

const COARSE_POINTER_QUERY = '(hover: none) and (pointer: coarse)';

function matchesTouchPhone(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(COARSE_POINTER_QUERY).matches;
}

/**
 * Reactively detects touch-primary mobile/phone environments using
 * `(hover: none) and (pointer: coarse)` so laptops with touchscreens keep
 * desktop keyboard hints while phones automatically switch to touch/swipe hints.
 */
export function useTouchDevice(): { isTouchDevice: Ref<boolean> } {
  const isTouchDevice = ref<boolean>(matchesTouchPhone());
  let mediaQuery: MediaQueryList | null = null;

  function handleChange(event: MediaQueryListEvent): void {
    isTouchDevice.value = event.matches;
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    mediaQuery = window.matchMedia(COARSE_POINTER_QUERY);
    isTouchDevice.value = mediaQuery.matches;
    mediaQuery.addEventListener('change', handleChange);
  });

  onBeforeUnmount(() => {
    mediaQuery?.removeEventListener('change', handleChange);
  });

  return { isTouchDevice };
}
