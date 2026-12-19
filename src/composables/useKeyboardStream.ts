import { onBeforeUnmount, onMounted } from 'vue';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useZenStore } from '@/stores/useZenStore';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

/**
 * Registers global keyboard interactions for ZenLang's strict state machine
 * and runs wake-up stale state hygiene when the browser tab returns to foreground.
 */
export function useKeyboardStream(): void {
  const zenStore = useZenStore();
  const settingsStore = useSettingsStore();

  function onKeyDown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) {
      return;
    }

    if (event.key === 'Escape' && settingsStore.drawerOpen) {
      event.preventDefault();
      settingsStore.closeDrawer();
      return;
    }

    if (settingsStore.drawerOpen || isEditableElement(event.target)) {
      return;
    }

    const isSpace = event.code === 'Space' || event.key === ' ';
    const isArrowRight = event.key === 'ArrowRight';
    const isArrowLeft = event.key === 'ArrowLeft';

    if (!isSpace && !isArrowRight && !isArrowLeft) {
      return;
    }

    // Avoid firing duplicate Space action when a specific button (e.g. speaker or header control) is focused
    if (isSpace && event.target instanceof HTMLButtonElement) {
      const roleAttr = event.target.dataset.zenControl;
      if (roleAttr === 'utility' || roleAttr === 'speaker') {
        return;
      }
    }

    const state = zenStore.streamState;

    if (state === 'IDLE' && isSpace) {
      event.preventDefault();
      zenStore.startStream();
      return;
    }

    if (state === 'ENCODE' && (isSpace || isArrowRight)) {
      event.preventDefault();
      zenStore.markKnownDuringEncode();
      return;
    }

    if (state === 'MASKED' && isSpace) {
      event.preventDefault();
      zenStore.enterReveal();
      return;
    }

    if (state === 'REVEAL') {
      if (isArrowRight || isSpace) {
        event.preventDefault();
        zenStore.gradeCurrentCard('remembered');
      } else if (isArrowLeft) {
        event.preventDefault();
        zenStore.gradeCurrentCard('forgot');
      }
    }
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === 'visible') {
      zenStore.runWakeHygiene();
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibilityChange);
  });

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  });
}
