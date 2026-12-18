<script setup lang="ts">
import { onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import SettingsDrawer from '@/components/SettingsDrawer.vue';
import ZenHeader from '@/components/ZenHeader.vue';
import ZenStage from '@/components/ZenStage.vue';
import { useKeyboardStream } from '@/composables/useKeyboardStream';
import { useZenStore } from '@/stores/useZenStore';

const { t } = useI18n();
const zenStore = useZenStore();

useKeyboardStream();

onMounted(() => {
  void zenStore.hydrate();
});
</script>

<template>
  <a href="#main-content" class="skip-link">{{ t('app.skipToMain') }}</a>
  <div class="zen-layout">
    <ZenHeader />
    <ZenStage />
    <SettingsDrawer />
  </div>
</template>

<style scoped>
.zen-layout {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
</style>
