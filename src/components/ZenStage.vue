<script setup lang="ts">
import { computed, toRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useEncodeTimer } from '@/composables/useEncodeTimer';
import { useMaskedTimer } from '@/composables/useMaskedTimer';
import { useSwipeStream } from '@/composables/useSwipeStream';
import { useTouchDevice } from '@/composables/useTouchDevice';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useZenStore } from '@/stores/useZenStore';
import TimerLine from './TimerLine.vue';

const { t } = useI18n();
const zenStore = useZenStore();
const settingsStore = useSettingsStore();
const { isTouchDevice } = useTouchDevice();

const durationSeconds = computed<number>(() => settingsStore.settings.encodeDurationSeconds);

const { remainingRatio } = useEncodeTimer({
  streamState: toRef(zenStore, 'streamState'),
  encodeCycleId: toRef(zenStore, 'encodeCycleId'),
  durationSeconds,
  onComplete: () => zenStore.enterMasked(),
});

const { formattedElapsed: maskedElapsedText } = useMaskedTimer({
  streamState: toRef(zenStore, 'streamState'),
  encodeCycleId: toRef(zenStore, 'encodeCycleId'),
});

const isIdle = computed<boolean>(() => zenStore.streamState === 'IDLE');
const isEncode = computed<boolean>(() => zenStore.streamState === 'ENCODE');
const isMasked = computed<boolean>(() => zenStore.streamState === 'MASKED');
const isReveal = computed<boolean>(() => zenStore.streamState === 'REVEAL');
const showSpanishContent = computed<boolean>(() => isEncode.value || isReveal.value);

const dailyPiePath = computed<string>(() => {
  const percent = zenStore.dailyProgress.newPercent;
  if (percent <= 0 || percent >= 100) {
    return '';
  }
  const cx = 12;
  const cy = 12;
  const r = 10;
  const angle = (percent / 100) * Math.PI * 2;
  const endX = cx + r * Math.sin(angle);
  const endY = cy - r * Math.cos(angle);
  const largeArc = percent > 50 ? 1 : 0;
  return `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${endX.toFixed(3)} ${endY.toFixed(3)} Z`;
});

const { onTouchStart, onTouchEnd, onTouchCancel, wasRecentSwipe } = useSwipeStream({
  onSwipeRight: () => {
    if (settingsStore.drawerOpen || zenStore.todayModalOpen) {
      return;
    }
    if (isEncode.value) {
      zenStore.markKnownDuringEncode();
    } else if (isMasked.value) {
      zenStore.enterReveal();
    } else if (isReveal.value) {
      zenStore.gradeCurrentCard('remembered');
    }
  },
  onSwipeLeft: () => {
    if (settingsStore.drawerOpen || zenStore.todayModalOpen) {
      return;
    }
    if (isMasked.value) {
      zenStore.enterReveal();
    } else if (isReveal.value) {
      zenStore.gradeCurrentCard('forgot');
    }
  },
  onSwipeUp: () => {
    if (!settingsStore.drawerOpen && !zenStore.todayModalOpen && showSpanishContent.value) {
      zenStore.speakCurrentWord();
    }
  },
  onSwipeDown: () => {
    if (!settingsStore.drawerOpen && !zenStore.todayModalOpen && showSpanishContent.value) {
      zenStore.speakCurrentSentence();
    }
  },
});

function handleCardClick(): void {
  if (wasRecentSwipe()) {
    return;
  }
  if (isMasked.value) {
    zenStore.enterReveal();
    return;
  }
  if (isTouchDevice.value && isReveal.value) {
    zenStore.gradeCurrentCard('remembered');
  }
}

function handleSpeakClick(event: MouseEvent): void {
  event.stopPropagation();
  zenStore.speakCurrentWord();
}

function handleTranslateClick(event: MouseEvent): void {
  event.stopPropagation();
  zenStore.openGoogleTranslate();
}

function handleDailyProgressClick(event: MouseEvent): void {
  event.stopPropagation();
  zenStore.openTodayModal();
}

function handleSpeakSentenceClick(event: MouseEvent): void {
  event.stopPropagation();
  zenStore.speakCurrentSentence();
}
</script>

<template>
  <main id="main-content" class="zen-stage">
    <Transition name="zen-fade" mode="out-in">
      <!-- IDLE / WELCOME STATE -->
      <div v-if="isIdle" key="idle" class="idle-container">
        <button
          id="start-stream-button"
          type="button"
          class="play-button"
          data-testid="start-stream-button"
          :aria-label="t('stage.startStream')"
          @mousedown.prevent
          @click="zenStore.startStream()"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            class="play-icon"
          >
            <polygon points="7 4 20 12 7 20 7 4" />
          </svg>
        </button>
      </div>

      <!-- ACTIVE CARD STREAM (ENCODE / MASKED / REVEAL) -->
      <section
        v-else-if="zenStore.currentCard"
        key="active"
        class="card-shell"
        :data-stream-state="zenStore.streamState"
        data-testid="zen-card-shell"
        aria-live="polite"
      >
        <div
          class="zen-card"
          :class="{
            'zen-card--interactive': isMasked || (isTouchDevice && isReveal),
            'zen-card--touch': isTouchDevice,
          }"
          :role="isMasked ? 'button' : undefined"
          :tabindex="isMasked ? 0 : undefined"
          :aria-label="isMasked ? t('stage.revealCard') : undefined"
          data-testid="zen-card"
          @click="handleCardClick"
          @keydown.enter.prevent="handleCardClick"
          @touchstart.passive="onTouchStart"
          @touchend="onTouchEnd"
          @touchcancel="onTouchCancel"
        >
          <TimerLine :remaining-ratio="remainingRatio" :visible="isEncode" />

          <span
            class="masked-timer"
            :class="{ 'is-faded-out': !isMasked }"
            :aria-hidden="!isMasked"
            :aria-label="t('stage.maskedTimerAria')"
            data-testid="masked-elapsed-timer"
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9.5" />
              <polyline points="12 7 12 12 15.5 14" />
            </svg>
            <span>{{ maskedElapsedText }}</span>
          </span>

          <div class="card-inner" :class="{ 'card-inner--masked': isMasked }">
            <!-- Spanish Word + Discrete Lookup & Speaker Controls -->
            <div
              class="spanish-block"
              :class="{ 'is-faded-out': !showSpanishContent }"
              :aria-hidden="!showSpanishContent"
            >
              <button
                id="translate-word-button"
                type="button"
                class="lookup-button"
                data-zen-control="lookup"
                data-testid="translate-word-button"
                :tabindex="showSpanishContent ? 0 : -1"
                :aria-label="
                  isTouchDevice
                    ? t('stage.translateWordTouch', { word: zenStore.currentCard.es })
                    : t('stage.translateWord', { word: zenStore.currentCard.es })
                "
                :title="
                  isTouchDevice
                    ? t('stage.translateWordTouch', { word: zenStore.currentCard.es })
                    : t('stage.translateWord', { word: zenStore.currentCard.es })
                "
                @mousedown.prevent
                @click="handleTranslateClick"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 5h5v5" />
                  <line x1="10" y1="14" x2="19" y2="5" />
                  <path d="M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
                </svg>
              </button>

              <p class="spanish-word" lang="es" data-testid="spanish-word">
                {{ zenStore.currentCard.es }}
              </p>

              <button
                id="speak-word-button"
                type="button"
                class="speaker-button"
                data-zen-control="speaker"
                data-testid="speak-word-button"
                :tabindex="showSpanishContent ? 0 : -1"
                :aria-label="
                  isTouchDevice
                    ? t('stage.speakWordTouch', { word: zenStore.currentCard.es })
                    : t('stage.speakWord', { word: zenStore.currentCard.es })
                "
                :title="
                  isTouchDevice
                    ? t('stage.speakWordTouch', { word: zenStore.currentCard.es })
                    : t('stage.speakWord', { word: zenStore.currentCard.es })
                "
                @mousedown.prevent
                @click="handleSpeakClick"
              >
                <svg
                  width="17"
                  height="17"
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
                </svg>
                <span
                  v-if="isTouchDevice"
                  class="gesture-badge gesture-badge--micro"
                  aria-hidden="true"
                >
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none" />
                    <line x1="12" y1="15" x2="12" y2="5" />
                    <polyline points="7 10 12 5 17 10" />
                  </svg>
                </span>
                <kbd v-else class="keycap keycap--micro" aria-hidden="true">
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <line x1="12" y1="19" x2="12" y2="5" />
                    <polyline points="5 12 12 5 19 12" />
                  </svg>
                </kbd>
              </button>
            </div>

            <!-- English Cue (Always visible across ENCODE, MASKED, REVEAL) -->
            <p
              class="english-translation"
              :class="{ 'english-translation--masked': isMasked }"
              data-testid="english-cue"
            >
              {{ zenStore.currentCard.en }}
            </p>

            <!-- Example Sentence Block -->
            <div
              v-if="zenStore.currentCard.exampleEs || zenStore.currentCard.exampleEn"
              class="example-block"
              :class="{ 'is-faded-out': !showSpanishContent }"
              :aria-hidden="!showSpanishContent"
            >
              <span class="joinery-rule" aria-hidden="true"></span>
              <div v-if="zenStore.currentCard.exampleEs" class="example-es-row">
                <p class="example-es" lang="es" data-testid="example-es">
                  {{ zenStore.currentCard.exampleEs }}
                </p>
                <button
                  id="speak-sentence-button"
                  type="button"
                  class="speaker-button speaker-button--sm"
                  data-zen-control="speaker"
                  data-testid="speak-sentence-button"
                  :tabindex="showSpanishContent ? 0 : -1"
                  :aria-label="
                    isTouchDevice ? t('stage.speakSentenceTouch') : t('stage.speakSentence')
                  "
                  :title="isTouchDevice ? t('stage.speakSentenceTouch') : t('stage.speakSentence')"
                  @mousedown.prevent
                  @click="handleSpeakSentenceClick"
                >
                  <svg
                    width="14"
                    height="14"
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
                  </svg>
                  <span
                    v-if="isTouchDevice"
                    class="gesture-badge gesture-badge--micro"
                    aria-hidden="true"
                  >
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none" />
                      <line x1="12" y1="9" x2="12" y2="19" />
                      <polyline points="17 14 12 19 7 14" />
                    </svg>
                  </span>
                  <kbd v-else class="keycap keycap--micro" aria-hidden="true">
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <polyline points="19 12 12 19 5 12" />
                    </svg>
                  </kbd>
                </button>
              </div>
              <p v-if="zenStore.currentCard.exampleEn" class="example-en" data-testid="example-en">
                {{ zenStore.currentCard.exampleEn }}
              </p>
            </div>
          </div>

          <p
            class="stage-hint"
            :class="{ 'is-faded-out': !isEncode }"
            :aria-hidden="!isEncode"
            :aria-label="isTouchDevice ? t('stage.encodeHintAriaTouch') : t('stage.encodeHintAria')"
            data-testid="encode-hint"
          >
            <span v-if="isTouchDevice" class="gesture-badge" aria-hidden="true">
              <svg
                width="13"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="4" cy="12" r="1.5" fill="currentColor" stroke="none" />
                <line x1="8" y1="12" x2="20" y2="12" />
                <polyline points="14 6 20 12 14 18" />
              </svg>
            </span>
            <kbd v-else class="keycap" aria-hidden="true">
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </kbd>
            <span>{{ t('stage.encodeHintSuffix') }}</span>
          </p>

          <p
            class="stage-hint"
            :class="{ 'is-faded-out': !isMasked }"
            :aria-hidden="!isMasked"
            :aria-label="isTouchDevice ? t('stage.maskedHintAriaTouch') : t('stage.maskedHintAria')"
            data-testid="masked-hint"
          >
            <template v-if="isTouchDevice">
              <span class="gesture-badge gesture-badge--tap" aria-hidden="true">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                  <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
                  <circle cx="12" cy="12" r="9" stroke-width="1.8" opacity="0.55" />
                </svg>
                <span>{{ t('stage.tapLabel') }}</span>
              </span>
              <span class="gesture-badge" aria-hidden="true">
                <svg
                  width="14"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="8 7 3 12 8 17" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <polyline points="16 7 21 12 16 17" />
                </svg>
              </span>
            </template>
            <template v-else>
              <kbd class="keycap" aria-hidden="true">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
              </kbd>
              <kbd class="keycap keycap--space" aria-hidden="true">
                <svg
                  width="18"
                  height="12"
                  viewBox="0 0 24 14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M3 6v3.5A1.5 1.5 0 0 0 4.5 11h15a1.5 1.5 0 0 0 1.5-1.5V6" />
                </svg>
              </kbd>
              <kbd class="keycap" aria-hidden="true">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </kbd>
            </template>
            <span>{{ t('stage.maskedHintSuffix') }}</span>
          </p>

          <div class="daily-progress" data-testid="daily-progress-widget">
            <div
              v-if="zenStore.todayNewWords.length > 0 && !zenStore.todayModalOpen"
              class="daily-hover-popover"
              role="tooltip"
              data-testid="daily-hover-popover"
            >
              <span class="daily-hover-title">{{ t('stage.dailyProgress.hoverTitle') }}</span>
              <ul class="daily-hover-list">
                <li
                  v-for="word in zenStore.todayNewWords"
                  :key="word.id"
                  class="daily-hover-item"
                  lang="es"
                >
                  {{ word.es }}
                </li>
              </ul>
              <span class="daily-hover-hint">{{ t('stage.dailyProgress.hoverHint') }}</span>
            </div>

            <button
              type="button"
              class="daily-progress-trigger"
              data-zen-control="utility"
              :aria-label="
                t('stage.dailyProgress.aria', {
                  total: zenStore.dailyProgress.total,
                  percent: zenStore.dailyProgress.newPercent,
                  newCount: zenStore.dailyProgress.newCount,
                  reviewedCount: zenStore.dailyProgress.reviewedCount,
                })
              "
              data-testid="daily-progress-trigger"
              @mousedown.prevent
              @click="handleDailyProgressClick"
            >
              <span class="daily-progress-total" data-testid="daily-total-count">
                {{ zenStore.dailyProgress.total }}
              </span>

              <svg
                class="daily-progress-pie"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                aria-hidden="true"
                data-testid="daily-progress-pie"
              >
                <circle class="daily-progress-pie-track" cx="12" cy="12" r="10" />
                <circle
                  v-if="zenStore.dailyProgress.newPercent >= 100"
                  class="daily-progress-pie-fill"
                  cx="12"
                  cy="12"
                  r="10"
                />
                <path v-else-if="dailyPiePath" class="daily-progress-pie-fill" :d="dailyPiePath" />
                <circle class="daily-progress-pie-ring" cx="12" cy="12" r="10" />
              </svg>

              <span class="daily-progress-percent" data-testid="daily-new-percent">
                {{ zenStore.dailyProgress.newPercent }}%
                <span class="daily-progress-new-label">
                  {{ t('stage.dailyProgress.newLabel') }}
                </span>
              </span>
            </button>
          </div>
        </div>

        <!-- REVEAL Grading Controls (Strictly hidden outside REVEAL via opacity fade) -->
        <div
          class="grade-bar"
          :class="{ 'grade-bar--visible': isReveal }"
          :aria-hidden="!isReveal"
          data-testid="grade-bar"
        >
          <button
            id="grade-forgot-button"
            type="button"
            class="grade-button grade-button--forgot"
            :tabindex="isReveal ? 0 : -1"
            :aria-label="isTouchDevice ? t('stage.forgotAriaTouch') : t('stage.forgotAria')"
            data-testid="grade-forgot-button"
            @mousedown.prevent
            @click="zenStore.gradeCurrentCard('forgot')"
          >
            <span
              v-if="isTouchDevice"
              class="gesture-badge gesture-badge--grade"
              aria-hidden="true"
            >
              <svg
                width="13"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <circle cx="20" cy="12" r="1.5" fill="currentColor" stroke="none" />
                <line x1="16" y1="12" x2="4" y2="12" />
                <polyline points="10 18 4 12 10 6" />
              </svg>
            </span>
            <kbd v-else class="keycap keycap--grade" aria-hidden="true">
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </kbd>
            <span>{{ t('stage.forgot') }}</span>
          </button>

          <button
            id="grade-remembered-button"
            type="button"
            class="grade-button grade-button--remembered"
            :tabindex="isReveal ? 0 : -1"
            :aria-label="isTouchDevice ? t('stage.rememberedAriaTouch') : t('stage.rememberedAria')"
            data-testid="grade-remembered-button"
            @mousedown.prevent
            @click="zenStore.gradeCurrentCard('remembered')"
          >
            <span>{{ t('stage.remembered') }}</span>
            <span v-if="isTouchDevice" class="keycap-group" aria-hidden="true">
              <span class="gesture-badge gesture-badge--grade">
                <svg
                  width="13"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <circle cx="4" cy="12" r="1.5" fill="currentColor" stroke="none" />
                  <line x1="8" y1="12" x2="20" y2="12" />
                  <polyline points="14 6 20 12 14 18" />
                </svg>
              </span>
            </span>
            <span v-else class="keycap-group" aria-hidden="true">
              <kbd class="keycap keycap--grade">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </kbd>
              <kbd class="keycap keycap--grade keycap--space">
                <svg
                  width="16"
                  height="11"
                  viewBox="0 0 24 14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M3 6v3.5A1.5 1.5 0 0 0 4.5 11h15a1.5 1.5 0 0 0 1.5-1.5V6" />
                </svg>
              </kbd>
            </span>
          </button>
        </div>
      </section>

      <p v-else key="empty" class="empty-message">{{ t('stage.emptyCatalog') }}</p>
    </Transition>

    <!-- Today's New Words Scrollable Modal -->
    <Transition name="zen-fade">
      <div
        v-if="zenStore.todayModalOpen"
        class="today-modal-layer"
        data-testid="today-words-modal-layer"
        @click.self="zenStore.closeTodayModal()"
      >
        <div
          class="today-modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="today-words-modal-title"
          data-testid="today-words-modal"
        >
          <div class="today-modal-header">
            <div class="today-modal-title-group">
              <h2 id="today-words-modal-title" class="today-modal-title">
                {{ t('stage.dailyProgress.modalTitle') }}
              </h2>
              <span class="today-modal-count">{{ zenStore.todayNewWords.length }}</span>
            </div>
            <button
              type="button"
              class="today-modal-close"
              :aria-label="t('stage.dailyProgress.modalClose')"
              data-testid="today-words-modal-close"
              @click="zenStore.closeTodayModal()"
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

          <div class="today-modal-body" data-testid="today-words-modal-body">
            <ul v-if="zenStore.todayNewWords.length > 0" class="today-words-list">
              <li
                v-for="word in zenStore.todayNewWords"
                :key="word.id"
                class="today-word-card"
                data-testid="today-word-item"
              >
                <div class="today-word-top">
                  <span class="today-word-es" lang="es">{{ word.es }}</span>
                  <div class="today-word-actions">
                    <button
                      type="button"
                      class="today-word-icon-button"
                      :aria-label="t('stage.translateWordTouch', { word: word.es })"
                      :title="t('stage.translateWordTouch', { word: word.es })"
                      @click="zenStore.openGoogleTranslate(word.es)"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M14 5h5v5" />
                        <line x1="10" y1="14" x2="19" y2="5" />
                        <path d="M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      class="today-word-icon-button"
                      :aria-label="t('stage.speakWordTouch', { word: word.es })"
                      :title="t('stage.speakWordTouch', { word: word.es })"
                      @click="zenStore.speakPreviewPhrase(word.es)"
                    >
                      <svg
                        width="14"
                        height="14"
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
                      </svg>
                    </button>
                  </div>
                </div>
                <p class="today-word-en">{{ word.en }}</p>
                <div v-if="word.exampleEs || word.exampleEn" class="today-word-example">
                  <p v-if="word.exampleEs" class="today-word-example-es" lang="es">
                    {{ word.exampleEs }}
                  </p>
                  <p v-if="word.exampleEn" class="today-word-example-en">
                    {{ word.exampleEn }}
                  </p>
                </div>
              </li>
            </ul>
            <p v-else class="today-modal-empty" data-testid="today-words-empty">
              {{ t('stage.dailyProgress.modalEmpty') }}
            </p>
          </div>
        </div>
      </div>
    </Transition>
  </main>
</template>

<style scoped>
.zen-stage {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4) var(--space-4) var(--space-7);
}

.idle-container {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 18rem;
}

.play-button {
  width: 4.75rem;
  height: 4.75rem;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background-color: var(--color-surface);
  color: var(--color-text-primary);
  transition: opacity var(--transition-fade);
}

.play-button:hover {
  background-color: var(--color-surface-hover);
}

.play-button:active {
  background-color: var(--color-surface-active);
}

.play-icon {
  margin-left: 3px;
}

.card-shell {
  width: 100%;
  max-width: var(--card-max-width);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-6);
}

.zen-card {
  position: relative;
  width: 100%;
  min-height: clamp(20rem, 48dvh, 26rem);
  padding: var(--space-7) var(--space-5) var(--space-7);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-hairline);
  background-color: var(--color-surface);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  overflow: hidden;
}

.zen-card--interactive {
  cursor: pointer;
}

.zen-card--touch {
  touch-action: none;
}

.masked-timer {
  position: absolute;
  top: var(--space-3);
  right: var(--space-4);
  display: inline-flex;
  align-items: center;
  gap: 0.28rem;
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  color: var(--color-text-secondary);
  opacity: 0.68;
  pointer-events: none;
  user-select: none;
  transition: opacity var(--transition-fade);
}

.zen-card--interactive:hover {
  background-color: var(--color-surface-hover);
}

.card-inner {
  width: 100%;
  max-width: 31rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
}

.spanish-block {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  opacity: 1;
  transition: opacity var(--transition-fade);
}

.spanish-word {
  margin: 0;
  font-family: var(--font-serif);
  font-size: var(--text-word);
  font-weight: 400;
  line-height: var(--leading-tight);
  letter-spacing: var(--tracking-word);
  color: var(--color-text-primary);
}

.lookup-button {
  width: 30px;
  height: 30px;
  border-radius: var(--radius-pill);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
  opacity: 0.65;
  transition:
    opacity var(--transition-fade),
    color var(--transition-fade),
    background-color var(--transition-fade);
}

.lookup-button:hover {
  opacity: 1;
  color: var(--color-text-primary);
  background-color: var(--color-surface-hover);
}

.speaker-button {
  height: 30px;
  padding: 0 0.45rem;
  border-radius: var(--radius-pill);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.28rem;
  color: var(--color-text-secondary);
  transition:
    opacity var(--transition-fade),
    color var(--transition-fade),
    background-color var(--transition-fade);
}

.speaker-button:hover {
  color: var(--color-text-primary);
  background-color: var(--color-surface-hover);
}

.speaker-button--sm {
  height: 26px;
  padding: 0 0.38rem;
  gap: 0.22rem;
  flex-shrink: 0;
}

.english-translation {
  margin: 0;
  font-size: var(--text-translation);
  font-weight: 400;
  line-height: var(--leading-snug);
  color: var(--color-text-secondary);
  transition:
    opacity var(--transition-fade),
    color var(--transition-fade);
}

.english-translation--masked {
  font-family: var(--font-serif);
  font-size: var(--text-masked-cue);
  color: var(--color-text-primary);
}

.example-block {
  width: 100%;
  margin-top: var(--space-2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  opacity: 1;
  transition: opacity var(--transition-fade);
}

.joinery-rule {
  display: block;
  width: 2.25rem;
  height: 1px;
  margin-bottom: var(--space-2);
  background-color: var(--color-hairline);
}

.example-es-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  max-width: 100%;
}

.example-es {
  margin: 0;
  font-family: var(--font-serif);
  font-size: var(--text-example-es);
  font-style: italic;
  line-height: var(--leading-relaxed);
  color: var(--color-text-primary);
}

.example-en {
  margin: 0;
  font-size: var(--text-example-en);
  line-height: var(--leading-relaxed);
  color: var(--color-text-secondary);
}

.stage-hint {
  position: absolute;
  bottom: var(--space-4);
  left: 0;
  right: 0;
  margin: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  font-size: var(--text-xs);
  letter-spacing: var(--tracking-label);
  color: var(--color-text-secondary);
  opacity: 0.78;
  transition: opacity var(--transition-fade);
}

.daily-progress {
  position: absolute;
  bottom: var(--space-3);
  left: var(--space-4);
  z-index: 2;
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.daily-progress-trigger {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0.2rem 0.3rem;
  border-radius: var(--radius-sm);
  font-size: 0.6875rem;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  color: var(--color-text-secondary);
  opacity: 0.72;
  cursor: pointer;
  user-select: none;
  transition:
    opacity var(--transition-fade),
    background-color var(--transition-fade);
}

.daily-progress-trigger:hover,
.daily-progress-trigger:focus-visible {
  opacity: 1;
  background-color: var(--color-surface-hover);
}

.daily-progress-total {
  font-weight: 600;
  color: var(--color-text-primary);
  opacity: 0.85;
}

.daily-progress-pie {
  display: block;
}

.daily-progress-pie-track {
  fill: var(--color-timer-track);
}

.daily-progress-pie-fill {
  fill: var(--color-accent);
}

.daily-progress-pie-ring {
  fill: none;
  stroke: var(--color-hairline);
  stroke-width: 1;
}

.daily-progress-percent {
  color: var(--color-text-secondary);
}

.daily-progress-new-label {
  color: var(--color-accent);
}

.daily-hover-popover {
  position: absolute;
  bottom: calc(100% + 0.45rem);
  left: 0;
  min-width: 9.5rem;
  max-width: 15rem;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-hairline);
  background-color: var(--color-bg);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition:
    opacity var(--transition-fade),
    visibility var(--transition-fade);
}

.daily-progress:hover .daily-hover-popover,
.daily-progress:focus-within .daily-hover-popover {
  opacity: 1;
  visibility: visible;
}

.daily-hover-title {
  font-size: 0.65rem;
  font-weight: 500;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  color: var(--color-text-secondary);
}

.daily-hover-list {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 9.5rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.18rem;
}

.daily-hover-item {
  font-family: var(--font-serif);
  font-size: var(--text-sm);
  line-height: 1.3;
  color: var(--color-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.daily-hover-hint {
  padding-top: 0.2rem;
  border-top: 1px solid var(--color-hairline);
  font-size: 0.65rem;
  color: var(--color-text-secondary);
  opacity: 0.78;
}

/* Today's New Words Scrollable Modal */
.today-modal-layer {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  background-color: var(--color-backdrop);
  backdrop-filter: blur(4px);
}

.today-modal-card {
  width: 100%;
  max-width: 30rem;
  max-height: min(80dvh, 38rem);
  padding: var(--space-5);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-hairline);
  background-color: var(--color-bg);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.today-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: var(--space-3);
  border-bottom: 1px solid var(--color-hairline);
}

.today-modal-title-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}

.today-modal-title {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.2rem;
  font-weight: 400;
  color: var(--color-text-primary);
}

.today-modal-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.1rem 0.5rem;
  border-radius: var(--radius-pill);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  background-color: var(--color-accent-subtle);
  color: var(--color-accent);
}

.today-modal-close {
  width: 34px;
  height: 34px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
}

.today-modal-close:hover {
  color: var(--color-text-primary);
  background-color: var(--color-surface);
}

.today-modal-body {
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 0.15rem;
}

.today-words-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.today-word-card {
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-hairline);
  background-color: var(--color-surface);
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  text-align: left;
}

.today-word-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.today-word-es {
  font-family: var(--font-serif);
  font-size: 1.15rem;
  color: var(--color-text-primary);
}

.today-word-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  flex-shrink: 0;
}

.today-word-icon-button {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-pill);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
  opacity: 0.72;
  transition:
    opacity var(--transition-fade),
    color var(--transition-fade),
    background-color var(--transition-fade);
}

.today-word-icon-button:hover {
  opacity: 1;
  color: var(--color-text-primary);
  background-color: var(--color-surface-hover);
}

.today-word-en {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.today-word-example {
  margin-top: 0.25rem;
  padding-top: 0.35rem;
  border-top: 1px solid var(--color-hairline);
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.today-word-example-es {
  margin: 0;
  font-family: var(--font-serif);
  font-style: italic;
  font-size: var(--text-sm);
  line-height: var(--leading-snug);
  color: var(--color-text-primary);
}

.today-word-example-en {
  margin: 0;
  font-size: var(--text-xs);
  line-height: var(--leading-snug);
  color: var(--color-text-secondary);
}

.today-modal-empty {
  margin: 0;
  padding: var(--space-5) var(--space-3);
  text-align: center;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.375rem;
  height: 1.375rem;
  padding: 0 0.25rem;
  border-radius: 4px;
  border: 1px solid var(--color-hairline);
  background-color: var(--color-bg);
  box-shadow: 0 1px 0 var(--color-hairline);
  color: currentColor;
  line-height: 1;
}

.keycap--space {
  min-width: 2.125rem;
  padding: 0 0.3rem;
}

.keycap--micro {
  min-width: 1.05rem;
  height: 1.05rem;
  padding: 0;
  border-radius: 3px;
  box-shadow: none;
  opacity: 0.65;
}

.speaker-button:hover .keycap--micro,
.speaker-button:hover .gesture-badge--micro {
  opacity: 1;
}

.gesture-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  min-width: 1.5rem;
  height: 1.375rem;
  padding: 0 0.35rem;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-hairline);
  background-color: var(--color-bg);
  color: currentColor;
  font-size: 0.6875rem;
  font-weight: 500;
  line-height: 1;
}

.gesture-badge--tap {
  padding: 0 0.45rem;
}

.gesture-badge--micro {
  min-width: 1.15rem;
  height: 1.15rem;
  padding: 0;
  opacity: 0.65;
}

.gesture-badge--grade {
  background-color: transparent;
  border-color: currentColor;
  opacity: 0.72;
}

.keycap--grade {
  background-color: transparent;
  border-color: currentColor;
  box-shadow: none;
  opacity: 0.72;
}

.keycap-group {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.is-faded-out {
  opacity: 0;
  pointer-events: none;
  user-select: none;
}

.grade-bar {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--transition-fade);
}

.grade-bar--visible {
  opacity: 1;
  pointer-events: auto;
}

.grade-button {
  flex: 1;
  max-width: 13rem;
  min-height: 2.875rem;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-hairline);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  font-size: var(--text-ui);
  font-weight: 500;
  background-color: var(--color-surface);
  transition: opacity var(--transition-fade);
}

.grade-button--forgot {
  color: var(--color-cue);
}

.grade-button--forgot:hover {
  background-color: var(--color-cue-subtle);
}

.grade-button--remembered {
  color: var(--color-accent);
}

.grade-button--remembered:hover {
  background-color: var(--color-accent-subtle);
}

.empty-message {
  color: var(--color-text-secondary);
}

@media (min-width: 640px) {
  .zen-card {
    padding: var(--space-8) var(--space-7) var(--space-8);
  }
}
</style>
