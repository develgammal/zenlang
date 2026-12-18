<script setup lang="ts">
import { useI18n } from 'vue-i18n';

defineProps<{
  remainingRatio: number;
  visible: boolean;
}>();

const { t } = useI18n();
</script>

<template>
  <div
    class="timer-track"
    :class="{ 'timer-track--hidden': !visible }"
    role="progressbar"
    :aria-label="t('stage.timerLabel')"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(remainingRatio * 100)"
    data-testid="encode-timer-line"
  >
    <div class="timer-bar" :style="{ transform: `scaleX(${remainingRatio})` }"></div>
  </div>
</template>

<style scoped>
.timer-track {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background-color: var(--color-timer-track);
  overflow: hidden;
  opacity: 1;
  transition: opacity var(--transition-fade);
}

.timer-track--hidden {
  opacity: 0;
  pointer-events: none;
}

.timer-bar {
  width: 100%;
  height: 100%;
  background-color: var(--color-timer-bar);
  transform-origin: left center;
  will-change: transform;
}
</style>
