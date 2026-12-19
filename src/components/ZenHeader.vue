<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useStorageStore } from '@/stores/useStorageStore';
import { useZenStore } from '@/stores/useZenStore';

const { t } = useI18n();
const settingsStore = useSettingsStore();
const storageStore = useStorageStore();
const zenStore = useZenStore();

const vocalAriaLabel = computed<string>(() =>
  settingsStore.settings.vocalMode ? t('header.vocalModeOn') : t('header.vocalModeOff'),
);

const showReconnectPill = computed<boolean>(() => storageStore.status === 'needs-permission');
</script>

<template>
  <header class="zen-header">
    <h1 class="wordmark">
      <button
        id="home-button"
        type="button"
        class="wordmark-button"
        data-zen-control="utility"
        data-testid="home-button"
        :title="t('header.goHome')"
        @mousedown.prevent
        @click="zenStore.returnHome()"
      >
        {{ t('app.name') }}
      </button>
    </h1>

    <div class="controls">
      <Transition name="zen-fade">
        <button
          v-if="showReconnectPill"
          id="reconnect-folder-pill"
          type="button"
          class="reconnect-pill"
          data-zen-control="utility"
          data-testid="reconnect-folder-pill"
          @click="zenStore.reconnectLocalFolder()"
        >
          <span class="reconnect-dot" aria-hidden="true"></span>
          <span>{{ t('header.reconnectFolder') }}</span>
        </button>
      </Transition>

      <button
        id="vocal-mode-toggle"
        type="button"
        class="icon-button"
        data-zen-control="utility"
        data-testid="vocal-mode-toggle"
        :aria-label="vocalAriaLabel"
        :aria-pressed="settingsStore.settings.vocalMode"
        :title="vocalAriaLabel"
        @mousedown.prevent
        @click="zenStore.toggleVocalMode()"
      >
        <svg
          v-if="settingsStore.settings.vocalMode"
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
        <svg
          v-else
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </svg>
      </button>

      <button
        id="settings-toggle"
        type="button"
        class="icon-button"
        data-zen-control="utility"
        data-testid="settings-toggle"
        :aria-label="t('header.openSettings')"
        :aria-expanded="settingsStore.drawerOpen"
        aria-controls="settings-drawer"
        :title="t('header.openSettings')"
        @click="settingsStore.toggleDrawer()"
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path
            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
          />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.zen-header {
  position: relative;
  z-index: var(--z-header);
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-4) var(--space-4);
}

.wordmark {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.05rem;
  font-weight: 400;
  letter-spacing: var(--tracking-brand);
  color: var(--color-text-secondary);
  user-select: none;
}

.wordmark-button {
  display: inline-flex;
  align-items: center;
  padding: 0.25rem 0.4rem;
  margin-left: -0.4rem;
  border-radius: var(--radius-sm);
  letter-spacing: inherit;
  transition: color var(--transition-fade);
}

.wordmark-button:hover {
  color: var(--color-text-primary);
}

.controls {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.reconnect-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0.375rem 0.75rem;
  border-radius: var(--radius-pill);
  background-color: var(--color-surface);
  color: var(--color-text-primary);
  font-size: var(--text-xs);
  letter-spacing: 0.01em;
  transition: opacity var(--transition-fade);
}

.reconnect-pill:hover {
  background-color: var(--color-surface-hover);
}

.reconnect-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: var(--color-cue);
}

.icon-button {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
  transition: opacity var(--transition-fade);
}

.icon-button:hover {
  color: var(--color-text-primary);
  background-color: var(--color-surface);
}

@media (min-width: 640px) {
  .zen-header {
    padding: var(--space-5) var(--space-6);
  }
}
</style>
