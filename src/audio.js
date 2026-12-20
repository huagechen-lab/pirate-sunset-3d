// Compact synthesized sound effects + ocean ambience (no external assets).
export function createAudio() {
  let ctx = null, master = null, noiseBuf = null, ambientOn = false;
  let last = {};
  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
      if (!ambientOn) { ambientOn = true; ambient(); }
    } catch (e) { ctx = null; }
  }
  function ambient() {
    // ocean wash: filtered noise with slow swell modulation
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.25;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85;
    const g = ctx.createGain(); g.gain.value = 0.24;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lg = ctx.createGain(); lg.gain.value = 0.10;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(master);
    src.start(); lfo.start();
    // soft upper wind layer
    const src2 = ctx.createBufferSource(); src2.buffer = noiseBuf; src2.loop = true; src2.playbackRate.value = 1.31;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.45;
    const g2 = ctx.createGain(); g2.gain.value = 0.035;
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.07; const lg2 = ctx.createGain(); lg2.gain.value = 0.022;
    lfo2.connect(lg2); lg2.connect(g2.gain);
    src2.connect(bp); bp.connect(g2); g2.connect(master); src2.start(); lfo2.start();
  }
  function noise(dur, filterType, freq, q, gain, attack = 0.005, decay = 1) {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * decay), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur + 0.03);
  }
  function tone(freq0, freq1, dur, type, gain, when = 0) {
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.03);
  }
  function rate(key, minGap) {
    const now = performance.now();
    if (last[key] && now - last[key] < minGap) return false;
    last[key] = now; return true;
  }
  function play(name) {
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (name !== 'cannon') { if (!rate(name, name === 'damage' ? 90 : name === 'hit' ? 55 : 30)) return; }
    switch (name) {
      case 'cannon':
        noise(0.55, 'lowpass', 1100, 0.6, 0.85, 0.004, 0.16);
        noise(0.28, 'bandpass', 2600, 0.7, 0.35, 0.003, 0.3);
        tone(126, 34, 0.55, 'sine', 0.75);
        tone(70, 28, 0.7, 'triangle', 0.5, 0.03);
        break;
      case 'enemyCannon':
        noise(0.45, 'lowpass', 760, 0.6, 0.36, 0.006, 0.18);
        tone(92, 30, 0.48, 'sine', 0.32);
        break;
      case 'hit':
        noise(0.2, 'bandpass', 1500, 1.2, 0.45, 0.003, 0.25);
        tone(220, 70, 0.25, 'square', 0.16);
        break;
      case 'explosion':
        noise(1.25, 'lowpass', 620, 0.5, 0.95, 0.008, 0.1);
        noise(0.5, 'bandpass', 1800, 0.6, 0.45, 0.004, 0.2);
        tone(78, 24, 1.2, 'sine', 0.85);
        break;
      case 'damage':
        noise(0.32, 'lowpass', 460, 0.7, 0.55, 0.004, 0.2);
        tone(98, 44, 0.35, 'triangle', 0.5);
        break;
      case 'pickup':
        tone(660, 660, 0.22, 'triangle', 0.24); tone(880, 880, 0.25, 'triangle', 0.22, 0.09); tone(1320, 1320, 0.38, 'sine', 0.20, 0.18);
        noise(0.25, 'highpass', 5200, 0.5, 0.10, 0.01, 1);
        break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, f, 0.5, 'triangle', 0.26, i * 0.13); tone(f * 2, f * 2, 0.4, 'sine', 0.10, i * 0.13); });
        break;
      case 'lose':
        [330, 262, 208, 156].forEach((f, i) => tone(f, f * 0.92, 0.55, 'triangle', 0.24, i * 0.2));
        break;
      case 'splash':
        noise(0.35, 'bandpass', 1700, 0.5, 0.16, 0.01, 0.45);
        break;
      default: break;
    }
  }
  return { unlock, play };
}
