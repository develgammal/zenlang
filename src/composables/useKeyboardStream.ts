import { onBeforeUnmount, onMounted, watch } from 'vue';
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

function blurActiveControl(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const active = document.activeElement;
  if (active instanceof HTMLElement && !isEditableElement(active) && active !== document.body) {
    active.blur();
  }
}

/**
 * Registers global keyboard interactions for ZenLang's strict state machine
 * and runs wake-up stale state hygiene when the browser tab returns to foreground.
 */
export function useKeyboardStream(): void {
  const zenStore = useZenStore();
  const settingsStore = useSettingsStore();

  // Reset any lingering button/card focus whenever the stream phase or active card changes
  watch([() => zenStore.streamState, () => zenStore.encodeCycleId], () => {
    if (!settingsStore.drawerOpen) {
      blurActiveControl();
    }
  });

  function onKeyDown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) {
      return;
    }

    if (event.key === 'Escape') {
      if (zenStore.todayModalOpen) {
        event.preventDefault();
        zenStore.closeTodayModal();
        return;
      }
      if (settingsStore.drawerOpen) {
        event.preventDefault();
        settingsStore.closeDrawer();
        return;
      }
    }

    if (settingsStore.drawerOpen || zenStore.todayModalOpen || isEditableElement(event.target)) {
      return;
    }

    const state = zenStore.streamState;
    const isSpace = event.code === 'Space' || event.key === ' ';
    const isEnter = event.key === 'Enter';
    const isArrowRight = event.key === 'ArrowRight';
    const isArrowLeft = event.key === 'ArrowLeft';
    const isArrowUp = event.key === 'ArrowUp';
    const isArrowDown = event.key === 'ArrowDown';
    const isTranslateKey = event.key === 'g' || event.key === 'G';

    // Avoid firing duplicate Space/Enter action when a specific utility or active inline control is focused
    if ((isSpace || isEnter) && event.target instanceof HTMLButtonElement) {
      const roleAttr = event.target.dataset.zenControl;
      if (
        roleAttr === 'utility' ||
        ((roleAttr === 'speaker' || roleAttr === 'lookup') && state !== 'MASKED')
      ) {
        return;
      }
    }

    if (state === 'MASKED' && (isSpace || isArrowRight || isArrowLeft)) {
      event.preventDefault();
      zenStore.enterReveal();
      return;
    }

    if ((state === 'ENCODE' || state === 'REVEAL') && isTranslateKey) {
      event.preventDefault();
      zenStore.openGoogleTranslate();
      return;
    }

    if ((state === 'ENCODE' || state === 'REVEAL') && (isArrowUp || isArrowDown)) {
      event.preventDefault();
      if (isArrowUp) {
        zenStore.speakCurrentWord();
      } else {
        zenStore.speakCurrentSentence();
      }
      return;
    }

    if (!isSpace && !isArrowRight && !isArrowLeft) {
      return;
    }

    if (state === 'IDLE' && isSpace) {
      event.preventDefault();
      zenStore.startStream();
      return;
    }

    if (state === 'ENCODE' && isArrowRight) {
      event.preventDefault();
      zenStore.markKnownDuringEncode();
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
