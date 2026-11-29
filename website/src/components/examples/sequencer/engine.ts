// The sequencer's sound and visuals: a Web Audio drum machine and bass synth. This module is the
// heavy part, so the data-sequencer plugin (plugin.ts) loads it with import() only when a sequencer
// comes near the screen or someone reaches for it; pages without one never download it.
//
// The engine owns no state: every sixteenth it reads `patterns`, `chain`, `kit`, `mix`, `bpm`, `swing`
// and `pad` from the store, and as each step is heard it writes back `step`, `bar`, `pos` (the bar of
// the song), `cur` and `edit` (the pattern playing, which the grid shows).
//
// It also draws, inside the element it is given: an oscilloscope in `canvas[data-scope]`, a spectrum
// in `canvas[data-spectrum]`, the output's loudness as a `--level` CSS variable (0–1) on the root,
// and a flash on `[data-lamp="kick"]`, `[data-glow~="kick"]` and `[data-hit="kick-3"]` as they play.
//
// Everything is synthesised, nothing is sampled: a sine kick with a pitch sweep, a noise snare,
// 808-style metallic hats, a drawbar organ, a gliding sine sub and a pad, through a shared reverb, a
// tempo-synced delay, a sidechain duck keyed by the kick, and a compressor, saturator and limiter.
import type { Store } from 'sigmx';
import { DRUMS, decode, type Kit, n, plain, type Steps, TRACKS, type Track } from './shared';

type Pattern = Record<string, Steps>;
type Chord = Kit['prog'][number];
interface Voice {
  osc: OscillatorNode[];
  amp: GainNode;
  end: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
/** How loud a ghost note is on each track; a hit is 0.85, an accent 1. */
const GHOST: Record<string, number> = { kick: 0.55, snare: 0.24, hat: 0.42, open: 0.5, stab: 0.5 };
const LOOKAHEAD = 0.12;

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/**
 * A chord's notes folded into one register, low to high, so a progression moves by small steps
 * (voice-leading) instead of jumping with every root.
 */
const voicing = (root: number, notes: number[], low: number, high = low + 19) =>
  [
    ...new Set(
      notes.map((note) => {
        let m = root + note;
        while (m < low) m += 12;
        while (m > high) m -= 12;
        return m;
      }),
    ),
  ].sort((a, b) => a - b);
/** A soft-clipping curve: `drive` 1 is nearly clean, 3 is warm and loud. */
const saturator = (drive: number) => {
  const c = new Float32Array(1024);
  for (let i = 0; i < c.length; i++) {
    const x = (i / (c.length - 1)) * 2 - 1;
    c[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return c;
};

export class Engine {
  master: GainNode;
  analyser: AnalyserNode;
  /** The bass, the pad and the organ go through here, so the kick can push them down. */
  duck: GainNode;
  drums: GainNode;
  strips = {} as Record<Track, { gain: GainNode; pan: StereoPannerNode }>;
  reverb: GainNode;
  delay: DelayNode;
  delaySend: GainNode;
  noise: AudioBuffer;
  bassVoice?: Voice;
  padVoices: Voice[] = [];
  openHat?: GainNode;
  timer = 0;
  frame = 0;
  index = 0;
  bar = 0;
  next = 0;
  level = 0;
  peaks = new Float32Array(0);
  queue: { step: number; bar: number; at: number; hit: string[] }[] = [];

  constructor(
    readonly store: Store,
    readonly root: HTMLElement | null,
    readonly ac: AudioContext,
  ) {
    // Master: glue compressor → saturator → limiter → output, plus an analyser for the visuals.
    const glue = new DynamicsCompressorNode(ac, { threshold: -12, knee: 8, ratio: 2.5, attack: 0.01, release: 0.18 });
    const clip = new WaveShaperNode(ac, { curve: saturator(1.75), oversample: '2x' });
    const limit = new DynamicsCompressorNode(ac, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.08 });
    // After the limiter, whose ceiling sits near −4.4 dBFS: this peaks around −1.2 dBFS.
    this.master = new GainNode(ac, { gain: 0.92 });
    this.analyser = new AnalyserNode(ac, {
      fftSize: 2048,
      smoothingTimeConstant: 0.78,
      minDecibels: -90,
      maxDecibels: -2,
    });
    glue.connect(clip).connect(limit).connect(this.master).connect(ac.destination);
    this.master.connect(this.analyser);

    this.drums = new GainNode(ac);
    this.drums.connect(glue);
    this.duck = new GainNode(ac);
    this.duck.connect(glue);
    for (const t of TRACKS) {
      const gain = new GainNode(ac, { gain: 0.8 });
      const pan = new StereoPannerNode(ac);
      gain.connect(pan).connect(t === 'bass' || t === 'stab' ? this.duck : this.drums);
      this.strips[t] = { gain, pan };
    }

    // Reverb: a convolver over a generated stereo tail, high-passed so it never muddies the low end.
    this.reverb = new GainNode(ac);
    const conv = new ConvolverNode(ac, { buffer: this.tail(2.6) });
    const verbHp = new BiquadFilterNode(ac, { type: 'highpass', frequency: 280 });
    const verbLp = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 7000 });
    this.reverb.connect(conv).connect(verbHp).connect(verbLp).connect(glue);

    // A dotted-eighth delay with a filtered feedback loop.
    this.delaySend = new GainNode(ac);
    this.delay = new DelayNode(ac, { maxDelayTime: 2, delayTime: 0.3 });
    const fb = new GainNode(ac, { gain: 0.42 });
    const dHp = new BiquadFilterNode(ac, { type: 'highpass', frequency: 400 });
    const dLp = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 2600 });
    const dOut = new GainNode(ac, { gain: 0.55 });
    this.delaySend.connect(this.delay).connect(dHp).connect(dLp).connect(fb).connect(this.delay);
    dLp.connect(dOut).connect(glue);
    dOut.connect(this.reverb);

    this.noise = new AudioBuffer({ length: ac.sampleRate * 2, sampleRate: ac.sampleRate, numberOfChannels: 1 });
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.settle(0, 0);
  }

  /** A decaying stereo noise burst, the impulse response of a plain, smooth room. */
  tail(seconds: number) {
    const rate = this.ac.sampleRate;
    const buf = new AudioBuffer({ length: rate * seconds, sampleRate: rate, numberOfChannels: 2 });
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2;
    }
    return buf;
  }

  read<T>(path: string, fallback: T): T {
    return plain(this.store.get(path)) ?? fallback;
  }
  get kit(): Kit {
    return this.read('kit', null as unknown as Kit);
  }
  get stepTime() {
    return 60 / Math.min(220, Math.max(60, n(this.store.get('bpm'), 166))) / 4;
  }

  /** Brings the channel levels, pans and delay to their signals' values, over `glide` seconds. */
  settle(t: number, glide = 0.03) {
    const set = (p: AudioParam, v: number) => (glide ? p.setTargetAtTime(v, t, glide) : p.setValueAtTime(v, t));
    const mix = this.read<Record<string, { level?: number; pan?: number }>>('mix', {});
    for (const tr of TRACKS) {
      // Squared for a natural taper; scaled so a full mix leaves the limiter room for transients.
      set(this.strips[tr].gain.gain, n(mix[tr]?.level, 0.8) ** 2 * 0.7);
      set(this.strips[tr].pan.pan, Math.max(-1, Math.min(1, n(mix[tr]?.pan, 0))));
    }
    set(this.delay.delayTime, this.stepTime * 3);
    if (this.kit) set(this.delaySend.gain, this.kit.space.delay);
  }

  // ——— transport ———

  start() {
    this.ac.resume();
    this.index = 0;
    this.bar = 0;
    this.next = this.ac.currentTime + 0.05;
    this.queue = [];
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.schedule();
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.draw);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    const t = this.ac.currentTime;
    if (this.bassVoice) this.release(this.bassVoice, t, 0.05);
    for (const v of this.padVoices) this.release(v, t, 0.4);
    this.padVoices = [];
    this.bassVoice = undefined;
    this.queue = [];
    this.store.set('step', -1);
    this.store.set('pos', -1);
  }

  close() {
    this.stop();
    cancelAnimationFrame(this.frame);
    this.ac.close();
  }

  /** Which pattern a bar of the song plays. */
  patternFor(bar: number) {
    const chain = (this.read<string[]>('chain', []) ?? []).filter(Boolean);
    return chain.length ? chain[bar % chain.length] : String(this.store.get('edit') ?? 'A');
  }

  schedule() {
    const kit = this.kit;
    if (!kit) return;
    const dur = this.stepTime;
    const t = this.ac.currentTime;
    this.settle(t);
    // A tab that slept: skip ahead instead of firing every note it missed at once.
    if (this.next < t - 0.2) this.next = t + 0.02;
    while (this.next < t + LOOKAHEAD) {
      const swing = n(this.store.get('swing'), 0);
      const at = this.next + (this.index % 2 ? swing * dur : 0);
      const hit = this.play(this.index, this.bar, at, dur, kit);
      this.queue.push({ step: this.index, bar: this.bar, at, hit });
      this.next += dur;
      this.index = (this.index + 1) % 16;
      if (this.index === 0) this.bar++;
    }
  }

  // ——— visuals ———

  /** Moves the playhead as each step is heard, flashes what played, and draws. */
  draw = () => {
    const now = this.ac.currentTime - (this.ac.outputLatency || 0);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last: (typeof this.queue)[number] | undefined;
    while (this.queue.length && this.queue[0].at <= now) {
      last = this.queue.shift();
      if (!still && last) this.flash(last.step, last.hit);
    }
    if (last && this.timer) {
      const s = this.store;
      const chain = (this.read<string[]>('chain', []) ?? []).filter(Boolean);
      const cur = this.patternFor(last.bar);
      s.set('step', last.step);
      s.set('bar', last.bar);
      s.set('pos', chain.length ? last.bar % chain.length : -1);
      s.set('cur', cur);
      // The grid shows the pattern that is playing.
      if (last.step === 0) s.set('edit', cur);
    }
    this.paint();
    if (this.timer || this.ac.currentTime < this.next + 2) this.frame = requestAnimationFrame(this.draw);
  };

  /** Lights a step's track lamp, its cell, and anything set to glow with it. */
  flash(step: number, tracks: string[]) {
    const root = this.root;
    if (!root) return;
    for (const t of tracks) {
      root.querySelector(`[data-lamp="${t}"]`)?.animate(
        [
          { transform: 'scale(1.9)', filter: 'brightness(1.6)' },
          { transform: 'none', filter: 'none' },
        ],
        {
          duration: 220,
          easing: 'ease-out',
        },
      );
      root.querySelector(`[data-hit="${t}-${step}"]`)?.animate(
        [
          { transform: 'scale(1.12)', filter: 'brightness(1.7)' },
          { transform: 'none', filter: 'none' },
        ],
        {
          duration: 260,
          easing: 'cubic-bezier(.2,.8,.3,1)',
        },
      );
      for (const g of root.querySelectorAll(`[data-glow~="${t}"]`))
        g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: t === 'kick' ? 420 : 260, easing: 'ease-out' });
    }
  }

  /** Draws the scope and the spectrum, and sets `--level` on the root. */
  paint() {
    const wave = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const x of wave) sum += x * x;
    // Loudness for CSS, on a decibel scale (−22 dB is 0, −4 dB is 1), quick to rise and slow to fall.
    const db = 10 * Math.log10(sum / wave.length + 1e-9);
    const target = Math.min(1, Math.max(0, (db + 22) / 18));
    this.level += (target - this.level) * (target > this.level ? 0.5 : 0.08);
    this.root?.style.setProperty('--level', this.level.toFixed(3));
    this.scope(wave);
    this.spectrum();
  }

  /** Fits a canvas to its box at the device's pixel ratio and clears it; returns its context and size. */
  canvas(selector: string) {
    const c = this.root?.querySelector<HTMLCanvasElement>(selector);
    if (!c) return;
    const w = Math.round(c.clientWidth * devicePixelRatio);
    const h = Math.round(c.clientHeight * devicePixelRatio);
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    const g = c.getContext('2d');
    if (!g || !w || !h) return;
    g.clearRect(0, 0, w, h);
    return { g, w, h, css: getComputedStyle(c) };
  }

  /** The waveform: a glowing line that starts on a rising zero crossing, so it holds still. */
  scope(wave: Float32Array) {
    const it = this.canvas('canvas[data-scope]');
    if (!it) return;
    const { g, w, h, css } = it;
    let s = 0;
    while (s < wave.length / 2 && !(wave[s] <= 0 && wave[s + 1] > 0)) s++;
    const len = wave.length / 2;
    g.beginPath();
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * w;
      const y = h / 2 - wave[s + i] * h * 0.42;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.lineJoin = 'round';
    g.strokeStyle = css.color;
    g.shadowColor = css.color;
    g.shadowBlur = 14 * devicePixelRatio;
    g.lineWidth = 2 * devicePixelRatio;
    g.stroke();
    g.shadowBlur = 0;
    g.lineWidth = 0.75 * devicePixelRatio;
    g.strokeStyle = 'rgb(255 255 255 / .7)';
    g.stroke();
  }

  /**
   * The spectrum: log-spaced bars from 30 Hz to 14 kHz with falling peak caps, coloured from the
   * canvas's `--from` (bottom) to `--to` (top), caps in `--cap`.
   */
  spectrum() {
    const it = this.canvas('canvas[data-spectrum]');
    if (!it) return;
    const { g, w, h, css } = it;
    const bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(bins);
    const count = 48;
    const hzPerBin = this.ac.sampleRate / 2 / bins.length;
    if (this.peaks.length !== count) this.peaks = new Float32Array(count);
    const gap = 2 * devicePixelRatio;
    const bw = (w - gap * (count - 1)) / count;
    const fill = g.createLinearGradient(0, h, 0, 0);
    fill.addColorStop(0, css.getPropertyValue('--from').trim() || css.color);
    fill.addColorStop(1, css.getPropertyValue('--to').trim() || css.color);
    for (let i = 0; i < count; i++) {
      const lo = 30 * (14000 / 30) ** (i / count);
      const hi = 30 * (14000 / 30) ** ((i + 1) / count);
      let v = 0;
      for (let b = Math.floor(lo / hzPerBin); b <= Math.ceil(hi / hzPerBin); b++) v = Math.max(v, bins[b] ?? 0);
      const value = (v / 255) ** 1.6;
      this.peaks[i] = Math.max(value, this.peaks[i] - 0.012);
      const x = i * (bw + gap);
      const bh = Math.max(gap, value * h);
      g.fillStyle = fill;
      g.globalAlpha = 0.9;
      g.beginPath();
      g.roundRect(x, h - bh, bw, bh, Math.min(bw / 2, 3 * devicePixelRatio));
      g.fill();
      g.globalAlpha = 1;
      g.fillStyle = css.getPropertyValue('--cap').trim() || '#fff';
      g.fillRect(x, h - this.peaks[i] * h - gap, bw, gap);
    }
  }

  // ——— one step ———

  /** Schedules everything step `step` of the bar plays at time `t`; returns the tracks that sound. */
  play(step: number, bar: number, t: number, dur: number, kit: Kit) {
    const pattern = this.read<Pattern>(`patterns.${this.patternFor(bar)}`, {});
    const chord = kit.prog[bar % kit.prog.length] ?? kit.prog[0];
    const heard: string[] = [];

    if (step === 0) this.pad(t, dur * 16, kit, chord);
    for (const tr of DRUMS) {
      const raw = pattern[tr]?.[step] ?? 0;
      if (!raw) continue;
      const { level, hits, chance } = decode(raw);
      if (!level || Math.random() >= chance) continue;
      const base = level === 1 ? GHOST[tr] : level === 3 ? 1 : 0.85;
      for (let h = 0; h < hits; h++) {
        // A roll's hits are spread evenly through the step and swell towards the next one.
        const v = hits > 1 ? base * (0.6 + (0.4 * (h + 1)) / hits) : base;
        this.trigger(tr, t + (h * dur) / hits, v, level === 3, kit, chord);
      }
      heard.push(tr);
    }
    const bass = pattern.bass?.[step];
    if (typeof bass === 'number') {
      this.bass(t, this.note(kit, chord.shift, bass), dur * kit.bass.gate);
      heard.push('bass');
    }
    return heard;
  }

  trigger(tr: Track, t: number, v: number, accent: boolean, kit: Kit, chord: Chord) {
    if (tr === 'kick') this.kick(t, v, accent, kit);
    else if (tr === 'snare') this.snare(t, v, accent, kit);
    else if (tr === 'hat') this.hat(t, v, kit.hat.decay, false);
    else if (tr === 'open') this.hat(t, v, kit.open.decay, true);
    else if (tr === 'stab') this.organ(t, v, accent, kit, chord);
  }

  /** A bass step's MIDI note: the bar's root plus the interval, kept inside the key's natural minor. */
  note(kit: Kit, shift: number, interval: number) {
    let note = kit.key + shift + interval;
    if (!MINOR.includes((((note - kit.key) % 12) + 12) % 12)) note -= 1;
    return note;
  }

  /** The kick pushes the bass, pad and organ down and lets them swell back: the pump. */
  sidechain(t: number, depth: number) {
    const g = this.duck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - depth, t, 0.004);
    g.setTargetAtTime(1, t + 0.04, 0.09);
  }

  env(t: number, peak: number, decay: number, attack = 0.001) {
    const g = new GainNode(this.ac, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  burst(t: number, length: number) {
    const src = new AudioBufferSourceNode(this.ac, { buffer: this.noise });
    src.start(t, Math.random() * 1.5, length + 0.05);
    return src;
  }

  send(from: AudioNode, to: AudioNode, amount: number) {
    if (amount > 0) from.connect(new GainNode(this.ac, { gain: amount })).connect(to);
  }

  /** Starts an oscillator into `to` at `t` for `length` seconds, and returns it. */
  osc(type: OscillatorType, frequency: number, t: number, length: number, to: AudioNode, detune = 0) {
    const o = new OscillatorNode(this.ac, { type, frequency, detune });
    o.connect(to);
    o.start(t);
    o.stop(t + length);
    return o;
  }

  kick(t: number, v: number, accent: boolean, kit: Kit) {
    const k = kit.kick;
    const osc = new OscillatorNode(this.ac, { type: 'sine', frequency: k.from });
    osc.frequency.setValueAtTime(k.from * (accent ? 1.15 : 1), t);
    osc.frequency.exponentialRampToValueAtTime(k.to * 1.6, t + k.sweep);
    osc.frequency.exponentialRampToValueAtTime(k.to, t + k.sweep + 0.08);
    const amp = new GainNode(this.ac, { gain: 0 });
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(v, t + 0.0015);
    amp.gain.setValueAtTime(v, t + k.decay * 0.25);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + k.decay);
    const out = this.strips.kick.gain;
    osc
      .connect(amp)
      .connect(new WaveShaperNode(this.ac, { curve: saturator(k.drive) }))
      .connect(out);
    osc.start(t);
    osc.stop(t + k.decay + 0.05);
    // The beater: a few milliseconds of bright noise on top.
    const hp = new BiquadFilterNode(this.ac, { type: 'highpass', frequency: 1800 });
    this.burst(t, 0.006)
      .connect(hp)
      .connect(this.env(t, (accent ? 0.45 : 0.3) * v, 0.006))
      .connect(out);
    this.sidechain(t, 0.7 * v);
  }

  snare(t: number, v: number, accent: boolean, kit: Kit) {
    const s = kit.snare;
    const out = this.strips.snare.gain;
    // Body: two detuned triangles dropping a few semitones.
    for (const ratio of [1, 1.48]) {
      const f = s.tone * ratio;
      const body = this.env(t, (ratio === 1 ? 0.55 : 0.25) * v, 0.09);
      body.connect(out);
      const osc = this.osc('triangle', f, t, 0.2, body);
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.78, t + 0.06);
    }
    // Wires: noise, high-passed and given a crack around 4–5 kHz; accents crack harder.
    const hp = new BiquadFilterNode(this.ac, { type: 'highpass', frequency: 1100 * s.snap });
    const crack = new BiquadFilterNode(this.ac, { type: 'peaking', frequency: 4600, Q: 0.9, gain: accent ? 9 : 6 });
    const amp = this.env(t, 0.75 * v, s.decay);
    this.burst(t, s.decay).connect(hp).connect(crack).connect(amp).connect(out);
    this.send(amp, this.reverb, kit.space.reverb * (v > 0.5 ? 1 : 0.4));
    if (v > 0.5) this.send(amp, this.delaySend, 0.12);
  }

  /** 808-style metal: six square waves at inharmonic ratios, band-passed high. */
  hat(t: number, v: number, decay: number, open: boolean) {
    if (!open && this.openHat) {
      // A closed hat chokes an open one, as on the real thing.
      this.openHat.gain.cancelScheduledValues(t);
      this.openHat.gain.setTargetAtTime(0, t, 0.008);
      this.openHat = undefined;
    }
    const bp = new BiquadFilterNode(this.ac, { type: 'bandpass', frequency: 10000, Q: 0.9 });
    const hp = new BiquadFilterNode(this.ac, { type: 'highpass', frequency: 7200 });
    const amp = this.env(t, v * 0.5, decay, 0.0008);
    bp.connect(hp)
      .connect(amp)
      .connect(this.strips[open ? 'open' : 'hat'].gain);
    for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) this.osc('square', 40 * r, t, decay + 0.05, bp);
    if (open) this.openHat = amp;
  }

  /** A drawbar organ chopped short on the bar's chord: the reggae skank that jungle borrows. */
  organ(t: number, v: number, accent: boolean, kit: Kit, chord: Chord) {
    const length = accent ? 0.16 : 0.11;
    const amp = new GainNode(this.ac, { gain: 0 });
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.06 * v, t + 0.004);
    amp.gain.setValueAtTime(0.06 * v, t + length);
    amp.gain.setTargetAtTime(0, t + length, 0.02);
    const lp = new BiquadFilterNode(this.ac, { type: 'lowpass', frequency: 3200 });
    amp
      .connect(new WaveShaperNode(this.ac, { curve: saturator(1.6) }))
      .connect(lp)
      .connect(this.strips.stab.gain);
    this.send(lp, this.reverb, kit.space.reverb * 1.2);
    this.send(lp, this.delaySend, kit.space.delay * 1.2);
    for (const note of voicing(kit.key + chord.shift, chord.notes, 60))
      for (const [ratio, level] of [
        [1, 0.5],
        [2, 0.35],
        [3, 0.2],
        [4, 0.1],
      ]) {
        const g = new GainNode(this.ac, { gain: level });
        g.connect(amp);
        this.osc('sine', hz(note) * ratio, t, length + 0.15, g);
      }
  }

  /** One sustained chord per bar: detuned saws, a slow attack, spread across the stereo field. */
  pad(t: number, length: number, kit: Kit, chord: Chord) {
    for (const v of this.padVoices) this.release(v, t, 0.5);
    this.padVoices = [];
    if (!this.store.get('pad')) return;
    voicing(kit.key + chord.shift, chord.notes, 50, 72).forEach((note, i) => {
      const amp = new GainNode(this.ac, { gain: 0 });
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(0.03, t + 0.5);
      const lp = new BiquadFilterNode(this.ac, { type: 'lowpass', frequency: 1300, Q: 0.6 });
      const pan = new StereoPannerNode(this.ac, { pan: (i % 2 ? 1 : -1) * (0.25 + i * 0.08) });
      const osc = [-11, 0, 11].map((cents) => {
        const o = new OscillatorNode(this.ac, { type: 'sawtooth', frequency: hz(note), detune: cents });
        o.connect(lp);
        o.start(t);
        return o;
      });
      lp.connect(amp).connect(pan).connect(this.duck);
      this.send(pan, this.reverb, 1.6);
      const voice: Voice = { osc, amp, end: t + length };
      this.release(voice, t + length, 0.6);
      this.padVoices.push(voice);
    });
  }

  release(v: Voice, t: number, time: number) {
    const g = v.amp.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0, Math.max(t, this.ac.currentTime), time / 4);
    for (const o of v.osc) o.stop(t + time + 0.05);
    v.end = t;
  }

  /** The sub: a sine, with a quiet saw an octave up for small speakers, gliding into each new note. */
  bass(t: number, midi: number, length: number) {
    const f = hz(midi);
    const prev = this.bassVoice;
    // If the last note is still sounding, it bends to the new pitch and carries on.
    if (prev && prev.end > t) {
      for (const o of prev.osc) o.frequency.setTargetAtTime(f * (o.type === 'sine' ? 1 : 2), t, 0.025);
      const g = prev.amp.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0.5, t, 0.01);
      g.setTargetAtTime(0, t + length, 0.03);
      for (const o of prev.osc) o.stop(t + length + 0.2);
      prev.end = t + length;
      return;
    }
    const amp = new GainNode(this.ac, { gain: 0 });
    const lp = new BiquadFilterNode(this.ac, { type: 'lowpass', frequency: 320, Q: 1 });
    const top = new GainNode(this.ac, { gain: 0.2 });
    lp.connect(top).connect(amp);
    const osc = [this.osc('sine', f, t, length + 0.3, amp), this.osc('sawtooth', f * 2, t, length + 0.3, lp)];
    amp.connect(this.strips.bass.gain);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.5, t + 0.006);
    amp.gain.setTargetAtTime(0, t + length, 0.035);
    this.bassVoice = { osc, amp, end: t + length };
  }

  /** Plays one step's sound now, for a step clicked while stopped. */
  preview(tr: Track, value: number) {
    const kit = this.kit;
    if (!kit) return;
    this.ac.resume();
    const t = this.ac.currentTime + 0.01;
    this.settle(t, 0);
    const chord = kit.prog[0];
    if (tr === 'bass') this.bass(t, this.note(kit, chord.shift, value), 0.35);
    else {
      const { level, hits } = decode(value);
      const base = level === 1 ? GHOST[tr] : level === 3 ? 1 : 0.85;
      for (let h = 0; h < hits; h++) this.trigger(tr, t + (h * this.stepTime) / hits, base, level === 3, kit, chord);
    }
    cancelAnimationFrame(this.frame);
    this.next = this.ac.currentTime;
    this.frame = requestAnimationFrame(this.draw);
  }
}

/** What this module cost to download, in KB as sent over the wire (0 when served from cache). */
export const transferKb = () => {
  const entry = performance.getEntriesByName(import.meta.url)[0] as PerformanceResourceTiming | undefined;
  return entry?.encodedBodySize ? Math.round(entry.encodedBodySize / 102.4) / 10 : 0;
};
