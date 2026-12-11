// Procedural Web Audio API Soundscape for SAYYN: 0 KB audio files, strictly OFF by default.
// Includes: gentle sea-mist + meditative fifth drone, weeping water droplet Hirajoshi chimes,
// silk menu curtain whoosh, calibration tick, footer ink bell, and dramatic Collapse Snap.

let ctx = null;
let enabled = false;
let ambientNodes = [];

// Serene Japanese Hirajoshi-inspired pentatonic frequencies (Hz)
const WATER_NOTES = [587.33, 659.25, 783.99, 880.0, 1174.66];

function ensureContext() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function startAmbient() {
  const ac = ensureContext();
  if (!ac || ambientNodes.length) return;

  // 1. Soft filtered ocean mist (pink noise)
  const bufLen = ac.sampleRate * 4;
  const buf = ac.createBuffer(1, bufLen, ac.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < bufLen; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.028;
    b1 = 0.985 * b1 + w * 0.031;
    b2 = 0.950 * b2 + w * 0.045;
    data[i] = (b0 + b1 + b2 + w * 0.012) * 0.22;
  }
  const noise = ac.createBufferSource();
  noise.buffer = buf;
  noise.loop = true;

  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 310;

  const nGain = ac.createGain();
  nGain.gain.setValueAtTime(0.0001, ac.currentTime);
  nGain.gain.exponentialRampToValueAtTime(0.028, ac.currentTime + 1.4);

  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ac.destination);
  noise.start();

  // 2. Whisper-quiet meditative harmonic pad (D3 + A3)
  const padGain = ac.createGain();
  padGain.gain.setValueAtTime(0.0001, ac.currentTime);
  padGain.gain.exponentialRampToValueAtTime(0.014, ac.currentTime + 2.0);
  padGain.connect(ac.destination);

  const oscs = [146.83, 220.0].map((freq) => {
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    o.connect(padGain);
    o.start();
    return o;
  });

  ambientNodes = [{ stop: () => noise.stop(), gain: nGain }, ...oscs.map((o) => ({ stop: () => o.stop(), gain: padGain }))];
}

function stopAmbient() {
  if (!ambientNodes.length) return;
  const nodes = ambientNodes;
  ambientNodes = [];
  if (ctx) {
    for (const n of nodes) {
      try { n.gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35); } catch {}
    }
  }
  setTimeout(() => {
    for (const n of nodes) {
      try { n.stop(); } catch {}
    }
  }, 400);
}

export function toggleSound() {
  enabled = !enabled;
  if (enabled) {
    startAmbient();
    playWaterDrop(true);
  } else {
    stopAmbient();
  }
  return enabled;
}

export function isSoundEnabled() {
  return enabled;
}

export function playTick() {
  if (!enabled) return;
  const ac = ensureContext();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(760, now);
  osc.frequency.exponentialRampToValueAtTime(280, now + 0.055);
  gain.gain.setValueAtTime(0.065, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}

// Delicate weeping water droplet harmonic chime (Still Water & hover interactions)
export function playWaterDrop(strong = false) {
  if (!enabled) return;
  const ac = ensureContext();
  if (!ac) return;
  const now = ac.currentTime;
  const freq = WATER_NOTES[Math.floor(Math.random() * WATER_NOTES.length)];

  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq * 0.96, now);
  osc.frequency.exponentialRampToValueAtTime(freq, now + 0.045);

  const vol = strong ? 0.06 : 0.028;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(vol, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + (strong ? 0.95 : 0.6));

  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + 1.0);
}

// Subtle harmonic shift when morphing Past Epoch or Bit Verifier wave-prints
export function playMorphChime(verdict) {
  if (!enabled) return;
  const ac = ensureContext();
  if (!ac) return;
  const now = ac.currentTime;
  const freq = verdict === 'YES' ? 587.33 : 440.0;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.045, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + 0.52);
}

// Soft silk curtain sound for centered cinematic menu overlay
export function playCurtain(opening) {
  if (!enabled) return;
  const ac = ensureContext();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(opening ? 293.66 : 440.0, now);
  osc.frequency.exponentialRampToValueAtTime(opening ? 440.0 : 293.66, now + 0.24);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.04, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + 0.36);
}

// Resonant low drum + crystal acoustic snap on Collapse
export function playCollapseSnap(verdict) {
  if (!enabled) return;
  const ac = ensureContext();
  if (!ac) return;
  const now = ac.currentTime;

  // Low sumi-drum thrum
  const sub = ac.createOscillator();
  const subG = ac.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(118, now);
  sub.frequency.exponentialRampToValueAtTime(52, now + 0.45);
  subG.gain.setValueAtTime(0.14, now);
  subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
  sub.connect(subG);
  subG.connect(ac.destination);
  sub.start(now);
  sub.stop(now + 0.6);

  // Resonant verdict bell
  const base = verdict === 'YES' ? 587.33 : 392.0;
  [1, 1.5, 2.01].forEach((mult, idx) => {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = idx === 0 ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(base * mult, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(idx === 0 ? 0.085 : 0.025, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (idx === 0 ? 1.1 : 0.42));
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 1.15);
  });
}
