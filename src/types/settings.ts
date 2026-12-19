export type ThemeMode = 'light' | 'dark';

export type EncodeDurationSeconds = 10 | 15 | 30 | 45 | 60;

export type SpeechRateOption = 0.5 | 0.7 | 1.0;

export interface UserSettingsDTO {
  encodeDurationSeconds: EncodeDurationSeconds;
  theme: ThemeMode;
  vocalMode: boolean;
  voiceURI: string | null;
  speechRate: SpeechRateOption;
}

export interface SpeechVoiceOptionDTO {
  readonly voiceURI: string;
  readonly name: string;
  readonly lang: string;
}
