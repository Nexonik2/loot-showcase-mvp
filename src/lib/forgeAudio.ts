// src/lib/forgeAudio.ts

/**
 * Procedural Web Audio API sound synthesizer for The Forge.
 * Generates zero-latency, zero-asset metallic clangs, hammer strikes,
 * and quenching steam without external MP3/WAV files.
 */

import type { RevealRarityLevel } from '@/components/gacha/gachaRarity';

class ForgeAudioSynthesizer {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private volume: number = 0.8; // 0.0 to 1.0
  private lastCommonFlipMs: number = 0;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxClass) {
        this.ctx = new AudioCtxClass();
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  private createMasterGain(ctx: AudioContext, now: number): GainNode {
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.isMuted ? 0 : this.volume, now);
    masterGain.connect(ctx.destination);
    return masterGain;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  public getVolume(): number {
    return this.volume;
  }

  private playFractureSnap(
    ctx: AudioContext,
    masterGain: GainNode,
    startOffset: number,
    noiseGainLevel: number,
    popGainLevel: number,
    pitchStart = 1250,
    pitchEnd = 240
  ): void {
    const start = ctx.currentTime + startOffset;

    // Crisp dry fracture transient (~32ms high-passed burst)
    const dur = 0.034;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 1.8);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, start);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(noiseGainLevel, start);
    nGain.gain.exponentialRampToValueAtTime(0.001, start + dur);

    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(masterGain);

    noise.start(start);
    noise.stop(start + dur + 0.01);

    // Fast 18ms resonant crack impulse
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'triangle';
    popOsc.frequency.setValueAtTime(pitchStart, start);
    popOsc.frequency.exponentialRampToValueAtTime(pitchEnd, start + 0.018);

    popGain.gain.setValueAtTime(popGainLevel, start);
    popGain.gain.exponentialRampToValueAtTime(0.001, start + 0.022);

    popOsc.connect(popGain);
    popGain.connect(masterGain);

    popOsc.start(start);
    popOsc.stop(start + 0.025);
  }

  private playCrystallineNote(
    ctx: AudioContext,
    masterGain: GainNode,
    freq: number,
    startOffset: number,
    duration: number,
    peakGain: number
  ): void {
    const start = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    const env = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, start);
    overtoneGain.gain.setValueAtTime(0.16, start);

    env.gain.setValueAtTime(0.001, start);
    env.gain.linearRampToValueAtTime(peakGain, start + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, start + duration);

    osc.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);
    env.connect(masterGain);

    osc.start(start);
    overtone.start(start);
    osc.stop(start + duration + 0.02);
    overtone.stop(start + duration + 0.02);
  }

  /**
   * Strike 1: High metallic ping (initial hammer tap / contact)
   */
  public playStrike1(): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gainNode = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, now);
    osc1.frequency.exponentialRampToValueAtTime(440, now + 0.08);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(1760, now);
    osc2.frequency.exponentialRampToValueAtTime(880, now + 0.06);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.Q.setValueAtTime(3.5, now);

    gainNode.gain.setValueAtTime(0.28, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.1);
    osc2.stop(now + 0.1);
  }

  /**
   * Strike 2: Mid-range resonant clang with acoustic beating
   */
  public playStrike2(): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const subOsc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(540, now);
    osc1.frequency.exponentialRampToValueAtTime(320, now + 0.15);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(547, now);
    osc2.frequency.exponentialRampToValueAtTime(315, now + 0.15);

    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(220, now);
    subOsc.frequency.exponentialRampToValueAtTime(110, now + 0.12);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, now);

    gainNode.gain.setValueAtTime(0.38, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc1.connect(filter);
    osc2.connect(filter);
    subOsc.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(masterGain);

    osc1.start(now);
    osc2.start(now);
    subOsc.start(now);
    osc1.stop(now + 0.17);
    osc2.stop(now + 0.17);
    subOsc.stop(now + 0.17);
  }

  /**
   * Strike 3: Heavy anvil crunch & low thud (transmutation impact)
   */
  public playStrike3(): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);

    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();

    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(140, now);
    subOsc.frequency.exponentialRampToValueAtTime(38, now + 0.28);

    subGain.gain.setValueAtTime(0.65, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    subOsc.connect(subGain);
    subGain.connect(masterGain);

    const bufferSize = Math.floor(ctx.sampleRate * 0.12);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(800, now);
    noiseFilter.Q.setValueAtTime(2.0, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.45, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);

    subOsc.start(now);
    noiseSource.start(now);
    subOsc.stop(now + 0.32);
    noiseSource.stop(now + 0.13);
  }

  /**
   * Quenching steam hiss (played on reveal)
   */
  public playQuenchSteam(): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.35;
    const masterGain = this.createMasterGain(ctx, now);

    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const whiteNoise = ctx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3200, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + duration);
    filter.Q.setValueAtTime(1.8, now);

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.2, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + duration);

    whiteNoise.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(masterGain);

    whiteNoise.start(now);
    whiteNoise.stop(now + duration + 0.02);
  }

  /**
   * Gacha Pack Top Rip (Step 1 — Magical C-Major):
   * Silky foil "zzzip" tear + subtle sparkle tick + C4->E4->G4 harp whisper tease
   */
  public playPackTopRip(): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);
    const ripDuration = 0.21;

    // 1. Silky serrated foil zipper noise sweep (1500Hz -> 4400Hz)
    const bufferSize = Math.floor(ctx.sampleRate * ripDuration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / ctx.sampleRate;
      const zipperMod = 0.55 + 0.45 * Math.sin(2 * Math.PI * 45 * t);
      data[i] = (Math.random() * 2 - 1) * zipperMod;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1500, now);
    bp.frequency.exponentialRampToValueAtTime(4400, now + ripDuration);
    bp.Q.setValueAtTime(2.4, now);

    const ripGain = ctx.createGain();
    ripGain.gain.setValueAtTime(0.001, now);
    ripGain.gain.linearRampToValueAtTime(0.14, now + 0.025);
    ripGain.gain.setValueAtTime(0.14 * 0.85, now + ripDuration * 0.72);
    ripGain.gain.exponentialRampToValueAtTime(0.001, now + ripDuration);

    noise.connect(bp);
    bp.connect(ripGain);
    ripGain.connect(masterGain);

    noise.start(now);
    noise.stop(now + ripDuration + 0.02);

    // 2. Subtle Step 2/3 teaser: delicate sparkle tick + C4->E4->G4 harp whisper
    this.playFractureSnap(ctx, masterGain, 0.11, 0.06, 0.04, 1700, 480);
    this.playCrystallineNote(ctx, masterGain, 261.63, 0.1, 0.28, 0.12); // C4
    this.playCrystallineNote(ctx, masterGain, 329.63, 0.135, 0.28, 0.13); // E4
    this.playCrystallineNote(ctx, masterGain, 392.0, 0.17, 0.28, 0.065); // Soft G4 whisper
  }

  /**
   * Gacha Pack Strain (Beat 2 Foil Friction -> White Crack & Beat 3 Rarity Color Charge):
   * Step 1: 155ms bandpassed foil stretch/crinkle ramp leading into a crisp 160ms snap + neutral white shimmer.
   * Step 2: Rarity-scaled harmonic charge (common silver shimmer -> epic/wildcard dominant-9th flare).
   */
  public playPackStrain(step: 1 | 2, rarity: RevealRarityLevel = 'common'): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);

    if (step === 1) {
      // 1. Foil friction / stretch crinkle noise ramp (0..155ms)
      const stretchDur = 0.155;
      const bufferSize = Math.floor(ctx.sampleRate * stretchDur);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const t = i / ctx.sampleRate;
        const crinkleMod = 0.52 + 0.48 * Math.sin(2 * Math.PI * 38 * t);
        data[i] = (Math.random() * 2 - 1) * crinkleMod;
      }

      const stretchNoise = ctx.createBufferSource();
      stretchNoise.buffer = noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1200, now);
      bp.frequency.exponentialRampToValueAtTime(2800, now + stretchDur);
      bp.Q.setValueAtTime(3.0, now);

      const stretchGain = ctx.createGain();
      stretchGain.gain.setValueAtTime(0.02, now);
      stretchGain.gain.exponentialRampToValueAtTime(0.095, now + stretchDur);
      stretchGain.gain.exponentialRampToValueAtTime(0.001, now + stretchDur + 0.02);

      stretchNoise.connect(bp);
      bp.connect(stretchGain);
      stretchGain.connect(masterGain);
      stretchNoise.start(now);
      stretchNoise.stop(now + stretchDur + 0.025);

      // 2. Yield snap at 160ms + single clean white glint tick (leaves Beat 3 wide open)
      this.playFractureSnap(ctx, masterGain, 0.16, 0.11, 0.065, 1650, 420);
      this.playCrystallineNote(ctx, masterGain, 523.25, 0.165, 0.14, 0.065); // C5 glint
      return;
    }

    if (rarity === 'common') {
      this.playFractureSnap(ctx, masterGain, 0, 0.075, 0.045, 1550, 420);
      this.playCrystallineNote(ctx, masterGain, 329.63, 0.02, 0.24, 0.09); // E4
      this.playCrystallineNote(ctx, masterGain, 392.0, 0.06, 0.24, 0.09); // G4
      this.playCrystallineNote(ctx, masterGain, 523.25, 0.11, 0.28, 0.095); // C5
      return;
    }

    if (rarity === 'epic' || rarity === 'wildcard') {
      // Clamped containment heartbeat pulses + 220ms inward suction whoosh into dominant-9th flare
      this.playFractureSnap(ctx, masterGain, 0, 0.08, 0.05, 1700, 500);
      this.playSuctionWhoosh(ctx, masterGain, 0.22, 0.145);

      const bed1 = ctx.createOscillator();
      const bed2 = ctx.createOscillator();
      const bedGain = ctx.createGain();
      bed1.type = 'sine';
      bed1.frequency.setValueAtTime(196.0, now); // G3
      bed2.type = 'sine';
      bed2.frequency.setValueAtTime(293.66, now); // D4

      // 3 pressurized pulse swells over 0..540ms
      bedGain.gain.setValueAtTime(0.001, now);
      bedGain.gain.linearRampToValueAtTime(0.085, now + 0.06);
      bedGain.gain.linearRampToValueAtTime(0.03, now + 0.15);
      bedGain.gain.linearRampToValueAtTime(0.11, now + 0.24);
      bedGain.gain.linearRampToValueAtTime(0.04, now + 0.34);
      bedGain.gain.linearRampToValueAtTime(0.135, now + 0.44);
      bedGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

      bed1.connect(bedGain);
      bed2.connect(bedGain);
      bedGain.connect(masterGain);
      bed1.start(now);
      bed2.start(now);
      bed1.stop(now + 0.58);
      bed2.stop(now + 0.58);

      const tensionNotes =
        rarity === 'wildcard'
          ? [392.0, 493.88, 587.33, 880.0, 783.99] // G4 -> B4 -> D5 -> A5 -> G5
          : [392.0, 493.88, 587.33, 739.99, 783.99]; // G4 -> B4 -> D5 -> F#5 -> G5
      tensionNotes.forEach((freq, idx) => {
        this.playCrystallineNote(ctx, masterGain, freq, 0.085 + idx * 0.045, 0.44, 0.135);
      });
      return;
    }

    // Uncommon / Rare: inward suction + 2-pulse G3 harmonic bed + crisp dominant V strum
    this.playFractureSnap(ctx, masterGain, 0, 0.1, 0.06, 1500, 380);
    this.playSuctionWhoosh(ctx, masterGain, 0.22, 0.095);

    const bed = ctx.createOscillator();
    const bedGain = ctx.createGain();
    bed.type = 'sine';
    bed.frequency.setValueAtTime(196.0, now);
    bedGain.gain.setValueAtTime(0.001, now);
    bedGain.gain.linearRampToValueAtTime(0.075, now + 0.05);
    bedGain.gain.linearRampToValueAtTime(0.025, now + 0.16);
    bedGain.gain.linearRampToValueAtTime(0.105, now + 0.28);
    bedGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    bed.connect(bedGain);
    bedGain.connect(masterGain);
    bed.start(now);
    bed.stop(now + 0.46);

    [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      this.playCrystallineNote(ctx, masterGain, freq, 0.03 + idx * 0.04, 0.38, 0.125);
    });
  }

  /**
   * Gacha Pack Breach (Beat 3): crisp foil tear + C-root sub-thump + rarity-scaled C-Major resolution
   */
  public playPackBreach(rarity: RevealRarityLevel = 'common'): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);
    const isHighHit = rarity === 'epic' || rarity === 'wildcard';
    const isCommon = rarity === 'common';

    // 1. Crisp foil tear burst (95ms)
    const tearDuration = 0.095;
    const bufferSize = Math.floor(ctx.sampleRate * tearDuration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const tearNoise = ctx.createBufferSource();
    tearNoise.buffer = noiseBuffer;

    const tearFilter = ctx.createBiquadFilter();
    tearFilter.type = 'bandpass';
    tearFilter.frequency.setValueAtTime(isHighHit ? 2400 : 2800, now);
    tearFilter.frequency.exponentialRampToValueAtTime(5200, now + tearDuration);
    tearFilter.Q.setValueAtTime(1.2, now);

    const tearGain = ctx.createGain();
    tearGain.gain.setValueAtTime(isCommon ? 0.18 : isHighHit ? 0.32 : 0.25, now);
    tearGain.gain.exponentialRampToValueAtTime(0.001, now + tearDuration);

    tearNoise.connect(tearFilter);
    tearFilter.connect(tearGain);
    tearGain.connect(masterGain);
    tearNoise.start(now);
    tearNoise.stop(now + tearDuration + 0.01);

    // 2. Tuned C-root sub-thump punch (C3 -> C2)
    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(130.81, now); // C3
    thumpOsc.frequency.exponentialRampToValueAtTime(65.41, now + (isHighHit ? 0.22 : 0.15)); // C2

    thumpGain.gain.setValueAtTime(isCommon ? 0.2 : isHighHit ? 0.42 : 0.3, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + (isHighHit ? 0.24 : 0.16));

    thumpOsc.connect(thumpGain);
    thumpGain.connect(masterGain);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.26);

    // 3. Radiant C-Major burst arpeggio scaled by best rarity pulled
    const notes = isCommon
      ? [523.25, 659.25, 783.99]
      : isHighHit
        ? [523.25, 659.25, 783.99, 987.77, 1046.5]
        : [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const start = now + 0.025 + idx * (isHighHit ? 0.044 : 0.052);
      const isLast = idx === notes.length - 1;
      const noteDuration = isLast ? (isHighHit ? 0.48 : 0.34) : 0.24;
      const noteGain = isCommon ? 0.11 : isHighHit ? (isLast ? 0.22 : 0.16) : isLast ? 0.18 : 0.135;

      const bell = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const bellGain = ctx.createGain();

      bell.type = 'sine';
      bell.frequency.setValueAtTime(freq, start);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 2, start);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(isHighHit ? 0.065 : 0.04, start);
      overtoneGain.gain.exponentialRampToValueAtTime(0.001, start + noteDuration * 0.6);

      bellGain.gain.setValueAtTime(0.001, start);
      bellGain.gain.linearRampToValueAtTime(noteGain, start + 0.012);
      bellGain.gain.exponentialRampToValueAtTime(0.001, start + noteDuration);

      bell.connect(bellGain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(bellGain);
      bellGain.connect(masterGain);

      bell.start(start);
      overtone.start(start);
      bell.stop(start + noteDuration + 0.02);
      overtone.stop(start + noteDuration + 0.02);
    });
  }

  private playSuctionWhoosh(
    ctx: AudioContext,
    masterGain: GainNode,
    duration: number,
    peakGain: number
  ): void {
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(280, now);
    lp.frequency.exponentialRampToValueAtTime(1900, now + duration * 0.88);
    lp.Q.setValueAtTime(2.2, now);

    const whooshGain = ctx.createGain();
    whooshGain.gain.setValueAtTime(0.002, now);
    whooshGain.gain.exponentialRampToValueAtTime(peakGain, now + 0.19);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(lp);
    lp.connect(whooshGain);
    whooshGain.connect(masterGain);

    noise.start(now);
    noise.stop(now + duration + 0.02);
  }

  /**
   * Subtle 170ms rising crystalline shimmer played right before a Rare/Epic/Wildcard flip
   */
  public playCardTease(rarity: RevealRarityLevel = 'rare'): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);
    const duration = 0.17;
    const startFreq = rarity === 'wildcard' ? 783.99 : 659.25;
    const endFreq = rarity === 'wildcard' ? 1174.66 : 987.77;

    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    const env = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(startFreq * 2, now);
    overtone.frequency.exponentialRampToValueAtTime(endFreq * 2, now + duration);

    overtoneGain.gain.setValueAtTime(0.28, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.01, now + duration);

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.055, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);
    env.connect(masterGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration + 0.02);
    overtone.stop(now + duration + 0.02);
  }

  /**
   * Rarity-scaled ascending chime per revealed badge (C5 -> D5 -> E5 -> G5 -> C6),
   * keeping batch throttling intact and giving high-tier hits a rich celebratory chord.
   */
  public playCardFlip(
    isBatch = false,
    flipIndex = 0,
    rarity: RevealRarityLevel = 'common'
  ): void {
    if (this.isMuted || this.volume <= 0) return;
    const ctx = this.getContext();
    if (!ctx) return;

    if (isBatch) {
      const nowMs = performance.now();
      if (nowMs - this.lastCommonFlipMs < 110) {
        return;
      }
      this.lastCommonFlipMs = nowMs;
    }

    const now = ctx.currentTime;
    const masterGain = this.createMasterGain(ctx, now);
    const batchScale = isBatch ? Math.max(0.28, 0.55 - flipIndex * 0.025) : 1.0;

    // Resolved 5-note octave-home melody: C5 -> D5 -> E5 -> G5 -> C6
    const REVEAL_SCALE_HZ = [523.25, 587.33, 659.25, 783.99, 1046.5] as const;
    const BATCH_PLATEAU_HZ = [659.25, 783.99, 1046.5] as const;
    const baseFreq =
      flipIndex < 5
        ? REVEAL_SCALE_HZ[flipIndex]
        : BATCH_PLATEAU_HZ[(flipIndex - 5) % BATCH_PLATEAU_HZ.length];

    if (isBatch) {
      this.playCrystallineNote(ctx, masterGain, baseFreq, 0, 0.17, 0.105 * batchScale);
      return;
    }

    if (rarity === 'epic' || rarity === 'wildcard') {
      // Celebratory major-9th sparkle chord + warm C3 sub swell
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(130.81, now); // C3
      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.linearRampToValueAtTime(0.14, now + 0.02);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      subOsc.connect(subGain);
      subGain.connect(masterGain);
      subOsc.start(now);
      subOsc.stop(now + 0.38);

      const chordFreqs =
        rarity === 'wildcard'
          ? [523.25, 659.25, 783.99, 1174.66] // C5 E5 G5 D6
          : [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
      chordFreqs.forEach((freq, idx) => {
        this.playCrystallineNote(ctx, masterGain, freq, idx * 0.028, 0.42, 0.135);
      });
      return;
    }

    if (rarity === 'uncommon' || rarity === 'rare') {
      this.playCrystallineNote(ctx, masterGain, baseFreq, 0, 0.24, 0.125);
      this.playCrystallineNote(ctx, masterGain, baseFreq * 1.5, 0.018, 0.2, 0.045);
      return;
    }

    // T5 Common: light, crisp ascending tick
    this.playCrystallineNote(ctx, masterGain, baseFreq, 0, 0.14, 0.08);
  }
}

export const forgeAudio = new ForgeAudioSynthesizer();

// Convenience bridges for DevPanel
export const setMasterVolume = (vol: number) => forgeAudio.setVolume(vol);
export const getMasterVolume = () => forgeAudio.getVolume();
export const setAudioMuted = (muted: boolean) => forgeAudio.setMuted(muted);
export const getAudioMuted = () => forgeAudio.getMuted();