/**
 * Synthesizes subtle, calm Japanese wood-instrument interaction tones
 * (inspired by mokugyo temple blocks, hyōshigi clappers, and bamboo shishi-odoshi)
 * using the Web Audio API with zero external audio assets.
 */

export type ZenToneType = 'start' | 'next' | 'forgot' | 'reveal';

type AudioContextConstructor = typeof AudioContext;

let sharedAudioContext: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) {
    return null;
  }
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume().catch(() => {
      // Ignore autoplay resume errors when called outside a user gesture
    });
  }
  return sharedAudioContext;
}

function getWoodMalletNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.035));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    const decay = Math.exp((-i / length) * 7);
    channel[i] = (Math.random() * 2 - 1) * decay;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

interface WoodStrikeOptions {
  readonly startTime: number;
  readonly fundamentalHz: number;
  readonly overtoneRatio: number;
  readonly decaySeconds: number;
  readonly gain: number;
  readonly malletGain: number;
  readonly malletFilterHz: number;
}

/**
 * Schedules a single hollow wooden strike:
 * - Warm fundamental body resonance (mokugyo / hollow bamboo)
 * - Soft wood overtone partial (natural ~2.6–2.9x ratio typical of carved wood blocks)
 * - Brief band-pass filtered noise transient for the wooden mallet contact
 */
function scheduleWoodStrike(ctx: AudioContext, opts: WoodStrikeOptions): void {
  const {
    startTime,
    fundamentalHz,
    overtoneRatio,
    decaySeconds,
    gain,
    malletGain,
    malletFilterHz,
  } = opts;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, startTime);
  master.gain.linearRampToValueAtTime(gain, startTime + 0.004);
  master.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySeconds);
  master.connect(ctx.destination);

  // Body fundamental with subtle natural pitch drop on impact
  const bodyOsc = ctx.createOscillator();
  const bodyFilter = ctx.createBiquadFilter();
  bodyOsc.type = 'sine';
  bodyOsc.frequency.setValueAtTime(fundamentalHz * 1.03, startTime);
  bodyOsc.frequency.exponentialRampToValueAtTime(fundamentalHz, startTime + 0.025);

  bodyFilter.type = 'lowpass';
  bodyFilter.frequency.setValueAtTime(fundamentalHz * 3.2, startTime);

  bodyOsc.connect(bodyFilter);
  bodyFilter.connect(master);
  bodyOsc.start(startTime);
  bodyOsc.stop(startTime + decaySeconds + 0.02);

  // Hollow wood harmonic overtone (decays faster than fundamental)
  const overtoneOsc = ctx.createOscillator();
  const overtoneGain = ctx.createGain();
  overtoneOsc.type = 'triangle';
  overtoneOsc.frequency.setValueAtTime(fundamentalHz * overtoneRatio, startTime);

  overtoneGain.gain.setValueAtTime(0.0001, startTime);
  overtoneGain.gain.linearRampToValueAtTime(gain * 0.28, startTime + 0.003);
  overtoneGain.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySeconds * 0.48);

  overtoneOsc.connect(overtoneGain);
  overtoneGain.connect(ctx.destination);
  overtoneOsc.start(startTime);
  overtoneOsc.stop(startTime + decaySeconds * 0.55 + 0.02);

  // Short band-passed mallet impact noise for organic hinoki/bamboo texture
  const noiseSource = ctx.createBufferSource();
  noiseSource.buffer = getWoodMalletNoiseBuffer(ctx);

  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.setValueAtTime(malletFilterHz, startTime);
  noiseFilter.Q.setValueAtTime(2.6, startTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(malletGain, startTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.032);

  noiseSource.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + 0.036);
}

/**
 * Plays a gentle Japanese wood-instrument cue. Fails silently if Web Audio is unavailable.
 */
export function playZenTone(type: ZenToneType): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  try {
    const now = ctx.currentTime + 0.005;

    switch (type) {
      case 'start':
        // Two gentle ascending mokugyo / bamboo strikes (G4 -> D5)
        scheduleWoodStrike(ctx, {
          startTime: now,
          fundamentalHz: 392,
          overtoneRatio: 2.72,
          decaySeconds: 0.14,
          gain: 0.16,
          malletGain: 0.09,
          malletFilterHz: 1150,
        });
        scheduleWoodStrike(ctx, {
          startTime: now + 0.095,
          fundamentalHz: 587.33,
          overtoneRatio: 2.76,
          decaySeconds: 0.18,
          gain: 0.17,
          malletGain: 0.1,
          malletFilterHz: 1500,
        });
        break;

      case 'next':
        // Warm, crisp hollow mokugyo / bamboo "tok" (D5) for advancing / known word
        scheduleWoodStrike(ctx, {
          startTime: now,
          fundamentalHz: 587.33,
          overtoneRatio: 2.75,
          decaySeconds: 0.14,
          gain: 0.18,
          malletGain: 0.11,
          malletFilterHz: 1450,
        });
        break;

      case 'forgot':
        // Deeper, calm shishi-odoshi bamboo knock (F4) — neutral, non-punitive
        scheduleWoodStrike(ctx, {
          startTime: now,
          fundamentalHz: 349.23,
          overtoneRatio: 2.62,
          decaySeconds: 0.16,
          gain: 0.17,
          malletGain: 0.09,
          malletFilterHz: 950,
        });
        break;

      case 'reveal':
        // Delicate airy hyōshigi wooden tap (F5) for revealing a card
        scheduleWoodStrike(ctx, {
          startTime: now,
          fundamentalHz: 698.46,
          overtoneRatio: 2.82,
          decaySeconds: 0.095,
          gain: 0.12,
          malletGain: 0.08,
          malletFilterHz: 1750,
        });
        break;
    }
  } catch {
    // Never interrupt study flow on audio scheduling failures
  }
}
