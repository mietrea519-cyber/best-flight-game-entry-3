// audio.js — every sound is synthesized: a puttering engine whose pitch
// follows the throttle, wind that rises with airspeed, and little chimes
// for rings, deliveries and the postmaster's approval. No audio files.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Browsers only allow audio after a gesture; call this from a key/click.
  wake() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a low-pass, plus exhaust putter LFO.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 520; filter.Q.value = 2;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    const putter = ctx.createOscillator(); putter.type = 'sine';
    this.putterGain = ctx.createGain(); this.putterGain.gain.value = 0;
    putter.connect(this.putterGain);
    this.putterGain.connect(this.engineGain.gain);
    this.putter = putter;
    this.oscA.connect(filter); this.oscB.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.oscA.start(); this.oscB.start(); putter.start();
    this.engineFilter = filter;

    // Wind: looped filtered noise.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = noise; this.windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 700; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSource.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  // Continuous engine + wind, driven once per frame from the flight state.
  update(f, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.25 + f.throttle * 0.95 : 0;
    const base = 42 + rpm * 78;
    this.oscA.frequency.setTargetAtTime(base, t, 0.08);
    this.oscB.frequency.setTargetAtTime(base * 1.5 + 3, t, 0.08);
    this.putter.frequency.setTargetAtTime(9 + rpm * 26, t, 0.08);
    this.putterGain.gain.setTargetAtTime(flying ? 0.028 : 0, t, 0.1);
    this.engineFilter.frequency.setTargetAtTime(360 + rpm * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying && f.fuel > 0 ? 0.055 + f.throttle * 0.05 : 0, t, 0.12);
    const windLevel = flying ? Math.min(0.16, Math.max(0, (f.speed - 22) / 620)) : 0;
    this.windGain.gain.setTargetAtTime(windLevel, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(500 + f.speed * 9, t, 0.15);
  }

  tone(freq, when, dur, type = 'sine', gain = 0.16) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + when);
    env.gain.setValueAtTime(0, ctx.currentTime + when);
    env.gain.linearRampToValueAtTime(gain, ctx.currentTime + when + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + when + dur);
    osc.connect(env); env.connect(this.master);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + dur + 0.05);
  }

  noiseBurst(dur = 0.5, gain = 0.3, freq = 320) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = freq;
    const env = ctx.createGain(); env.gain.value = gain;
    source.connect(filter); filter.connect(env); env.connect(this.master);
    source.start();
  }

  play(event) {
    switch (event) {
      case 'ring':
        this.tone(880, 0, 0.22); this.tone(1318, 0.09, 0.3);
        break;
      case 'delivered':
        this.tone(659, 0, 0.18); this.tone(880, 0.1, 0.18); this.tone(1174, 0.2, 0.34);
        break;
      case 'missed':
        this.tone(330, 0, 0.24, 'triangle'); this.tone(247, 0.14, 0.34, 'triangle');
        break;
      case 'drop':
        this.tone(520, 0, 0.3, 'sine', 0.1);
        break;
      case 'stage':
        [523, 659, 784, 1046].forEach((n, i) => this.tone(n, i * 0.11, 0.3, 'triangle'));
        break;
      case 'finished':
        [523, 659, 784, 1046, 784, 1046, 1318].forEach((n, i) => this.tone(n, i * 0.14, 0.42, 'triangle'));
        break;
      case 'touchdown':
        this.noiseBurst(0.22, 0.22, 500); this.tone(196, 0, 0.2, 'triangle', 0.12);
        break;
      case 'rough':
        this.noiseBurst(0.45, 0.34, 380);
        break;
      case 'crash':
        this.noiseBurst(0.9, 0.42, 260);
        this.tone(98, 0, 0.8, 'sawtooth', 0.14);
        break;
      case 'stall':
        this.tone(1046, 0, 0.14, 'square', 0.05); this.tone(1046, 0.2, 0.14, 'square', 0.05);
        break;
      case 'gear-down': case 'gear-up':
        this.noiseBurst(0.14, 0.12, 900); this.tone(392, 0.1, 0.12, 'triangle', 0.08);
        break;
      case 'refuel':
        this.tone(587, 0, 0.2); this.tone(880, 0.12, 0.3);
        break;
      case 'fuel-out':
        this.tone(440, 0, 0.3, 'triangle'); this.tone(349, 0.22, 0.45, 'triangle');
        break;
    }
  }
}
