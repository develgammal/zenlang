import { defineStore } from 'pinia';
import { ref } from 'vue';
import type {
  EncodeDurationSeconds,
  SpeechRateOption,
  SpeechVoiceOptionDTO,
  ThemeMode,
  UserSettingsDTO,
} from '@/types';
import { createDefaultSettings } from '@/utils/customWords';
import { getSpanishVoices, isSpeechSupported } from '@/utils/speech';

const THEME_COLORS: Record<ThemeMode, string> = {
  light: '#F4EFE6',
  dark: '#1B1A18',
};

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset.theme = theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', THEME_COLORS[theme]);
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<UserSettingsDTO>(createDefaultSettings());
  const drawerOpen = ref<boolean>(false);
  const availableVoices = ref<SpeechVoiceOptionDTO[]>([]);

  function refreshVoices(): void {
    availableVoices.value = getSpanishVoices();
  }

  function initVoicesListener(): void {
    refreshVoices();
    if (isSpeechSupported()) {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
    }
  }

  function applyPersistedSettings(next: UserSettingsDTO): void {
    settings.value = { ...next };
    applyThemeToDocument(settings.value.theme);
  }

  function setTheme(theme: ThemeMode): void {
    settings.value.theme = theme;
    applyThemeToDocument(theme);
  }

  function setEncodeDuration(duration: EncodeDurationSeconds): void {
    settings.value.encodeDurationSeconds = duration;
  }

  function toggleVocalMode(): void {
    settings.value.vocalMode = !settings.value.vocalMode;
  }

  function setVocalMode(enabled: boolean): void {
    settings.value.vocalMode = enabled;
  }

  function setVoiceURI(voiceURI: string | null): void {
    settings.value.voiceURI = voiceURI;
  }

  function setSpeechRate(rate: SpeechRateOption): void {
    settings.value.speechRate = rate;
  }

  function openDrawer(): void {
    refreshVoices();
    drawerOpen.value = true;
  }

  function closeDrawer(): void {
    drawerOpen.value = false;
  }

  function toggleDrawer(): void {
    if (drawerOpen.value) {
      closeDrawer();
    } else {
      openDrawer();
    }
  }

  applyThemeToDocument(settings.value.theme);

  return {
    settings,
    drawerOpen,
    availableVoices,
    refreshVoices,
    initVoicesListener,
    applyPersistedSettings,
    setTheme,
    setEncodeDuration,
    toggleVocalMode,
    setVocalMode,
    setVoiceURI,
    setSpeechRate,
    openDrawer,
    closeDrawer,
    toggleDrawer,
  };
});
