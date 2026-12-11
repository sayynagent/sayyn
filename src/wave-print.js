// LIVE ANIMATED & MORPHING DETERMINISTIC WAVE-PRINT ENGINE
// - Every Wave-Print canvas (Receipt, Past Epochs, Independent Bit Verifier) breathes & flows
//   continuously even while idle (paused off-screen & 0 rAF under prefers-reduced-motion).
// - When the user selects another Past Epoch or edits a hex digit in the Bit Verifier,
//   all harmonic parameters smoothly MORPH + trigger a Collapse Shockwave ring!
// - Also exports downloadReceiptPng() for crisp high-res 1200x1500 gallery prints.

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function extractParams(rawUint16, verdict) {
  const n = Number(rawUint16 || 0) & 0xffff;
  const isYes = verdict === 'YES' ? 1 : 0;
  return {
    rawUint16: n,
    isYes,
    f1: 1.6 + ((n & 0x0f) / 15) * 2.5,
    f2: 3.1 + (((n >> 4) & 0x0f) / 15) * 4.4,
    phase: (((n >> 8) & 0x0f) / 15) * Math.PI * 2,
    crestBias: (((n >> 12) & 0x0f) / 15 - 0.5) * 0.24,
  };
}

function drawWaveArtwork(ctx, x0, y0, w, h, params, timeSec = 0, morphPulse = 0) {
  const n = params.rawUint16 & 0xffff;
  const rng = mulberry32((n * 2654435761) ^ (params.isYes > 0.5 ? 0x1111 : 0x2222));
  const isYes = params.isYes >= 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();

  ctx.fillStyle = '#FAFAFA';
  ctx.fillRect(x0, y0, w, h);

  // Fine calibration hairlines
  ctx.strokeStyle = 'rgba(10, 10, 12, 0.055)';
  ctx.lineWidth = 1;
  const cols = 8;
  for (let i = 1; i < cols; i++) {
    const gx = x0 + (w / cols) * i;
    ctx.beginPath();
    ctx.moveTo(gx, y0);
    ctx.lineTo(gx, y0 + h);
    ctx.stroke();
  }

  const collapseX = x0 + w * (0.5 + params.crestBias);
  const flowT = timeSec * 1.15;

  // Layered breathing sumi-e ink ribbons
  const layers = 14;
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1);
    const baseY = y0 + h * (0.26 + t * 0.56);
    const amp = h * (0.20 - t * 0.085) * (0.76 + rng() * 0.48) * (1 + morphPulse * 0.45);
    const alpha = 0.09 + (1 - Math.abs(t - 0.42)) * 0.72;

    ctx.beginPath();
    const steps = 110;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const px = x0 + u * w;
      const dist = (px - collapseX) / w;
      // Surging wave left of meridian -> collapses toward quiet mirror on the right
      const env = dist < 0
        ? Math.exp(-Math.pow(dist * 2.35, 2)) * 1.18 + 0.18
        : Math.exp(-dist * 7.2) * (0.72 + morphPulse * 0.4);
      const wave =
        Math.sin(u * Math.PI * params.f1 + params.phase + flowT * 0.85 + l * 0.42) * amp * env +
        Math.cos(u * Math.PI * params.f2 - params.phase * 0.6 - flowT * 1.1 + l * 0.68) * (amp * 0.34) * env;
      const py = baseY + wave;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }

    ctx.strokeStyle =
      l === 5
        ? 'rgba(182, 139, 53, 0.86)'
        : `rgba(10, 10, 12, ${Math.min(0.92, alpha).toFixed(2)})`;
    ctx.lineWidth = l === 5 ? 1.8 : 0.75 + (1 - t) * 2.2;
    ctx.stroke();
  }

  // Gently drifting ink droplets
  const drops = 28;
  for (let d = 0; d < drops; d++) {
    const baseDx = collapseX - w * (0.02 + rng() * 0.35) + (rng() - 0.5) * 34;
    const baseDy = y0 + h * (0.14 + rng() * 0.62);
    const dx = baseDx + Math.sin(flowT * 0.6 + d * 1.3) * 4.5;
    const dy = baseDy + Math.cos(flowT * 0.8 + d * 0.9) * 3.5;
    const r = 0.8 + rng() * 2.1;
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fillStyle = d % 7 === 0 ? 'rgba(182, 139, 53, 0.58)' : `rgba(10, 10, 12, ${(0.24 + rng() * 0.52).toFixed(2)})`;
    ctx.fill();
  }

  // Prussian Indigo vertical collapse meridian
  ctx.strokeStyle = '#B68B35';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(collapseX, y0 + 10);
  ctx.lineTo(collapseX, y0 + h - 10);
  ctx.stroke();

  // Breathing concentric collapse point + morph shockwave ring
  const cy = y0 + h * (0.62 - params.isYes * 0.2);
  const breath = 1 + Math.sin(flowT * 2.0) * 0.1;
  [18 * breath, 9].forEach((rad, i) => {
    ctx.beginPath();
    ctx.arc(collapseX, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle = i === 0 ? 'rgba(182, 139, 53, 0.28)' : '#B68B35';
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  if (morphPulse > 0.02) {
    const shockR = 14 + (1 - morphPulse) * Math.min(w, h) * 0.42;
    ctx.beginPath();
    ctx.arc(collapseX, cy, shockR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(182, 139, 53, ${(morphPulse * 0.65).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(collapseX, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#0A0A0C';
  ctx.fill();

  // Embedded literal 16-bit datum inside render
  const bits = n.toString(2).padStart(16, '0');
  ctx.font = '500 11px "Azeret Mono", ui-monospace, monospace';
  ctx.fillStyle = '#5A5E66';
  ctx.fillText(`ψ ${bits.slice(0, 15)}`, x0 + 14, y0 + 20);
  const preW = ctx.measureText(`ψ ${bits.slice(0, 15)}`).width;
  ctx.fillStyle = '#B68B35';
  ctx.fillText(bits.slice(15), x0 + 14 + preW, y0 + 20);

  ctx.fillStyle = isYes ? '#B68B35' : '#0A0A0C';
  ctx.textAlign = 'right';
  ctx.fillText(`|${isYes ? '1' : '0'}⟩ ${isYes ? 'YES' : 'NO'}`, x0 + w - 14, y0 + 20);
  ctx.textAlign = 'left';

  ctx.restore();
}

// Create a live, continuously breathing & smoothly morphing Wave-Print controller for any canvas
export function createLiveWavePrint(canvas, initial = { rawUint16: 0x8a3f, verdict: 'YES' }) {
  if (!canvas) return { setTarget() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { setTarget() {} };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current = extractParams(initial.rawUint16, initial.verdict);
  let target = { ...current };
  let morphPulse = 0;
  let visible = false;
  let raf = 0;
  let time = 0;
  let last = 0;

  function render() {
    drawWaveArtwork(ctx, 0, 0, canvas.width, canvas.height, current, time, morphPulse);
  }

  render();

  if (!reduced) {
    new IntersectionObserver(
      (es) => {
        visible = es[0]?.isIntersecting ?? false;
        if (visible && !raf) {
          last = performance.now();
          raf = requestAnimationFrame(loop);
        }
      },
      { threshold: 0.02 }
    ).observe(canvas);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && visible && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    });
  }

  function loop(now) {
    if (!visible || document.hidden) {
      raf = 0;
      return;
    }
    const dt = now - last;
    if (dt >= 26) {
      last = now;
      const step = Math.min(dt, 64) * 0.001;
      time += step;
      // Smoothly lerp harmonic parameters toward new target
      current.f1 += (target.f1 - current.f1) * 0.14;
      current.f2 += (target.f2 - current.f2) * 0.14;
      current.phase += (target.phase - current.phase) * 0.14;
      current.crestBias += (target.crestBias - current.crestBias) * 0.14;
      current.isYes += (target.isYes - current.isYes) * 0.18;
      current.rawUint16 = target.rawUint16;
      morphPulse = Math.max(0, morphPulse - step * 1.7);
      render();
    }
    raf = requestAnimationFrame(loop);
  }

  return {
    setTarget(next, pulse = true) {
      if (!next) return;
      target = extractParams(next.rawUint16, next.verdict);
      if (reduced) {
        current = { ...target };
        morphPulse = 0;
        render();
      } else {
        if (pulse) morphPulse = 1.0;
        if (visible && !raf) {
          last = performance.now();
          raf = requestAnimationFrame(loop);
        }
      }
    },
  };
}

export function renderInlineWavePrint(canvas, receipt) {
  if (!canvas || !receipt) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  drawWaveArtwork(ctx, 0, 0, canvas.width, canvas.height, extractParams(receipt.rawUint16, receipt.verdict), 0, 0);
}

// Archive Wall Wave-Prints: breathe gently while visible on screen (low-CPU cadence, paused off-screen
// and 0 rAF under prefers-reduced-motion), and accelerate with an indigo pulse on hover/focus.
export function createHoverWavePrint(canvas, receipt) {
  if (!canvas || !receipt) return { wake() {}, rest() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { wake() {}, rest() {} };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const params = extractParams(receipt.rawUint16, receipt.verdict);
  let active = false;
  let visible = false;
  let raf = 0;
  let time = ((params.rawUint16 % 97) / 97) * 6.28;
  let pulse = 0;
  let last = 0;

  const draw = () => drawWaveArtwork(ctx, 0, 0, canvas.width, canvas.height, params, time, pulse);
  draw();
  if (reduced) return { wake() {}, rest() {} };

  function start() {
    if (raf || document.hidden || (!visible && !active)) return;
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  function loop(now) {
    if (document.hidden || (!visible && !active && pulse <= 0.01)) {
      raf = 0;
      return;
    }
    const minDt = active || pulse > 0.02 ? 24 : 48;
    const dt = now - last;
    if (dt >= minDt) {
      last = now;
      const step = Math.min(dt, 72) * 0.001;
      time += step * (active ? 1.05 : 0.38);
      pulse = Math.max(0, pulse - step * 1.45);
      draw();
    }
    raf = requestAnimationFrame(loop);
  }

  new IntersectionObserver(
    (es) => {
      visible = es[0]?.isIntersecting ?? false;
      if (visible) start();
    },
    { threshold: 0.05 }
  ).observe(canvas);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (visible || active)) start();
  });

  return {
    wake() {
      active = true;
      pulse = 0.48;
      start();
    },
    rest() {
      active = false;
    },
  };
}

function wrapText(ctx, text, maxW, maxLines = 3) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

export function downloadReceiptPng(receipt) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1500;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#FAFAFA';
  ctx.fillRect(0, 0, 1200, 1500);
  ctx.strokeStyle = 'rgba(10,10,12,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 44, 1112, 1412);

  ctx.fillStyle = '#0A0A0C';
  ctx.font = '600 22px "Schibsted Grotesk", system-ui, sans-serif';
  ctx.fillText('SAYYN · COLLAPSE RECEIPT', 84, 108);

  ctx.fillStyle = '#85611E';
  ctx.font = '500 18px "Azeret Mono", ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${receipt.id} · ${receipt.simulated ? 'SIMULATION' : 'LIVE ANU'}`, 1116, 108);
  ctx.textAlign = 'left';

  ctx.strokeStyle = 'rgba(10,10,12,0.14)';
  ctx.beginPath();
  ctx.moveTo(84, 134);
  ctx.lineTo(1116, 134);
  ctx.stroke();

  drawWaveArtwork(ctx, 84, 170, 1032, 540, extractParams(receipt.rawUint16, receipt.verdict), 0, 0);
  ctx.strokeStyle = 'rgba(10,10,12,0.14)';
  ctx.strokeRect(84, 170, 1032, 540);

  ctx.fillStyle = '#5A5E66';
  ctx.font = '500 16px "Azeret Mono", ui-monospace, monospace';
  ctx.fillText('QUESTION', 84, 768);

  ctx.fillStyle = '#0A0A0C';
  ctx.font = '500 34px "Schibsted Grotesk", system-ui, sans-serif';
  wrapText(ctx, `“${receipt.question}”`, 1032, 2).forEach((l, idx) => ctx.fillText(l, 84, 818 + idx * 44));

  const vY = 975;
  ctx.fillStyle = receipt.verdict === 'YES' ? '#B68B35' : '#0A0A0C';
  ctx.font = '700 132px "Schibsted Grotesk", system-ui, sans-serif';
  ctx.fillText(receipt.verdict, 80, vY);

  ctx.fillStyle = '#5A5E66';
  ctx.font = '500 14px "Azeret Mono", ui-monospace, monospace';
  ctx.fillText('THE WITNESS (COMMENTARY ONLY)', 420, vY - 96);

  ctx.fillStyle = '#0A0A0C';
  ctx.font = '400 24px "Schibsted Grotesk", system-ui, sans-serif';
  wrapText(ctx, receipt.witness?.text || '', 690, 4).forEach((l, idx) => ctx.fillText(l, 420, vY - 58 + idx * 34));

  const tY = 1045;
  ctx.strokeStyle = 'rgba(10,10,12,0.16)';
  ctx.beginPath();
  ctx.moveTo(84, tY);
  ctx.lineTo(1116, tY);
  ctx.stroke();

  const rows = [
    ['RAW VALUE', `${receipt.rawUint16} (${receipt.rawHex}) · binary ${receipt.binary}`],
    ['DERIVATION', `${receipt.rule} -> bit ${receipt.bit} -> ${receipt.verdict}`],
    ['COMMIT UTC', receipt.commitTs],
    ['MEASURE UTC', receipt.measureTs],
    ['COMMIT HASH', receipt.commitHash],
    ['CHAIN LINK', `#${receipt.seq || receipt.edition || 1} · ${receipt.chainHash || receipt.receiptHash}`],
    ['SOURCE', receipt.sourceName],
  ];

  rows.forEach(([k, v], i) => {
    const ry = tY + 42 + i * 44;
    ctx.fillStyle = '#5A5E66';
    ctx.font = '500 14px "Azeret Mono", ui-monospace, monospace';
    ctx.fillText(k, 84, ry);
    ctx.fillStyle = '#0A0A0C';
    ctx.font = '400 15px "Azeret Mono", ui-monospace, monospace';
    ctx.fillText(String(v).slice(0, 74), 270, ry);
  });

  ctx.fillStyle = '#5A5E66';
  ctx.font = '500 15px "Azeret Mono", ui-monospace, monospace';
  ctx.fillText('sayyn.xyz · Robinhood Chain · Re-verify independently', 84, 1420);

  const link = document.createElement('a');
  link.download = `sayyn-${receipt.id.toLowerCase()}-${receipt.verdict.toLowerCase()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
