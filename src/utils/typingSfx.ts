/**
 * Studio-grade procedural Web Audio API sound engine for typing & learning feedback.
 *
 * Architecture:
 * - Master bus with DynamicsCompressorNode (soft mastering limiter — never clips on rapid bursts)
 * - Procedural stereo acoustic room ConvolverNode (~260ms silky damped studio ambience)
 * - QWERTY physical stereo panning so keystrokes naturally span left-to-right across the desk
 * - Multi-layered PBT mechanical switch synthesis (tactile leaf snap, mid housing click,
 *   warm chassis thock, subtle plate harmonic, cadence-aware delayed upstroke return)
 * - Multi-harmonic acoustic instruments (marimba/kalimba mora pulse, Rhodes/celesta chords,
 *   tiered No-Hint & High-Level celebration arpeggios, rank-tailored round cadences)
 */

export type CardClearSfxTier =
  | 'hint'
  | 'no-hint'
  | 'perfect'
  | 'high-level-perfect';

interface AudioEngineBus {
  ctx: AudioContext;
  masterGain: GainNode;
  dryBus: GainNode;
  reverbSend: GainNode;
  noiseBuffer: AudioBuffer;
}

let sharedBus: AudioEngineBus | null = null;
let masterVolume = 0.85;
let lastKeystrokeSec = -1;

// Warm D-major pentatonic frequencies for musical mora resonance & milestones
const PENTATONIC_HZ = [
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0, // A5
  987.77, // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
] as const;

// Approximate physical horizontal position on a QWERTY keyboard (-1 left .. +1 right)
const QWERTY_COLUMNS: Record<string, number> = {
  '1': -0.95, q: -0.9, a: -0.85, z: -0.8,
  '2': -0.75, w: -0.7, s: -0.65, x: -0.6,
  '3': -0.55, e: -0.5, d: -0.45, c: -0.4,
  '4': -0.35, r: -0.3, f: -0.25, v: -0.2,
  '5': -0.15, t: -0.1, g: -0.05, b: 0.0,
  '6': 0.05, y: 0.1, h: 0.15, n: 0.2,
  '7': 0.25, u: 0.3, j: 0.35, m: 0.4,
  '8': 0.45, i: 0.5, k: 0.55,
  '9': 0.65, o: 0.7, l: 0.75, '.': 0.7,
  '0': 0.85, p: 0.9, '-': 0.92, "'": 0.9,
};

function createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.14);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Generates a short, warm, silky stereo studio room impulse response (~260ms)
 * using exponentially damped low-passed decorrelated noise for natural depth.
 */
function createStudioRoomIR(ctx: AudioContext): AudioBuffer {
  const durationSec = 0.26;
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const ir = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const out = ir.getChannelData(ch);
    let lp = 0;
    const smooth = 0.24; // Warm wood-room high-frequency damping
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      // Early reflection pre-delay (~4ms) then smooth exponential decay
      const env = i < sampleRate * 0.004 ? 0.15 : Math.pow(1 - t, 3.1);
      const raw = (Math.random() * 2 - 1) * env;
      lp += smooth * (raw - lp);
      out[i] = lp * 0.75;
    }
  }
  return ir;
}

function getAudioBus(): AudioEngineBus | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;

  if (!sharedBus) {
    try {
      const ctx = new Ctx();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(masterVolume, ctx.currentTime);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-10, ctx.currentTime);
      compressor.knee.setValueAtTime(16, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, ctx.currentTime);
      compressor.release.setValueAtTime(0.09, ctx.currentTime);

      const dryBus = ctx.createGain();
      dryBus.gain.setValueAtTime(1.0, ctx.currentTime);

      const reverbSend = ctx.createGain();
      reverbSend.gain.setValueAtTime(0.32, ctx.currentTime);

      dryBus.connect(masterGain);

      if (typeof ctx.createConvolver === 'function') {
        const convolver = ctx.createConvolver();
        convolver.buffer = createStudioRoomIR(ctx);
        const wetFilter = ctx.createBiquadFilter();
        wetFilter.type = 'lowpass';
        wetFilter.frequency.setValueAtTime(4600, ctx.currentTime);
        reverbSend.connect(convolver);
        convolver.connect(wetFilter);
        wetFilter.connect(masterGain);
      } else {
        reverbSend.connect(masterGain);
      }

      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      sharedBus = {
        ctx,
        masterGain,
        dryBus,
        reverbSend,
        noiseBuffer: createWhiteNoiseBuffer(ctx),
      };
    } catch {
      return null;
    }
  }

  if (sharedBus.ctx.state === 'suspended') {
    void sharedBus.ctx.resume().catch(() => {});
  }

  return sharedBus;
}

export function setSfxMasterVolume(volume: number): void {
  const clamped = Math.max(0.05, Math.min(1.0, volume));
  masterVolume = clamped;
  if (sharedBus) {
    const now = sharedBus.ctx.currentTime;
    sharedBus.masterGain.gain.cancelScheduledValues(now);
    sharedBus.masterGain.gain.setTargetAtTime(clamped, now, 0.015);
  }
}

function connectWithPan(
  bus: AudioEngineBus,
  source: AudioNode,
  pan: number,
  reverbAmount: number
): void {
  const clampedPan = Math.max(-0.85, Math.min(0.85, pan));
  let output: AudioNode = source;

  if (typeof bus.ctx.createStereoPanner === 'function' && Math.abs(clampedPan) > 0.01) {
    const panner = bus.ctx.createStereoPanner();
    panner.pan.setValueAtTime(clampedPan, bus.ctx.currentTime);
    source.connect(panner);
    output = panner;
  }

  output.connect(bus.dryBus);
  if (reverbAmount > 0.005) {
    const send = bus.ctx.createGain();
    send.gain.setValueAtTime(reverbAmount, bus.ctx.currentTime);
    output.connect(send);
    send.connect(bus.reverbSend);
  }
}

function getKeyPan(key?: string): number {
  if (!key) return 0;
  const col = QWERTY_COLUMNS[key.toLowerCase()];
  if (col === undefined) return 0;
  return col * 0.28;
}

function getKeyPitchFactor(key?: string): number {
  if (!key) return 1 + (Math.random() - 0.5) * 0.06;
  const lower = key.toLowerCase();
  const code = lower.charCodeAt(0);
  // Subtle row/key acoustic spread + tiny organic micro-variation
  const hash = ((code * 41) % 15) - 7;
  const isVowel =
    lower === 'a' ||
    lower === 'i' ||
    lower === 'u' ||
    lower === 'e' ||
    lower === 'o';
  const vowelOffset = isVowel ? 0.025 : -0.01;
  const jitter = (Math.random() - 0.5) * 0.032;
  return 1 + hash * 0.009 + vowelOffset + jitter;
}

function triggerFilteredNoise(
  bus: AudioEngineBus,
  startTime: number,
  durationSec: number,
  filterType: BiquadFilterType,
  frequency: number,
  q: number,
  peakGain: number,
  pan = 0,
  reverbAmount = 0.08
): void {
  const { ctx } = bus;
  const noise = ctx.createBufferSource();
  noise.buffer = bus.noiseBuffer;
  const offset = Math.random() * 0.05;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(frequency, startTime);
  filter.Q.setValueAtTime(q, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.0011);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

  noise.connect(filter);
  filter.connect(gain);
  connectWithPan(bus, gain, pan, reverbAmount);

  noise.start(startTime, offset, durationSec + 0.006);
  noise.stop(startTime + durationSec + 0.008);
}

function triggerDampedBody(
  bus: AudioEngineBus,
  startTime: number,
  startFreq: number,
  endFreq: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'triangle',
  pan = 0,
  reverbAmount = 0.06
): void {
  const { ctx } = bus;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, startTime);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(30, endFreq),
    startTime + durationSec
  );

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.0014);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

  osc.connect(gain);
  connectWithPan(bus, gain, pan, reverbAmount);

  osc.start(startTime);
  osc.stop(startTime + durationSec + 0.01);
}

/**
 * High-craft custom lubricated PBT mechanical switch synthesis:
 * 1. Crisp tactile leaf transient (3.3–4.3kHz)
 * 2. Warm sculpted PBT keycap mid-bite (1.5–1.9kHz)
 * 3. Deep damped gasket-mount housing thock (lowpass impulse + body drop)
 * 4. Whisper-subtle aluminum plate resonance (~5.3kHz)
 * 5. Cadence-adaptive delayed upstroke return tick (+22..30ms)
 */
function playMechanicalSwitch(
  bus: AudioEngineBus,
  options: {
    pitchFactor: number;
    brightnessBoost: number;
    pan: number;
    gainScale?: number;
    isStabilizerKey?: boolean;
    delaySec?: number;
  }
): void {
  const { ctx } = bus;
  const now = ctx.currentTime + (options.delaySec ?? 0);
  const p = options.pitchFactor;
  const pan = options.pan;

  // Cadence-aware micro-dynamics: soften rapid bursts slightly so 6+ kps stays silky
  const dt = lastKeystrokeSec > 0 ? now - lastKeystrokeSec : 1;
  lastKeystrokeSec = now;
  const cadenceScale = dt < 0.065 ? 0.84 : dt < 0.11 ? 0.93 : 1.0;
  const g = (options.gainScale ?? 1.0) * cadenceScale;

  if (options.isStabilizerKey) {
    // Rich, weighty Enter/Spacebar gasket stabilizer thock
    triggerFilteredNoise(bus, now, 0.015, 'bandpass', 2550 * p, 2.0, 0.23 * g, pan, 0.12);
    triggerFilteredNoise(bus, now + 0.0008, 0.036, 'lowpass', 640 * p, 1.35, 0.34 * g, pan, 0.14);
    triggerDampedBody(bus, now, 146 * p, 52 * p, 0.044, 0.16 * g, 'triangle', pan, 0.1);
    triggerDampedBody(bus, now, 285 * p, 128 * p, 0.022, 0.055 * g, 'sine', pan, 0.08);
    triggerFilteredNoise(bus, now + 0.029, 0.011, 'bandpass', 4100 * p, 2.5, 0.08 * g, pan, 0.1);
    return;
  }

  // Layer 1: Crisp tactile leaf snap
  const snapFreq = (3350 + options.brightnessBoost * 480) * p;
  triggerFilteredNoise(bus, now, 0.01, 'bandpass', snapFreq, 2.5, 0.22 * g, pan, 0.08);

  // Layer 2: PBT keycap mid-body click bite
  triggerFilteredNoise(bus, now + 0.0005, 0.016, 'bandpass', 1720 * p, 1.9, 0.17 * g, pan, 0.08);

  // Layer 3: Gasket-mounted deep PBT bottom-out thock
  triggerFilteredNoise(bus, now + 0.001, 0.025, 'lowpass', 710 * p, 1.25, 0.26 * g, pan, 0.1);
  triggerDampedBody(bus, now, 184 * p, 64 * p, 0.027, 0.115 * g, 'triangle', pan, 0.08);

  // Layer 4: Subtle switch plate sparkle
  triggerFilteredNoise(
    bus,
    now,
    0.007,
    'highpass',
    5200 * p,
    1.4,
    0.045 * g * (0.75 + options.brightnessBoost * 0.4),
    pan,
    0.06
  );

  // Layer 5: Organic delayed keycap upstroke return (omitted during very dense streams)
  if (dt > 0.055) {
    const upDelay = 0.023 + Math.random() * 0.007;
    triggerFilteredNoise(
      bus,
      now + upDelay,
      0.008,
      'bandpass',
      4650 * p,
      2.7,
      0.068 * g,
      pan,
      0.06
    );
  }
}

/**
 * Multi-harmonic acoustic celesta / marimba / Rhodes voice:
 * Combines pure fundamental + warm 2nd harmonic + crystalline 3rd harmonic +
 * soft felt mallet attack transient + stereo room ambience.
 */
function playWarmPluck(
  bus: AudioEngineBus,
  freq: number,
  options: {
    durationSec: number;
    volume: number;
    delaySec?: number;
    pan?: number;
    shimmer?: number; // 0..1 brightness of upper harmonics
    reverb?: number; // 0..1 room send
    detuneCents?: number;
  }
): void {
  const { ctx } = bus;
  const start = ctx.currentTime + (options.delaySec ?? 0);
  const dur = options.durationSec;
  const vol = options.volume;
  const pan = options.pan ?? 0;
  const shimmer = options.shimmer ?? 0.55;
  const reverb = options.reverb ?? 0.42;

  const voiceGain = ctx.createGain();
  voiceGain.gain.setValueAtTime(1.0, start);
  connectWithPan(bus, voiceGain, pan, reverb);

  // Fundamental (warm sine)
  const osc1 = ctx.createOscillator();
  const g1 = ctx.createGain();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(freq, start);
  if (options.detuneCents) {
    osc1.detune.setValueAtTime(options.detuneCents, start);
  }
  g1.gain.setValueAtTime(0.0001, start);
  g1.gain.linearRampToValueAtTime(vol, start + 0.0045);
  g1.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc1.connect(g1);
  g1.connect(voiceGain);
  osc1.start(start);
  osc1.stop(start + dur + 0.025);

  // 2nd Harmonic (warm body presence, decays faster than fundamental)
  if (freq * 2 < 9500) {
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, start);
    osc2.detune.setValueAtTime((options.detuneCents ?? 0) + 2.5, start);
    const dur2 = dur * 0.58;
    g2.gain.setValueAtTime(0.0001, start);
    g2.gain.linearRampToValueAtTime(vol * (0.18 + shimmer * 0.16), start + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, start + dur2);
    osc2.connect(g2);
    g2.connect(voiceGain);
    osc2.start(start);
    osc2.stop(start + dur2 + 0.02);
  }

  // 3rd Harmonic (bell/celesta air sparkle, very quick crisp decay)
  if (shimmer > 0.25 && freq * 3 < 11500) {
    const osc3 = ctx.createOscillator();
    const g3 = ctx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, start);
    osc3.detune.setValueAtTime(-2.0, start);
    const dur3 = Math.min(dur * 0.34, 0.16);
    g3.gain.setValueAtTime(0.0001, start);
    g3.gain.linearRampToValueAtTime(vol * shimmer * 0.12, start + 0.0022);
    g3.gain.exponentialRampToValueAtTime(0.0001, start + dur3);
    osc3.connect(g3);
    g3.connect(voiceGain);
    osc3.start(start);
    osc3.stop(start + dur3 + 0.02);
  }

  // Subtle felt mallet transient (tactile acoustic realism)
  triggerFilteredNoise(
    bus,
    start,
    0.009,
    'bandpass',
    Math.min(6200, freq * 3.4),
    2.6,
    vol * 0.26,
    pan,
    reverb * 0.4
  );
}

/**
 * Tactile spatial mechanical keystroke for every romaji character typed.
 */
export function playKeyHit(combo = 0, key?: string): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const brightnessBoost = Math.min(1, Math.max(0, combo) / 36);
    playMechanicalSwitch(bus, {
      pitchFactor: getKeyPitchFactor(key),
      brightnessBoost,
      pan: getKeyPan(key),
      gainScale: 1.0,
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Mechanical keystroke + whisper-warm pentatonic marimba pulse when a kana commits.
 */
export function playMoraCommit(combo = 0, key?: string): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const brightnessBoost = Math.min(1, Math.max(0, combo) / 36);
    const pan = getKeyPan(key);
    playMechanicalSwitch(bus, {
      pitchFactor: getKeyPitchFactor(key) * 1.025,
      brightnessBoost,
      pan,
      gainScale: 1.05,
    });

    // Gentle ascending pentatonic wooden-kalimba overtone as combo builds flow
    const scaleIdx = Math.min(
      PENTATONIC_HZ.length - 1,
      Math.floor(Math.max(0, combo) / 4) % PENTATONIC_HZ.length
    );
    const noteHz = PENTATONIC_HZ[scaleIdx];
    playWarmPluck(bus, noteHz, {
      durationSec: 0.068,
      volume: 0.024 + Math.min(0.014, combo * 0.0005),
      delaySec: 0.002,
      pan: pan * 0.7,
      shimmer: 0.35 + brightnessBoost * 0.35,
      reverb: 0.24,
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Sweeping stereo pentatonic harp shimmer at combo milestones (10, 20, 30, 50...).
 */
export function playComboMilestone(combo = 10): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const isZone = combo >= 30;
    const isFlow = combo >= 20;
    const notes = isZone
      ? [739.99, 987.77, 1174.66, 1479.98] // F#5 B5 D6 F#6
      : isFlow
        ? [659.25, 880.0, 1174.66] // E5 A5 D6
        : [587.33, 880.0, 1174.66]; // D5 A5 D6

    notes.forEach((hz, idx) => {
      const pan = -0.35 + (idx / Math.max(1, notes.length - 1)) * 0.7;
      playWarmPluck(bus, hz, {
        durationSec: 0.22 + idx * 0.04,
        volume: 0.036,
        delaySec: idx * 0.048,
        pan,
        shimmer: isZone ? 0.85 : 0.65,
        reverb: 0.58,
      });
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Realistic damped felt/wood "soft thud" on mistype — tactile, never jarring.
 */
export function playKeyMiss(): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const now = bus.ctx.currentTime;
    triggerFilteredNoise(bus, now, 0.034, 'bandpass', 300, 1.5, 0.2, 0, 0.06);
    triggerDampedBody(bus, now, 142, 70, 0.062, 0.115, 'sine', -0.06, 0.05);
    triggerDampedBody(bus, now + 0.011, 108, 56, 0.055, 0.075, 'triangle', 0.06, 0.05);
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Airy glass-harp cue when revealing a hint (level 1..3).
 */
export function playHintReveal(level: 1 | 2 | 3 = 1): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const freq = level === 1 ? 659.25 : level === 2 ? 783.99 : 987.77;
    playWarmPluck(bus, freq, {
      durationSec: 0.16,
      volume: 0.028,
      pan: 0.12,
      shimmer: 0.5,
      reverb: 0.48,
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Cloze blank / Multi-answer / High-Level alias slot lock-in:
 * Deep stabilizer key thock + crisp ascending fifth crystal chime.
 */
export function playBlankClear(): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    playMechanicalSwitch(bus, {
      pitchFactor: 1.0,
      brightnessBoost: 0.65,
      pan: 0,
      gainScale: 0.95,
      isStabilizerKey: true,
    });
    playWarmPluck(bus, 659.25, {
      durationSec: 0.15,
      volume: 0.04,
      delaySec: 0.01,
      pan: -0.2,
      shimmer: 0.62,
      reverb: 0.45,
    });
    playWarmPluck(bus, 987.77, {
      durationSec: 0.22,
      volume: 0.042,
      delaySec: 0.062,
      pan: 0.2,
      shimmer: 0.72,
      reverb: 0.52,
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Card completion audio with tiered emotional payoff:
 * - 'hint': clean stabilizer thock + gentle warm two-note resolution
 * - 'no-hint': bright D-major triad (+200pt no-hint reward)
 * - 'perfect': lush stereo Dmaj9 sparkling arpeggio (+300pt no-hint perfect reward)
 * - 'high-level-perfect': grand celesta cascade for mastering both main + alias!
 */
export function playCardClear(tierOrPerfect: CardClearSfxTier | boolean = false): void {
  const bus = getAudioBus();
  if (!bus) return;

  const tier: CardClearSfxTier =
    typeof tierOrPerfect === 'boolean'
      ? tierOrPerfect
        ? 'perfect'
        : 'hint'
      : tierOrPerfect;

  try {
    playMechanicalSwitch(bus, {
      pitchFactor: 1.02,
      brightnessBoost: tier === 'hint' ? 0.45 : 0.9,
      pan: 0,
      gainScale: 1.04,
      isStabilizerKey: true,
    });

    if (tier === 'hint') {
      playWarmPluck(bus, 587.33, {
        durationSec: 0.15,
        volume: 0.036,
        delaySec: 0.012,
        pan: -0.14,
        shimmer: 0.45,
        reverb: 0.42,
      });
      playWarmPluck(bus, 880.0, {
        durationSec: 0.2,
        volume: 0.038,
        delaySec: 0.062,
        pan: 0.14,
        shimmer: 0.52,
        reverb: 0.48,
      });
      return;
    }

    if (tier === 'no-hint') {
      // Bright D major triad (D5 -> F#5 -> A5)
      const notes = [587.33, 739.99, 880.0];
      notes.forEach((hz, idx) => {
        playWarmPluck(bus, hz, {
          durationSec: 0.18 + idx * 0.04,
          volume: 0.042,
          delaySec: 0.01 + idx * 0.048,
          pan: -0.22 + idx * 0.22,
          shimmer: 0.68,
          reverb: 0.52,
        });
      });
      return;
    }

    // 'perfect' or 'high-level-perfect': Euphoric stereo Dmaj9 bloom
    const notes =
      tier === 'high-level-perfect'
        ? [587.33, 739.99, 880.0, 1174.66, 1318.51, 1479.98]
        : [587.33, 739.99, 880.0, 1174.66, 1318.51];

    notes.forEach((hz, idx) => {
      const frac = idx / Math.max(1, notes.length - 1);
      const pan = -0.34 + frac * 0.68;
      playWarmPluck(bus, hz, {
        durationSec: 0.24 + idx * 0.045,
        volume: 0.044 + (idx === notes.length - 1 ? 0.006 : 0),
        delaySec: 0.008 + idx * 0.042,
        pan,
        shimmer: 0.78 + frac * 0.2,
        reverb: 0.62,
        detuneCents: idx % 2 === 0 ? -2.5 : 2.5,
      });
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Round completion cadence tailored to Rank (S+/S/A/B/C) + New Best golden shimmer.
 */
export function playRoundComplete(
  isNewBest = false,
  rank?: 'S+' | 'S' | 'A' | 'B' | 'C'
): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const isTopRank = rank === 'S+' || rank === 'S';
    const isWarmRank = !rank || rank === 'A' || rank === 'B';

    const arpeggio = isTopRank
      ? [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51] // Cmaj9 triumphant fanfare
      : isWarmRank
        ? [523.25, 659.25, 783.99, 1046.5] // Warm C major resolution
        : [440.0, 523.25, 659.25]; // Gentle encouraging cadence

    arpeggio.forEach((hz, idx) => {
      const frac = idx / Math.max(1, arpeggio.length - 1);
      const pan = -0.36 + frac * 0.72;
      playWarmPluck(bus, hz, {
        durationSec: 0.28 + idx * 0.06,
        volume: 0.046,
        delaySec: idx * 0.072,
        pan,
        shimmer: isTopRank ? 0.85 : 0.65,
        reverb: 0.68,
        detuneCents: idx % 2 === 0 ? -3 : 3,
      });
    });

    // Final warm root pad chord tail on top ranks or new best
    if (isNewBest || isTopRank) {
      const finalDelay = arpeggio.length * 0.072 + 0.04;
      playWarmPluck(bus, 1567.98, {
        durationSec: 0.56,
        volume: 0.042,
        delaySec: finalDelay,
        pan: -0.25,
        shimmer: 0.92,
        reverb: 0.76,
      });
      if (isNewBest) {
        playWarmPluck(bus, 2093.0, {
          durationSec: 0.64,
          volume: 0.036,
          delaySec: finalDelay + 0.06,
          pan: 0.25,
          shimmer: 0.95,
          reverb: 0.8,
        });
      }
    }
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Gentle two-note ascending tuck cue when a card flies into the Review Deck.
 * Warm and reassuring — signals "saved for later" rather than an error buzz.
 */
export function playReviewEnroll(): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    playWarmPluck(bus, 523.25, {
      durationSec: 0.14,
      volume: 0.032,
      delaySec: 0,
      pan: -0.1,
      shimmer: 0.45,
      reverb: 0.42,
    });
    playWarmPluck(bus, 783.99, {
      durationSec: 0.22,
      volume: 0.036,
      delaySec: 0.085,
      pan: 0.08,
      shimmer: 0.62,
      reverb: 0.56,
    });
  } catch {
    // Ignore audio scheduling errors
  }
}

/**
 * Audition sample for SettingsDrawer: crisp 3-keystroke burst + No-Hint Perfect chord.
 */
export function playSfxPreview(): void {
  const bus = getAudioBus();
  if (!bus) return;

  try {
    const sampleKeys = ['k', 'a', 'n'];
    sampleKeys.forEach((k, idx) => {
      playMechanicalSwitch(bus, {
        pitchFactor: getKeyPitchFactor(k),
        brightnessBoost: 0.35 + idx * 0.2,
        pan: getKeyPan(k),
        gainScale: 1.0,
        delaySec: idx * 0.085,
      });
    });
    window.setTimeout(() => {
      playCardClear('perfect');
    }, 290);
  } catch {
    // Ignore audio scheduling errors
  }
}
