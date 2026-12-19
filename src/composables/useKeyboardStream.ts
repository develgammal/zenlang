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

const IGNORED_REVEAL_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'Tab',
  'Escape',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'ContextMenu',
  'OS',
  'Dead',
  'Process',
  'Unidentified',
]);

function isIgnoredRevealKey(key: string): boolean {
  return IGNORED_REVEAL_KEYS.has(key) || /^F\d{1,2}$/.test(key);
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

    if (event.key === 'Escape' && settingsStore.drawerOpen) {
      event.preventDefault();
      settingsStore.closeDrawer();
      return;
    }

    if (settingsStore.drawerOpen || isEditableElement(event.target)) {
      return;
    }

    const state = zenStore.streamState;
    const isSpace = event.code === 'Space' || event.key === ' ';
    const isEnter = event.key === 'Enter';
    const isArrowRight = event.key === 'ArrowRight';
    const isArrowLeft = event.key === 'ArrowLeft';
    const isArrowUp = event.key === 'ArrowUp';
    const isArrowDown = event.key === 'ArrowDown';

    // Avoid firing duplicate Space/Enter action when a specific utility or active speaker button is focused
    if ((isSpace || isEnter) && event.target instanceof HTMLButtonElement) {
      const roleAttr = event.target.dataset.zenControl;
      if (roleAttr === 'utility' || (roleAttr === 'speaker' && state !== 'MASKED')) {
        return;
      }
    }

    if (state === 'MASKED') {
      if (!isIgnoredRevealKey(event.key)) {
        event.preventDefault();
        zenStore.enterReveal();
      }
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

    if (state === 'ENCODE' && (isSpace || isArrowRight)) {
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
