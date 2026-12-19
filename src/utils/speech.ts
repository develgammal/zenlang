import type { SpeechRateOption, SpeechVoiceOptionDTO } from '@/types';

const PREFERRED_LOCALES = ['es-es', 'es-mx', 'es-419', 'es-us'];

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getSpanishVoices(): SpeechVoiceOptionDTO[] {
  if (!isSpeechSupported()) {
    return [];
  }

  const voices = window.speechSynthesis.getVoices();
  const spanishVoices = voices.filter((voice) => voice.lang.toLowerCase().startsWith('es'));

  spanishVoices.sort((a, b) => {
    const aIdx = PREFERRED_LOCALES.indexOf(a.lang.toLowerCase());
    const bIdx = PREFERRED_LOCALES.indexOf(b.lang.toLowerCase());
    const aRank = aIdx === -1 ? 99 : aIdx;
    const bRank = bIdx === -1 ? 99 : bIdx;
    if (aRank !== bRank) {
      return aRank - bRank;
    }
    return a.name.localeCompare(b.name);
  });

  return spanishVoices.map((voice) => ({
    voiceURI: voice.voiceURI,
    name: voice.name,
    lang: voice.lang,
  }));
}

function resolveSpeechVoice(voiceURI: string | null): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) {
    return null;
  }

  const voices = window.speechSynthesis.getVoices();
  if (voiceURI) {
    const matched = voices.find((v) => v.voiceURI === voiceURI);
    if (matched) {
      return matched;
    }
  }

  for (const locale of PREFERRED_LOCALES) {
    const match = voices.find((v) => v.lang.toLowerCase() === locale);
    if (match) {
      return match;
    }
  }

  return voices.find((v) => v.lang.toLowerCase().startsWith('es')) ?? null;
}

let pendingSpeakTimeout: ReturnType<typeof setTimeout> | null = null;

function clearPendingSpeakTimeout(): void {
  if (pendingSpeakTimeout !== null) {
    clearTimeout(pendingSpeakTimeout);
    pendingSpeakTimeout = null;
  }
}

export function speakSpanish(
  text: string,
  voiceURI: string | null,
  rate: SpeechRateOption,
): boolean {
  if (!isSpeechSupported() || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }

  try {
    clearPendingSpeakTimeout();

    const synth = window.speechSynthesis;
    const wasActive = Boolean(synth.speaking || synth.pending);
    if (wasActive) {
      synth.cancel();
    }
    if (synth.paused) {
      synth.resume();
    }

    const utterance = new SpeechSynthesisUtterance(trimmed);
    const voice = resolveSpeechVoice(voiceURI);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'es-ES';
    }
    utterance.rate = rate;

    if (wasActive) {
      // Short breather prevents Chromium/Windows SAPI from dropping an utterance
      // queued in the exact same tick as cancel().
      pendingSpeakTimeout = setTimeout(() => {
        pendingSpeakTimeout = null;
        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          // Ignore synthesis errors
        }
      }, 45);
    } else {
      synth.speak(utterance);
    }
    return true;
  } catch {
    return false;
  }
}

export function cancelSpeech(): void {
  clearPendingSpeakTimeout();
  if (!isSpeechSupported()) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore errors when synthesis is unavailable
  }
}
