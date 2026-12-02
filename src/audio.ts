/**
 * Tiny procedural soundtrack: a chill four-chord loop (pad, arp, bass, kick,
 * hats) plus a whoosh/blip on every slide change. Everything is synthesised
 * with Web Audio, so there are no audio files to download, and the same code
 * renders live (AudioContext) or offline into exported videos
 * (OfflineAudioContext).
 */

const BPM = 104;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;

// A minor-ish loop: Am7 – Fmaj7 – Cmaj7 – G6 (MIDI note numbers)
const CHORDS = [
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [48, 52, 55, 59],
  [55, 59, 62, 64],
];
const BASS = [45, 41, 36, 43];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

function noiseBuffer(ctx: BaseAudioContext) {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return buf;
}

export class Soundtrack {
  readonly master: GainNode;
  private noise: AudioBuffer;
  private music: GainNode;
  private sfx: GainNode;

  constructor(
    readonly ctx: BaseAudioContext,
    destination: AudioNode = ctx.destination,
  ) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.music = ctx.createGain();
    this.music.gain.value = 0.55;
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.7;
    this.music.connect(comp);
    this.sfx.connect(comp);
    comp.connect(this.master);
    this.master.connect(destination);
    this.noise = noiseBuffer(ctx);
  }

  /** Schedules every musical event whose time falls in [from, to), with beat 0 at `origin`. */
  scheduleMusic(origin: number, from: number, to: number) {
    const step = BEAT / 2; // eighth notes
    const first = Math.max(0, Math.ceil((from - origin) / step - 1e-6));
    for (let i = first; origin + i * step < to; i++) {
      const time = origin + i * step;
      const bar = Math.floor(i / 8);
      const chord = CHORDS[bar % 4];
      const eighth = i % 8;
      // intro: pad + arp only for the first two bars
      if (eighth === 0) this.pad(time, chord, BAR);
      this.pluck(time, hz(chord[ARP[eighth]] + 12), eighth % 2 ? 0.05 : 0.07);
      if (bar >= 2) {
        if (eighth % 2 === 0) this.kick(time, eighth === 0 || eighth === 4 ? 1 : 0.55);
        if (eighth % 2 === 1) this.hat(time);
        if (eighth === 0 || eighth === 3 || eighth === 6) this.bass(time, hz(BASS[bar % 4]), eighth === 0 ? BEAT * 1.4 : BEAT * 0.8);
      }
    }
  }

  private env(time: number, peak: number, attack: number, decay: number, out: AudioNode) {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    gain.connect(out);
    return gain;
  }

  private pad(time: number, chord: number[], dur: number) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400;
    lp.connect(this.music);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.045, time + 0.4);
    gain.gain.setValueAtTime(0.045, time + dur - 0.3);
    gain.gain.linearRampToValueAtTime(0, time + dur + 0.2);
    gain.connect(lp);
    for (const note of chord) {
      for (const detune of [-7, 7]) {
        const osc = this.ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.value = hz(note);
        osc.detune.value = detune;
        osc.connect(gain);
        osc.start(time);
        osc.stop(time + dur + 0.3);
      }
    }
  }

  private pluck(time: number, freq: number, peak: number) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(3200, time);
    lp.frequency.exponentialRampToValueAtTime(600, time + 0.25);
    lp.connect(this.music);
    const g = this.env(time, peak, 0.005, 0.3, lp);
    const osc = this.ctx.createOscillator();
    osc.type = "square";
    osc.frequency.value = freq;
    osc.connect(g);
    osc.start(time);
    osc.stop(time + 0.35);
  }

  private bass(time: number, freq: number, dur: number) {
    const g = this.env(time, 0.16, 0.01, dur, this.music);
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    osc.connect(g);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  private kick(time: number, velocity: number) {
    const g = this.env(time, 0.42 * velocity, 0.002, 0.28, this.music);
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.18);
    osc.connect(g);
    osc.start(time);
    osc.stop(time + 0.32);
  }

  private hat(time: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7500;
    const g = this.env(time, 0.035, 0.001, 0.05, this.music);
    src.connect(hp);
    hp.connect(g);
    src.start(time, Math.random() * 0.5);
    src.stop(time + 0.08);
  }

  /** Whoosh + two-note blip for a slide change. */
  transition(time: number, index: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(500, time);
    bp.frequency.exponentialRampToValueAtTime(3500, time + 0.28);
    const g = this.env(time, 0.09, 0.08, 0.25, this.sfx);
    src.connect(bp);
    bp.connect(g);
    src.start(time);
    src.stop(time + 0.4);
    const scale = [72, 74, 76, 79, 81, 84];
    [0, 0.07].forEach((offset, j) => {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = hz(scale[(index + j * 2) % scale.length]);
      const pg = this.env(time + 0.12 + offset, 0.07, 0.004, 0.22, this.sfx);
      osc.connect(pg);
      osc.start(time + 0.12 + offset);
      osc.stop(time + 0.4 + offset);
    });
  }

  /** Little celebratory arpeggio (persona reveal, summary). */
  fanfare(time: number) {
    [72, 76, 79, 84, 88].forEach((n, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = hz(n);
      const g = this.env(time + i * 0.07, 0.07, 0.005, 0.5, this.sfx);
      osc.connect(g);
      osc.start(time + i * 0.07);
      osc.stop(time + i * 0.07 + 0.6);
    });
  }
}

/** Live playback with a look-ahead scheduler; survives pause/resume. */
export class LiveAudio {
  private ctx: AudioContext | null = null;
  private track: Soundtrack | null = null;
  private origin = 0;
  private scheduledTo = 0;
  private timer = 0;
  muted = false;

  /** Call from a user gesture so browsers allow audio. */
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.track = new Soundtrack(this.ctx);
    }
    void this.ctx.resume().catch(() => {});
  }

  start() {
    this.unlock();
    if (!this.ctx || !this.track) return;
    this.origin = this.ctx.currentTime + 0.1;
    this.scheduledTo = this.origin;
    this.track.master.gain.setValueAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime);
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.pump(), 60);
    this.pump();
  }

  private pump() {
    if (!this.ctx || !this.track || this.ctx.state !== "running") return;
    const until = this.ctx.currentTime + 0.3;
    if (until > this.scheduledTo) {
      this.track.scheduleMusic(this.origin, Math.max(this.scheduledTo, this.ctx.currentTime), until);
      this.scheduledTo = until;
    }
  }

  transition(index: number, celebrate = false) {
    if (!this.ctx || !this.track || this.ctx.state !== "running") return;
    this.track.transition(this.ctx.currentTime + 0.01, index);
    if (celebrate) this.track.fanfare(this.ctx.currentTime + 0.35);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx && this.track) this.track.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  pause() {
    void this.ctx?.suspend().catch(() => {});
  }

  resume() {
    if (!this.ctx) return;
    void this.ctx.resume().then(() => {
      // don't try to "catch up" on notes missed while paused
      this.scheduledTo = this.ctx!.currentTime;
    });
  }

  stop() {
    clearInterval(this.timer);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.track = null;
  }
}

/** Renders the soundtrack for a video offline, faster than real time. */
export async function renderSoundtrack(duration: number, transitions: { time: number; index: number; celebrate: boolean }[], sampleRate = 48000) {
  const length = Math.ceil(duration * sampleRate);
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const track = new Soundtrack(ctx);
  const level = 1.3; // a touch hotter than live playback; video players are quieter than a tab
  track.master.gain.value = level;
  track.scheduleMusic(0.05, 0, duration);
  for (const t of transitions) {
    if (t.time > 0) track.transition(t.time, t.index);
    if (t.celebrate) track.fanfare(t.time + 0.35);
  }
  // fade out the last 1.5s
  track.master.gain.setValueAtTime(level, Math.max(0, duration - 1.5));
  track.master.gain.linearRampToValueAtTime(0, duration);
  return ctx.startRendering();
}
