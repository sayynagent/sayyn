// ANATOMY OF A COLLAPSE · 5-STAGE SCROLL-MORPHING SUMI-E PHYSICS SCULPTURE
// Visibly transforms with every millimeter of scroll progress (0.0 -> 1.0):
//   0.00-0.20 : 01 COMMIT LOCK    -> Ink particles lock into a geometric cryptographic commit lattice
//   0.20-0.42 : 02 VACUUM MEASURE -> Lattice unleashes surging ANU quantum vacuum wave ribbons
//   0.42-0.64 : 03 BIT DERIVATION -> Vertical Prussian Indigo plane bisects the wave, isolating bit 0/1
//   0.64-0.84 : 04 HASH-CHAIN     -> Linked SHA-256 chain nodes bind prevReceiptHash -> chainHash
//   0.84-1.00 : 05 WITNESS SEAL   -> Waves collapse into one mirror horizon + concentric seal
// Respects prefers-reduced-motion, document.hidden, and IntersectionObserver.

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function initProtocolSculpture(canvas) {
  if (!canvas) return { setProgress() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { setProgress() {} };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 520;
  let h = 520;
  let progress = 0.08;
  let targetProgress = 0.08;
  let visible = false;
  let raf = 0;
  let time = 0;
  let last = 0;
  let ptrX = 0;
  let ptrY = 0;
  let targetPtrX = 0;
  let targetPtrY = 0;

  const motes = Array.from({ length: 42 }, (_, i) => ({
    angle: (i / 42) * Math.PI * 2,
    rad: 0.16 + ((i * 37) % 100) / 310,
    size: 1.1 + (i % 4) * 0.65,
    indigo: i % 7 === 0,
  }));

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth || 460;
    h = canvas.clientHeight || 460;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fit();
  window.addEventListener('resize', () => {
    fit();
    drawFrame(time, progress);
  }, { passive: true });

  const frameHost = canvas.parentElement;
  if (!reduced && frameHost && window.matchMedia('(pointer: fine)').matches) {
    frameHost.addEventListener('pointermove', (e) => {
      const r = frameHost.getBoundingClientRect();
      targetPtrX = ((e.clientX - r.left) / Math.max(r.width, 1) - 0.5) * 2;
      targetPtrY = ((e.clientY - r.top) / Math.max(r.height, 1) - 0.5) * 2;
    }, { passive: true });
    frameHost.addEventListener('pointerleave', () => {
      targetPtrX = 0;
      targetPtrY = 0;
    });
  }

  function drawFrame(t, p) {
    ctx.clearRect(0, 0, w, h);

    // Crisp gallery white frame
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5 + ptrX * 7;
    const cy = h * 0.5 + ptrY * 7;
    const rMax = Math.min(w, h) * 0.36;

    // Subtle calibration hairlines
    ctx.strokeStyle = 'rgba(10, 10, 12, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 24);
    ctx.lineTo(cx, h - 24);
    ctx.moveTo(24, cy);
    ctx.lineTo(w - 24, cy);
    ctx.stroke();

    // Stage weights (5 phases)
    const wCommit = 1 - smoothstep(0.14, 0.28, p);
    const wMeasure = smoothstep(0.14, 0.28, p) * (1 - smoothstep(0.56, 0.72, p));
    const wDerive = smoothstep(0.36, 0.50, p) * (1 - smoothstep(0.68, 0.84, p));
    const wChain = smoothstep(0.56, 0.70, p) * (1 - smoothstep(0.84, 0.94, p));
    const wWitness = smoothstep(0.76, 0.92, p);

    // 1. COMMIT LATTICE (Rotating ink diamond & concentric hash geometry)
    if (wCommit > 0.01) {
      ctx.save();
      ctx.globalAlpha = wCommit;
      ctx.translate(cx, cy);
      const rot = t * 0.16;
      [1.0, 0.72, 0.44].forEach((scale, idx) => {
        ctx.save();
        ctx.rotate(rot * (idx % 2 === 0 ? 1 : -1.4) + idx * 0.4);
        const s = rMax * scale;
        ctx.strokeStyle = idx === 1 ? '#1D42FF' : '#0A0A0C';
        ctx.lineWidth = idx === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s, 0);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      });

      // Hash motes orbiting into lock
      for (const m of motes) {
        const a = m.angle + t * 0.35;
        const rad = rMax * (0.55 + m.rad * (1.2 - p * 1.4));
        const mx = Math.cos(a) * rad;
        const my = Math.sin(a) * rad;
        ctx.beginPath();
        ctx.arc(mx, my, m.size, 0, Math.PI * 2);
        ctx.fillStyle = m.indigo ? '#1D42FF' : 'rgba(10, 10, 12, 0.65)';
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. MEASURE -> SURGING SUMI-E QUANTUM VACUUM RIBBONS
    if (wMeasure > 0.01) {
      ctx.save();
      ctx.globalAlpha = wMeasure;
      const lines = 18;
      const sliceX = w * (0.2 + wDerive * 0.3);
      for (let i = 0; i < lines; i++) {
        const u = i / (lines - 1);
        const baseY = cy + (u - 0.5) * h * 0.54;
        const isFocus = i === 9;
        ctx.beginPath();
        const steps = 90;
        for (let s = 0; s <= steps; s++) {
          const sx = s / steps;
          const x = 28 + sx * (w - 56);
          const env = Math.sin(sx * Math.PI);
          // During DERIVE, right side collapses smoothly toward stillness
          const collapseDamp = wDerive > 0.01 && x > sliceX ? 1 - wDerive * 0.88 : 1;
          const amp = (18 + Math.sin(i * 0.8 + t) * 14) * env * collapseDamp;
          const y =
            baseY +
            Math.sin(sx * Math.PI * 3.4 + t * 2.1 + i * 0.38) * amp +
            Math.cos(sx * Math.PI * 6.5 - t * 1.6 + i * 0.6) * (amp * 0.32);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = isFocus
          ? 'rgba(29, 66, 255, 0.92)'
          : `rgba(10, 10, 12, ${(0.12 + (1 - Math.abs(u - 0.5) * 1.6) * 0.68).toFixed(2)})`;
        ctx.lineWidth = isFocus ? 2.2 : 0.9 + (1 - Math.abs(u - 0.5) * 2) * 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. DERIVE -> PRUSSIAN INDIGO BISECTION PLANE & BIT ISOLATION
    if (wDerive > 0.01) {
      ctx.save();
      ctx.globalAlpha = wDerive;
      ctx.strokeStyle = '#1D42FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, 32);
      ctx.lineTo(cx, h - 32);
      ctx.stroke();

      // Concentric bit lock reticle
      const pulse = 1 + Math.sin(t * 4) * 0.08;
      ctx.beginPath();
      ctx.arc(cx, cy, 26 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(29, 66, 255, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#1D42FF';
      ctx.fill();

      ctx.font = '500 11px "Azeret Mono", ui-monospace, monospace';
      ctx.fillStyle = '#0A0A0C';
      ctx.fillText('|0⟩ NO', cx - 78, 48);
      ctx.fillStyle = '#1D42FF';
      ctx.fillText('|1⟩ YES', cx + 18, 48);
      ctx.restore();
    }

    // 4. HASH-CHAIN -> LINKED SHA-256 NODES (prev -> current -> next)
    if (wChain > 0.01) {
      ctx.save();
      ctx.globalAlpha = wChain;
      const span = rMax * 1.1;
      const nodes = [-span * 0.72, 0, span * 0.72];

      // Connecting indigo chain filament
      ctx.strokeStyle = '#1D42FF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + nodes[0], cy);
      ctx.lineTo(cx + nodes[2], cy);
      ctx.stroke();

      nodes.forEach((nx, idx) => {
        const s = idx === 1 ? 30 : 20;
        ctx.save();
        ctx.translate(cx + nx, cy);
        ctx.rotate(Math.PI * 0.25 + (idx === 1 ? Math.sin(t * 1.4) * 0.05 : 0));
        ctx.fillStyle = idx === 1 ? '#1D42FF' : '#FAFAFA';
        ctx.strokeStyle = idx === 1 ? '#1D42FF' : '#0A0A0C';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.rect(-s * 0.5, -s * 0.5, s, s);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });

      ctx.font = '500 10px "Azeret Mono", ui-monospace, monospace';
      ctx.fillStyle = '#5A5E66';
      ctx.textAlign = 'center';
      ctx.fillText('PREV HASH', cx + nodes[0], cy + 36);
      ctx.fillStyle = '#1D42FF';
      ctx.fillText('CHAIN SHA-256', cx, cy + 44);
      ctx.fillStyle = '#5A5E66';
      ctx.fillText('ED25519 SEAL', cx + nodes[2], cy + 36);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    // 5. WITNESS & ARCHIVE -> TRANQUIL MIRROR HORIZON + ETERNAL CONCENTRIC SEAL
    if (wWitness > 0.01) {
      ctx.save();
      ctx.globalAlpha = wWitness;

      // Mirror still horizon stroke
      ctx.strokeStyle = '#0A0A0C';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(32, cy);
      ctx.lineTo(w - 32, cy);
      ctx.stroke();

      // Slow breathing concentric ripples (water reflection perspective)
      for (let r = 0; r < 5; r++) {
        const phase = (t * 0.22 + r * 0.2) % 1;
        const rx = 18 + phase * rMax * 1.15;
        const ry = rx * 0.34;
        const alpha = Math.sin(phase * Math.PI) * 0.65;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = r === 2 ? `rgba(29, 66, 255, ${alpha.toFixed(2)})` : `rgba(10, 10, 12, ${(alpha * 0.7).toFixed(2)})`;
        ctx.lineWidth = r === 2 ? 1.5 : 1;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0A0A0C';
      ctx.fill();
      ctx.restore();
    }

    // Top-left & bottom-right literal instrument telemetry inside the sculpture
    const stageIdx = p < 0.2 ? 0 : p < 0.4 ? 1 : p < 0.6 ? 2 : p < 0.8 ? 3 : 4;
    const labels = [
      ['STAGE 01 · COMMIT LOCK', 'SHA-256 LOCKED'],
      ['STAGE 02 · VACUUM MEASURE', 'ANU CANBERRA UINT16'],
      ['STAGE 03 · BIT DERIVATION', 'BIT = UINT16 & 1'],
      ['STAGE 04 · HASH-CHAIN & SEAL', 'SHA-256 LINK + ED25519'],
      ['STAGE 05 · WITNESS & ARCHIVE', 'ROBINHOOD CHAIN · SEALED'],
    ];
    ctx.font = '500 10.5px "Azeret Mono", ui-monospace, monospace';
    ctx.fillStyle = '#5A5E66';
    ctx.fillText(labels[stageIdx][0], 18, 24);
    ctx.fillStyle = '#1D42FF';
    ctx.textAlign = 'right';
    ctx.fillText(labels[stageIdx][1], w - 18, h - 16);
    ctx.textAlign = 'left';
  }

  // Render crisp initial frame even under reduced motion
  drawFrame(0, progress);
  if (reduced) {
    return {
      setProgress(p) {
        progress = clamp01(p);
        drawFrame(0, progress);
      },
    };
  }

  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? false;
      if (visible && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    },
    { threshold: 0.02 }
  );
  io.observe(canvas);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
  });

  function loop(now) {
    if (!visible || document.hidden) {
      raf = 0;
      return;
    }
    const dt = now - last;
    if (dt >= 24) {
      last = now;
      time += Math.min(dt, 60) * 0.001;
      progress += (targetProgress - progress) * 0.1;
      ptrX += (targetPtrX - ptrX) * 0.08;
      ptrY += (targetPtrY - ptrY) * 0.08;
      drawFrame(time, progress);
    }
    raf = requestAnimationFrame(loop);
  }

  return {
    setProgress(p) {
      targetProgress = clamp01(p);
    },
  };
}
