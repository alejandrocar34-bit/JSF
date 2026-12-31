/**
 * Procedural Web Audio synthesizer for F-35B Pratt & Whitney F135 engine,
 * shaft-driven LiftFan hover resonance, afterburner roar, and cockpit alerts.
 * Zero external audio files.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private turbineOsc: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;
  private liftFanOsc: OscillatorNode | null = null;
  private liftFanGain: GainNode | null = null;
  private roarGain: GainNode | null = null;
  private roarFilter: BiquadFilterNode | null = null;
  private abGain: GainNode | null = null;
  private abFilter: BiquadFilterNode | null = null;
  private initialized = false;
  private muted = true;
  private lastAlertTime = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : 0.28;
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      // White noise buffer for jet exhaust roar and afterburner
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      // Main jet exhaust rumble
      const roarSource = ctx.createBufferSource();
      roarSource.buffer = noiseBuffer;
      roarSource.loop = true;

      const roarFilter = ctx.createBiquadFilter();
      roarFilter.type = 'lowpass';
      roarFilter.frequency.value = 260;
      roarFilter.Q.value = 0.8;

      const roarGain = ctx.createGain();
      roarGain.gain.value = 0.08;

      roarSource.connect(roarFilter);
      roarFilter.connect(roarGain);
      roarGain.connect(masterGain);
      roarSource.start();
      this.roarFilter = roarFilter;
      this.roarGain = roarGain;

      // Afterburner harsh crackle layer
      const abSource = ctx.createBufferSource();
      abSource.buffer = noiseBuffer;
      abSource.loop = true;

      const abFilter = ctx.createBiquadFilter();
      abFilter.type = 'bandpass';
      abFilter.frequency.value = 180;
      abFilter.Q.value = 0.6;

      const abGain = ctx.createGain();
      abGain.gain.value = 0;

      abSource.connect(abFilter);
      abFilter.connect(abGain);
      abGain.connect(masterGain);
      abSource.start();
      this.abFilter = abFilter;
      this.abGain = abGain;

      // High-pitch F135 turbine whine
      const turbineOsc = ctx.createOscillator();
      turbineOsc.type = 'triangle';
      turbineOsc.frequency.value = 320;

      const turbineFilter = ctx.createBiquadFilter();
      turbineFilter.type = 'bandpass';
      turbineFilter.frequency.value = 600;
      turbineFilter.Q.value = 2.2;

      const turbineGain = ctx.createGain();
      turbineGain.gain.value = 0.025;

      turbineOsc.connect(turbineFilter);
      turbineFilter.connect(turbineGain);
      turbineGain.connect(masterGain);
      turbineOsc.start();
      this.turbineOsc = turbineOsc;
      this.turbineGain = turbineGain;

      // STOVL Shaft-Driven LiftFan low harmonic hum
      const liftFanOsc = ctx.createOscillator();
      liftFanOsc.type = 'sawtooth';
      liftFanOsc.frequency.value = 88;

      const liftFilter = ctx.createBiquadFilter();
      liftFilter.type = 'lowpass';
      liftFilter.frequency.value = 220;
      liftFilter.Q.value = 1.6;

      const liftFanGain = ctx.createGain();
      liftFanGain.gain.value = 0;

      liftFanOsc.connect(liftFilter);
      liftFilter.connect(liftFanGain);
      liftFanGain.connect(masterGain);
      liftFanOsc.start();
      this.liftFanOsc = liftFanOsc;
      this.liftFanGain = liftFanGain;

      this.initialized = true;
    } catch {
      // AudioContext blocked or unsupported
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted) {
      this.unlock();
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, now, 0.08);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public update(rpmPct: number, liftFanPct: number, afterburner: boolean, airspeedKts: number): void {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const rpmNorm = Math.max(0, Math.min(1.1, rpmPct / 100));
    const fanNorm = Math.max(0, Math.min(1, liftFanPct / 100));
    const spdNorm = Math.max(0, Math.min(1, airspeedKts / 550));

    if (this.turbineOsc && this.turbineGain) {
      this.turbineOsc.frequency.setTargetAtTime(240 + rpmNorm * 680 + spdNorm * 140, now, 0.12);
      this.turbineGain.gain.setTargetAtTime(0.015 + rpmNorm * 0.045, now, 0.1);
    }

    if (this.roarFilter && this.roarGain) {
      this.roarFilter.frequency.setTargetAtTime(160 + rpmNorm * 620 + spdNorm * 450, now, 0.12);
      this.roarGain.gain.setTargetAtTime(0.06 + rpmNorm * 0.28 + fanNorm * 0.16, now, 0.1);
    }

    if (this.liftFanOsc && this.liftFanGain) {
      this.liftFanOsc.frequency.setTargetAtTime(72 + fanNorm * 58, now, 0.1);
      this.liftFanGain.gain.setTargetAtTime(fanNorm * 0.14, now, 0.12);
    }

    if (this.abFilter && this.abGain) {
      this.abFilter.frequency.setTargetAtTime(140 + spdNorm * 220, now, 0.08);
      this.abGain.gain.setTargetAtTime(afterburner ? 0.32 : 0, now, 0.09);
    }
  }

  public playTone(
    type: 'click' | 'gear' | 'mode' | 'warning' | 'touchdown' | 'missile' | 'bomb' | 'gun' | 'empty' | 'chaff' | 'lock' | 'explosion' | 'bingo' | 'dump'
  ): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (type === 'warning') {
      if (now - this.lastAlertTime < 1.8) return;
      this.lastAlertTime = now;
    }

    if (type === 'missile') {
      // Crisp supersonic whoosh + ignition thump
      const bufSize = Math.floor(this.ctx.sampleRate * 0.55);
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) ch[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1600, now);
      filt.frequency.exponentialRampToValueAtTime(340, now + 0.52);
      filt.Q.value = 0.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.36, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.55);
      return;
    }

    if (type === 'bomb') {
      // Heavy rack release clunk + short whistle
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.22);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);
      return;
    }

    if (type === 'gun') {
      // Punchy 25mm GAU-22/A 4-barrel Gatling rotary cannon (~55 rounds/sec)
      const dur = 0.34;
      const sr = this.ctx.sampleRate;
      const bufSize = Math.floor(sr * dur);
      const buf = this.ctx.createBuffer(1, bufSize, sr);
      const ch = buf.getChannelData(0);
      const rateHz = 55;
      for (let i = 0; i < bufSize; i++) {
        const t = i / sr;
        const phase = (t * rateHz) % 1;
        // Sharp percussive muzzle crack envelope per round
        const roundEnv = phase < 0.14 ? phase / 0.14 : Math.exp(-(phase - 0.14) * 7.5);
        const body = Math.sin(t * 105 * Math.PI * 2) * 0.48;
        const noise = (Math.random() * 2 - 1) * 0.85;
        ch[i] = Math.max(-1, Math.min(1, (noise + body) * roundEnv));
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(1150, now);
      lowpass.frequency.exponentialRampToValueAtTime(520, now + dur);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.38, now + 0.015);
      g.gain.setValueAtTime(0.36, now + dur - 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);

      // Sub bass fuselage thump
      const sub = this.ctx.createOscillator();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(68, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + dur);
      const subFilt = this.ctx.createBiquadFilter();
      subFilt.type = 'lowpass';
      subFilt.frequency.value = 160;
      const subGain = this.ctx.createGain();
      subGain.gain.setValueAtTime(0.18, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(lowpass);
      lowpass.connect(g);
      g.connect(this.masterGain);
      sub.connect(subFilt);
      subFilt.connect(subGain);
      subGain.connect(this.masterGain);

      src.start(now);
      src.stop(now + dur + 0.01);
      sub.start(now);
      sub.stop(now + dur + 0.01);
      return;
    }

    if (type === 'empty') {
      // Metallic dry-fire breech click + faint low exhausted tone
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.06);

      const buzz = this.ctx.createOscillator();
      const buzzGain = this.ctx.createGain();
      buzz.type = 'sawtooth';
      buzz.frequency.setValueAtTime(165, now + 0.05);
      buzz.frequency.setValueAtTime(125, now + 0.13);
      buzzGain.gain.setValueAtTime(0.001, now);
      buzzGain.gain.setValueAtTime(0.12, now + 0.05);
      buzzGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      buzz.connect(buzzGain);
      buzzGain.connect(this.masterGain);
      buzz.start(now + 0.045);
      buzz.stop(now + 0.25);
      return;
    }

    if (type === 'chaff') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1450, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.08);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (type === 'lock') {
      // Crisp double-chirp targeting pod lock confirmation
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1040, now);
      osc.frequency.setValueAtTime(1480, now + 0.06);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.setValueAtTime(0.06, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.19);
      return;
    }

    if (type === 'explosion') {
      // Deep sub-bass concussion thump + roaring low-passed blast rumble
      const boomOsc = this.ctx.createOscillator();
      const boomGain = this.ctx.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(115, now);
      boomOsc.frequency.exponentialRampToValueAtTime(24, now + 0.9);
      boomGain.gain.setValueAtTime(0.55, now);
      boomGain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
      boomOsc.connect(boomGain);
      boomGain.connect(this.masterGain);
      boomOsc.start(now);
      boomOsc.stop(now + 1.15);

      const bufSize = Math.floor(this.ctx.sampleRate * 2.2);
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) ch[i] = Math.random() * 2 - 1;
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(920, now);
      filt.frequency.exponentialRampToValueAtTime(110, now + 2.0);
      filt.Q.value = 0.7;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.02, now);
      ng.gain.linearRampToValueAtTime(0.62, now + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 2.15);
      noise.connect(filt);
      filt.connect(ng);
      ng.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 2.2);
      return;
    }

    if (type === 'dump') {
      // Soft high-pressure fuel purge rush pulse
      const dur = 0.26;
      const bufSize = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) ch[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1200, now);
      filt.Q.value = 1.1;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.085, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + dur + 0.01);
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.masterGain);

    if (type === 'click') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1100, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (type === 'gear') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.18);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (type === 'mode') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.setValueAtTime(880, now + 0.07);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (type === 'warning') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.setValueAtTime(740, now + 0.12);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.29);
    } else if (type === 'touchdown') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.18);
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (type === 'bingo') {
      // Classic military Bingo Fuel / Master Caution alternating chime
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(620, now + 0.16);
      osc.frequency.setValueAtTime(880, now + 0.32);
      osc.frequency.setValueAtTime(620, now + 0.48);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.setValueAtTime(0.14, now + 0.56);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      osc.start(now);
      osc.stop(now + 0.7);
    }
  }

  public speakAlert(text: string): void {
    if (this.muted) return;
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      const voices = synth.getVoices?.() ?? [];
      const enVoice = voices.find((v) => v.lang?.toLowerCase().startsWith('en'));
      if (enVoice) utter.voice = enVoice;
      utter.rate = 1.02;
      utter.pitch = 0.96;
      utter.volume = 0.95;
      synth.speak(utter);
    } catch {
      // Ignore if speech synthesis is unavailable in browser
    }
  }

  public dispose(): void {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
