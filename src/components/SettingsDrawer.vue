<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useStorageStore } from '@/stores/useStorageStore';
import { useZenStore } from '@/stores/useZenStore';
import type { EncodeDurationSeconds, SpeechRateOption, ThemeMode } from '@/types';
import { SYNC_FILENAME } from '@/utils/storage';

const { t } = useI18n();
const settingsStore = useSettingsStore();
const storageStore = useStorageStore();
const zenStore = useZenStore();

const DURATION_OPTIONS: readonly EncodeDurationSeconds[] = [10, 15, 30, 45, 60];
const SPEECH_RATE_OPTIONS: readonly SpeechRateOption[] = [0.5, 0.7, 1.0];

const customEsInput = ref<string>('');
const customEnInput = ref<string>('');
const customEsInputRef = ref<HTMLInputElement | null>(null);
const backupFeedback = ref<string>('');
const fileInputRef = ref<HTMLInputElement | null>(null);

const canAddCustomWord = computed<boolean>(
  () => customEsInput.value.trim().length > 0 && customEnInput.value.trim().length > 0,
);

const folderStatusText = computed<string>(() => {
  switch (storageStore.status) {
    case 'connected':
      return t('settings.folderSync.connectedTo', {
        folder: storageStore.folderName ?? SYNC_FILENAME,
      });
    case 'needs-permission':
      return t('settings.folderSync.needsPermission', {
        folder: storageStore.folderName ?? SYNC_FILENAME,
      });
    case 'unsupported':
      return t('settings.folderSync.unsupported');
    case 'error':
      return t('settings.folderSync.error');
    default:
      return t('settings.folderSync.disconnected');
  }
});

function handleVoiceChange(event: Event): void {
  const target = event.target as HTMLSelectElement;
  const nextURI = target.value ? target.value : null;
  zenStore.updateVoiceURI(nextURI);

  const selectedVoice = nextURI
    ? settingsStore.availableVoices.find((voice) => voice.voiceURI === nextURI)
    : null;
  const spokenName = selectedVoice ? selectedVoice.name : t('settings.speech.defaultVoiceSpoken');
  zenStore.speakPreviewPhrase(t('settings.speech.voicePreview', { name: spokenName }));
}

function handleThemeSelect(theme: ThemeMode): void {
  zenStore.updateTheme(theme);
}

function handleAddCustomWord(): void {
  if (!canAddCustomWord.value) {
    return;
  }
  const added = zenStore.addCustomWord(customEsInput.value, customEnInput.value);
  if (added) {
    customEsInput.value = '';
    customEnInput.value = '';
    customEsInputRef.value?.focus();
  }
}

function handleCustomWordCellCommit(
  wordId: string,
  field: 'es' | 'en',
  fallbackValue: string,
  event: Event,
): void {
  const input = event.target as HTMLInputElement;
  const trimmed = input.value.trim();
  if (!trimmed) {
    input.value = fallbackValue;
    return;
  }
  const updated = zenStore.updateCustomWord(wordId, { [field]: trimmed });
  if (!updated) {
    input.value = fallbackValue;
  } else {
    input.value = trimmed;
  }
}

function handleCellKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    (event.target as HTMLInputElement).blur();
  }
}

function handleExportJson(): void {
  const json = zenStore.exportBackupJson();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = SYNC_FILENAME;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function triggerImportPicker(): void {
  fileInputRef.value?.click();
}

async function handleImportFile(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  if (!file) {
    return;
  }

  try {
    const content = await file.text();
    const ok = zenStore.importBackupJson(content);
    backupFeedback.value = ok
      ? t('settings.backup.importSuccess')
      : t('settings.backup.importError');
  } catch {
    backupFeedback.value = t('settings.backup.importError');
  } finally {
    target.value = '';
  }
}
</script>

<template>
  <Transition name="zen-fade">
    <div v-if="settingsStore.drawerOpen" class="drawer-layer" data-testid="settings-drawer-layer">
      <div
        class="drawer-backdrop"
        aria-hidden="true"
        data-testid="settings-backdrop"
        @click="settingsStore.closeDrawer()"
      ></div>

      <aside
        id="settings-drawer"
        class="drawer-panel"
        role="dialog"
        aria-modal="true"
        :aria-label="t('settings.title')"
        data-testid="settings-drawer"
      >
        <div class="drawer-header">
          <h2 class="drawer-title">{{ t('settings.title') }}</h2>
          <button
            id="close-settings-button"
            type="button"
            class="close-button"
            :aria-label="t('settings.close')"
            data-testid="close-settings-button"
            @click="settingsStore.closeDrawer()"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div class="drawer-body">
          <!-- 1. Encode duration selector -->
          <section class="setting-group">
            <span class="setting-label">{{ t('settings.encodeDuration.label') }}</span>
            <div
              class="segment-row"
              role="radiogroup"
              :aria-label="t('settings.encodeDuration.label')"
            >
              <button
                v-for="seconds in DURATION_OPTIONS"
                :key="seconds"
                type="button"
                role="radio"
                class="segment-button"
                :class="{
                  'segment-button--active':
                    settingsStore.settings.encodeDurationSeconds === seconds,
                }"
                :aria-checked="settingsStore.settings.encodeDurationSeconds === seconds"
                :data-testid="`duration-${seconds}`"
                @click="zenStore.updateEncodeDuration(seconds)"
              >
                {{ t('settings.encodeDuration.seconds', { count: seconds }) }}
              </button>
            </div>
          </section>

          <!-- 2. Theme toggle -->
          <section class="setting-group">
            <span class="setting-label">{{ t('settings.theme.label') }}</span>
            <div class="segment-row" role="radiogroup" :aria-label="t('settings.theme.label')">
              <button
                id="theme-light-button"
                type="button"
                role="radio"
                class="segment-button"
                :class="{ 'segment-button--active': settingsStore.settings.theme === 'light' }"
                :aria-checked="settingsStore.settings.theme === 'light'"
                data-testid="theme-light"
                @click="handleThemeSelect('light')"
              >
                {{ t('settings.theme.light') }}
              </button>
              <button
                id="theme-dark-button"
                type="button"
                role="radio"
                class="segment-button"
                :class="{ 'segment-button--active': settingsStore.settings.theme === 'dark' }"
                :aria-checked="settingsStore.settings.theme === 'dark'"
                data-testid="theme-dark"
                @click="handleThemeSelect('dark')"
              >
                {{ t('settings.theme.dark') }}
              </button>
            </div>
          </section>

          <!-- 3. Spanish voice selector + speech speed -->
          <section class="setting-group">
            <label class="setting-label" for="spanish-voice-select">
              {{ t('settings.speech.voiceLabel') }}
            </label>
            <select
              id="spanish-voice-select"
              class="zen-select"
              :value="settingsStore.settings.voiceURI ?? ''"
              data-testid="spanish-voice-select"
              @change="handleVoiceChange"
            >
              <option value="">
                {{
                  settingsStore.availableVoices.length > 0
                    ? t('settings.speech.defaultVoice')
                    : t('settings.speech.noVoices')
                }}
              </option>
              <option
                v-for="voice in settingsStore.availableVoices"
                :key="voice.voiceURI"
                :value="voice.voiceURI"
              >
                {{ voice.name }} ({{ voice.lang }})
              </option>
            </select>

            <span class="setting-sublabel">{{ t('settings.speech.rateLabel') }}</span>
            <div class="segment-row" role="radiogroup" :aria-label="t('settings.speech.rateLabel')">
              <button
                v-for="rate in SPEECH_RATE_OPTIONS"
                :key="rate"
                type="button"
                role="radio"
                class="segment-button"
                :class="{ 'segment-button--active': settingsStore.settings.speechRate === rate }"
                :aria-checked="settingsStore.settings.speechRate === rate"
                :data-testid="`speech-rate-${rate}`"
                @click="zenStore.updateSpeechRate(rate)"
              >
                {{ t('settings.speech.rateOption', { rate: rate.toFixed(1) }) }}
              </button>
            </div>
          </section>

          <!-- 4. Local Folder Sync -->
          <section class="setting-group">
            <span class="setting-label">{{ t('settings.folderSync.label') }}</span>
            <p class="setting-note" data-testid="folder-sync-status">{{ folderStatusText }}</p>

            <div v-if="storageStore.isSupported" class="action-row">
              <button
                v-if="storageStore.status === 'needs-permission'"
                id="drawer-reconnect-folder"
                type="button"
                class="zen-button zen-button--accent"
                data-testid="drawer-reconnect-folder"
                @click="zenStore.reconnectLocalFolder()"
              >
                {{ t('settings.folderSync.reconnect') }}
              </button>

              <button
                id="choose-folder-button"
                type="button"
                class="zen-button"
                data-testid="choose-folder-button"
                @click="zenStore.chooseLocalFolder()"
              >
                {{
                  storageStore.status === 'connected'
                    ? t('settings.folderSync.change')
                    : t('settings.folderSync.choose')
                }}
              </button>

              <button
                v-if="
                  storageStore.status === 'connected' || storageStore.status === 'needs-permission'
                "
                id="disconnect-folder-button"
                type="button"
                class="zen-button zen-button--subtle"
                data-testid="disconnect-folder-button"
                @click="zenStore.disconnectLocalFolder()"
              >
                {{ t('settings.folderSync.disconnect') }}
              </button>
            </div>
          </section>

          <!-- 5. Custom Words (Español + English inputs + live-editable scrollable table) -->
          <section class="setting-group">
            <span class="setting-label">{{ t('settings.customWords.label') }}</span>

            <form class="custom-word-form" @submit.prevent="handleAddCustomWord">
              <div class="custom-field">
                <label class="custom-field-label" for="custom-word-es">
                  {{ t('settings.customWords.spanishLabel') }}
                </label>
                <input
                  id="custom-word-es"
                  ref="customEsInputRef"
                  v-model="customEsInput"
                  type="text"
                  lang="es"
                  class="zen-input"
                  :placeholder="t('settings.customWords.spanishPlaceholder')"
                  data-testid="custom-word-es"
                />
              </div>

              <div class="custom-field">
                <label class="custom-field-label" for="custom-word-en">
                  {{ t('settings.customWords.englishLabel') }}
                </label>
                <input
                  id="custom-word-en"
                  v-model="customEnInput"
                  type="text"
                  lang="en"
                  class="zen-input"
                  :placeholder="t('settings.customWords.englishPlaceholder')"
                  data-testid="custom-word-en"
                />
              </div>

              <button
                id="add-custom-word-button"
                type="submit"
                class="zen-button zen-button--accent custom-add-button"
                :disabled="!canAddCustomWord"
                data-testid="add-custom-word-button"
              >
                {{ t('settings.customWords.addButton') }}
              </button>
            </form>

            <div class="custom-table-shell" data-testid="custom-words-table-shell">
              <table
                v-if="zenStore.customWords.length > 0"
                class="custom-table"
                data-testid="custom-words-table"
              >
                <thead>
                  <tr>
                    <th scope="col">{{ t('settings.customWords.spanishLabel') }}</th>
                    <th scope="col">{{ t('settings.customWords.englishLabel') }}</th>
                    <th scope="col" class="custom-table-action-col">
                      <span class="sr-only">{{ t('settings.customWords.actionsColumn') }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="word in zenStore.customWords"
                    :key="word.id"
                    :data-testid="`custom-word-row-${word.id}`"
                  >
                    <td>
                      <input
                        type="text"
                        lang="es"
                        class="table-cell-input"
                        :value="word.es"
                        :aria-label="t('settings.customWords.editSpanishAria', { word: word.es })"
                        data-testid="custom-table-es-input"
                        @blur="handleCustomWordCellCommit(word.id, 'es', word.es, $event)"
                        @keydown="handleCellKeydown"
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        lang="en"
                        class="table-cell-input"
                        :value="word.en"
                        :aria-label="t('settings.customWords.editEnglishAria', { word: word.es })"
                        data-testid="custom-table-en-input"
                        @blur="handleCustomWordCellCommit(word.id, 'en', word.en, $event)"
                        @keydown="handleCellKeydown"
                      />
                    </td>
                    <td class="custom-table-action-col">
                      <button
                        type="button"
                        class="row-delete-button"
                        :aria-label="t('settings.customWords.removeWordAria', { word: word.es })"
                        data-testid="remove-custom-word-button"
                        @click="zenStore.removeCustomWord(word.id)"
                      >
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p v-else class="custom-table-empty" data-testid="custom-words-empty">
                {{ t('settings.customWords.emptyList') }}
              </p>
            </div>
          </section>

          <section class="setting-group">
            <span class="setting-label">{{ t('settings.backup.label') }}</span>
            <div class="action-row">
              <button
                id="export-json-button"
                type="button"
                class="zen-button"
                data-testid="export-json-button"
                @click="handleExportJson"
              >
                {{ t('settings.backup.export') }}
              </button>
              <button
                id="import-json-button"
                type="button"
                class="zen-button"
                data-testid="import-json-button"
                @click="triggerImportPicker"
              >
                {{ t('settings.backup.import') }}
              </button>
              <input
                ref="fileInputRef"
                type="file"
                accept="application/json,.json"
                class="sr-only"
                data-testid="import-json-input"
                @change="handleImportFile"
              />
            </div>
            <p
              v-if="backupFeedback"
              class="inline-feedback"
              role="status"
              data-testid="backup-feedback"
            >
              {{ backupFeedback }}
            </p>
          </section>
        </div>
      </aside>
    </div>
  </Transition>
</template>

<style scoped>
.drawer-layer {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  display: flex;
  justify-content: flex-end;
}

.drawer-backdrop {
  position: fixed;
  inset: 0;
  background-color: var(--color-backdrop);
}

.drawer-panel {
  position: relative;
  z-index: 1;
  width: var(--drawer-width);
  height: 100%;
  background-color: var(--color-bg);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: var(--space-5);
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: var(--space-4);
  border-bottom: 1px solid var(--color-hairline);
}

.drawer-title {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.25rem;
  font-weight: 400;
  color: var(--color-text-primary);
}

.close-button {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
}

.close-button:hover {
  color: var(--color-text-primary);
  background-color: var(--color-surface);
}

.drawer-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding-top: var(--space-5);
}

.setting-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.setting-label {
  font-size: var(--text-xs);
  font-weight: 500;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  color: var(--color-text-secondary);
}

.setting-sublabel {
  margin-top: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.setting-note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  line-height: var(--leading-snug);
}

.segment-row {
  display: flex;
  gap: var(--space-1);
  padding: var(--space-1);
  border-radius: var(--radius-md);
  background-color: var(--color-surface);
}

.segment-button {
  flex: 1;
  min-height: 2.25rem;
  padding: 0.35rem 0.5rem;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  transition: opacity var(--transition-fade);
}

.segment-button:hover {
  color: var(--color-text-primary);
}

.segment-button--active {
  background-color: var(--color-bg);
  color: var(--color-text-primary);
  font-weight: 500;
}

.zen-select,
.zen-input {
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md);
  background-color: var(--color-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.zen-input {
  min-height: 2.25rem;
  padding: 0.35rem 0.6rem;
}

.zen-input::placeholder {
  color: var(--color-text-secondary);
  opacity: 0.65;
}

.custom-word-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  align-items: end;
  gap: var(--space-2);
}

.custom-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
}

.custom-field-label {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.custom-add-button {
  white-space: nowrap;
}

.custom-table-shell {
  max-height: 12rem;
  overflow-y: auto;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md);
  background-color: var(--color-surface);
}

.custom-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: var(--text-sm);
}

.custom-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background-color: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 500;
  text-align: left;
  padding: 0.45rem 0.55rem;
  border-bottom: 1px solid var(--color-hairline);
}

.custom-table tbody tr {
  border-bottom: 1px solid var(--color-hairline);
}

.custom-table tbody tr:last-child {
  border-bottom: none;
}

.custom-table tbody td {
  padding: 0.15rem 0.2rem;
  vertical-align: middle;
}

.custom-table-action-col {
  width: 2rem;
  text-align: center;
}

.table-cell-input {
  width: 100%;
  padding: 0.32rem 0.38rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  min-width: 0;
}

.table-cell-input:hover {
  background-color: var(--color-surface-hover);
}

.table-cell-input:focus {
  outline: none;
  border-color: var(--color-focus-ring);
  background-color: var(--color-bg);
}

.row-delete-button {
  width: 1.65rem;
  height: 1.65rem;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
}

.row-delete-button:hover {
  color: var(--color-cue);
  background-color: var(--color-cue-subtle);
}

.custom-table-empty {
  margin: 0;
  padding: var(--space-3);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  text-align: center;
}

.action-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.zen-button {
  min-height: 2.25rem;
  padding: 0.4rem 0.85rem;
  border-radius: var(--radius-md);
  background-color: var(--color-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 500;
  transition: opacity var(--transition-fade);
}

.zen-button:hover {
  background-color: var(--color-surface-hover);
}

.zen-button--accent {
  background-color: var(--color-accent);
  color: var(--color-on-accent);
}

.zen-button--accent:hover {
  opacity: 0.9;
}

.zen-button--subtle {
  background-color: transparent;
  color: var(--color-text-secondary);
}

.zen-button--subtle:hover {
  color: var(--color-cue);
  background-color: var(--color-cue-subtle);
}

.inline-feedback {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-accent);
}
</style>
