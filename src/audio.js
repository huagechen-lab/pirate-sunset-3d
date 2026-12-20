// Fully synthesized sound effects, ambient ocean wash and adaptive generative music (no external assets).
export function createAudio() {
  let ctx = null, master = null, musicBus = null, sfxBus = null, noiseBuf = null, ambientOn = false;
  let volume = 0.72;
  let musicMode = 'menu', musicIntensity = 0, nextBeat = 0, nextMel = 0, beat = 0, mel = 0, musicReady = false;
  const last = {};
  const rand = (a, b) => a + Math.random() * (b - a);

  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = volume * 0.7; master.connect(ctx.destination);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.42;
      const mf = ctx.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 3600; mf.Q.value = 0.4;
      musicBus.connect(mf); mf.connect(master);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.85; sfxBus.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
      if (!ambientOn) { ambientOn = true; ambient(); }
      nextBeat = ctx.currentTime + 0.1; nextMel = ctx.currentTime + 0.3; musicReady = true;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (e) { ctx = null; }
  }
  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (master) master.gain.value = volume * 0.7;
  }
  function ambient() {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.25;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85;
    const g = ctx.createGain(); g.gain.value = 0.24;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11; const lg = ctx.createGain(); lg.gain.value = 0.10;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(master); src.start(); lfo.start();
    const src2 = ctx.createBufferSource(); src2.buffer = noiseBuf; src2.loop = true; src2.playbackRate.value = 1.31;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.45;
    const g2 = ctx.createGain(); g2.gain.value = 0.035;
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.07; const lg2 = ctx.createGain(); lg2.gain.value = 0.022;
    lfo2.connect(lg2); lg2.connect(g2.gain);
    src2.connect(bp); bp.connect(g2); g2.connect(master); src2.start(); lfo2.start();
  }
  function noise(dur, filterType, freq, q, gain, attack = 0.005, decay = 1, when = 0, bus = sfxBus) {
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(50, freq * decay), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(bus); src.start(t); src.stop(t + dur + 0.04);
  }
  function tone(freq0, freq1, dur, type, gain, when = 0, bus = sfxBus, attack = 0.012) {
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(Math.max(1, freq0), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.04);
  }
  function noteAt(freq, when, dur, type, gain) {
    if (!ctx) return;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, when);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), when + 0.025); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(musicBus); o.start(when); o.stop(when + dur + 0.05);
  }
  function noiseAt(when, dur, freq, q, gain, type = 'bandpass') {
    if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = rand(0.7, 1.2);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), when + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f); f.connect(g); g.connect(musicBus); src.start(when); src.stop(when + dur + 0.03);
  }
  function rate(key, minGap) {
    const now = performance.now();
    if (last[key] && now - last[key] < minGap) return false;
    last[key] = now; return true;
  }
  function play(name) {
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const gaps = { damage: 90, hit: 55, upgrade: 60, rescue: 120, barrel: 120, mine: 90, thunder: 40, boss: 80 };
    if (name !== 'cannon' && !rate(name, gaps[name] ?? 30)) return;
    switch (name) {
      case 'cannon':
        noise(0.55, 'lowpass', 1100, 0.6, 0.85, 0.004, 0.16);
        noise(0.28, 'bandpass', 2600, 0.7, 0.35, 0.003, 0.3);
        tone(126, 34, 0.55, 'sine', 0.75); tone(70, 28, 0.7, 'triangle', 0.5, 0.03); break;
      case 'enemyCannon':
        noise(0.45, 'lowpass', 760, 0.6, 0.34, 0.006, 0.18); tone(92, 30, 0.48, 'sine', 0.30); break;
      case 'hit':
        noise(0.2, 'bandpass', 1500, 1.2, 0.45, 0.003, 0.25); tone(220, 70, 0.25, 'square', 0.16); break;
      case 'explosion':
        noise(1.25, 'lowpass', 620, 0.5, 0.95, 0.008, 0.1); noise(0.5, 'bandpass', 1800, 0.6, 0.45, 0.004, 0.2); tone(78, 24, 1.2, 'sine', 0.85); break;
      case 'damage':
        noise(0.32, 'lowpass', 460, 0.7, 0.55, 0.004, 0.2); tone(98, 44, 0.35, 'triangle', 0.5); break;
      case 'pickup':
        tone(660, 660, 0.22, 'triangle', 0.24); tone(880, 880, 0.25, 'triangle', 0.22, 0.09); tone(1320, 1320, 0.38, 'sine', 0.20, 0.18);
        noise(0.25, 'highpass', 5200, 0.5, 0.10, 0.01, 1); break;
      case 'upgrade':
        [523, 659, 784, 1047].forEach((f, i) => { tone(f, f, 0.45, 'triangle', 0.22, i * 0.075); tone(f * 2, f * 2, 0.35, 'sine', 0.08, i * 0.075); });
        noise(0.5, 'highpass', 4800, 0.5, 0.12, 0.02, 1); break;
      case 'rescue':
        [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.4, 'sine', 0.2, i * 0.09)); break;
      case 'barrel':
        noise(0.25, 'bandpass', 520, 1.0, 0.35, 0.005, 0.4); tone(190, 90, 0.25, 'sine', 0.28); tone(520, 780, 0.35, 'sine', 0.15, 0.16); break;
      case 'mine':
        noise(0.9, 'lowpass', 520, 0.6, 0.9, 0.004, 0.12); tone(88, 26, 0.85, 'sawtooth', 0.35); break;
      case 'thunder':
        noise(2.2, 'lowpass', 240, 0.5, 0.8, 0.06, 0.35); noise(0.6, 'lowpass', 1400, 0.4, 0.45, 0.01, 0.1); tone(52, 28, 2.0, 'sine', 0.5, 0.02); break;
      case 'boss':
        tone(58, 42, 1.6, 'sawtooth', 0.45); tone(87, 62, 1.4, 'square', 0.22, 0.12); noise(1.0, 'lowpass', 380, 0.7, 0.5, 0.02, 0.3); break;
      case 'special':
        tone(380, 720, 0.3, 'sawtooth', 0.18); noise(0.35, 'bandpass', 2100, 0.8, 0.28, 0.005, 0.3); break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, f, 0.5, 'triangle', 0.26, i * 0.13); tone(f * 2, f * 2, 0.4, 'sine', 0.10, i * 0.13); }); break;
      case 'lose':
        [330, 262, 208, 156].forEach((f, i) => tone(f, f * 0.92, 0.55, 'triangle', 0.24, i * 0.2)); break;
      case 'splash':
        noise(0.35, 'bandpass', 1700, 0.5, 0.16, 0.01, 0.45); break;
      default: break;
    }
  }

  // ---------- adaptive generative music ----------
  function setMusic(mode, intensity = 0) { musicMode = mode; musicIntensity = intensity; }
  function tick() {
    if (!ctx || !musicReady || !musicBus) return;
    const now = ctx.currentTime;
    if (nextBeat < now - 0.5) nextBeat = now + 0.05;
    if (nextMel < now - 0.5) nextMel = now + 0.08;
    const tempo = musicMode === 'boss' ? 0.40 : musicMode === 'combat' ? 0.46 : musicMode === 'timed' ? 0.42 : 0.62;
    while (nextBeat < now + 0.22) {
      const t = nextBeat;
      if (musicMode === 'combat' || musicMode === 'boss' || musicMode === 'timed' || (musicMode === 'escort' && musicIntensity > 0.4)) {
        // war drums: low thump + soft off-beat shaker
        if (beat % 2 === 0 || musicMode === 'boss') { tone(78, 42, 0.26, 'sine', 0.42, Math.max(0, t - now), musicBus, 0.006); noiseAt(t, 0.12, 190, 0.8, 0.16, 'lowpass'); }
        if (beat % 4 === 2 || musicMode === 'boss') noiseAt(t, 0.09, 5200, 0.7, 0.07);
        if (musicMode === 'boss' && beat % 4 === 3) tone(98, 49, 0.18, 'triangle', 0.26, Math.max(0, t - now), musicBus, 0.008);
      } else if (musicMode === 'sail' || musicMode === 'menu' || musicMode === 'escort') {
        if (beat % 4 === 0) tone(64, 58, 0.5, 'sine', 0.10, Math.max(0, t - now), musicBus, 0.15);
      }
      nextBeat += tempo; beat++;
    }
    const melStep = musicMode === 'boss' ? 0.20 : musicMode === 'combat' ? 0.25 : musicMode === 'timed' ? 0.24 : musicMode === 'lose' ? 0.8 : 0.36;
    // pentatonic-ish D minor / F major modal palette
    const scale = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23, 392.0, 440.0, 523.25];
    while (nextMel < now + 0.3) {
      const t = nextMel, n = (mel + (beat >> 2)) % scale.length;
      if (musicMode === 'sail' || musicMode === 'menu' || musicMode === 'escort') {
        if (mel % 4 !== 3) noteAt(scale[(n * 3 + 1) % scale.length] * 2, t, 0.65, 'triangle', 0.095 + 0.04 * Math.sin(mel * 1.7));
        if (mel % 8 === 0) noteAt(scale[n % 4], t, 2.2, 'sine', 0.08);
      } else if (musicMode === 'combat' || musicMode === 'timed') {
        if (mel % 2 === 0) noteAt(scale[(n * 2 + 2) % scale.length] * 2, t, 0.35, 'triangle', 0.12);
        if (mel % 4 === 1) noteAt(scale[n % 5] * 2, t, 0.28, 'square', 0.04);
      } else if (musicMode === 'boss') {
        const bass = [73.42, 73.42, 87.31, 98.0, 110.0, 98.0, 87.31, 82.41];
        noteAt(bass[mel % 8], t, 0.22, 'sawtooth', 0.13);
        if (mel % 2 === 0) noteAt(scale[(n * 2 + 3) % scale.length] * 2, t, 0.2, 'square', 0.07);
      } else if (musicMode === 'win') {
        if (mel % 2 === 0) noteAt([523.25, 659.25, 783.99, 1046.5, 1318.5][mel % 5], t, 0.8, 'triangle', 0.11);
      } else if (musicMode === 'lose') {
        noteAt([110, 103.83, 98, 87.31][mel % 4], t, 1.6, 'sine', 0.12);
      }
      nextMel += melStep; mel++;
    }
  }
  return { unlock, play, setVolume, music: setMusic, tick, get ready() { return !!ctx; } };
}
