// LIVING LIGHT-GALLERY ATMOSPHERE FIELD
// Replaces dead flat #FAFAFA backdrops across light chapters (#collective, #proof-core, #protocol,
// #verify, #boundaries, footer) with calm, slow-breathing sumi-e ink-wash tonal veils and whisper-fine
// tidal contour filaments. Pauses when covered by opaque full-bleed plates, on document.hidden,
// and disables completely (0 rAF) under prefers-reduced-motion.

export function initGalleryField(canvas) {
  const noop = { setScrollVelocity() {} };
  if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return noop;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return noop;

  const isFinePointer = window.matchMedia('(pointer: fine)').matches;
  const opaqueIds = ['chamber', 'crest', 'beacon', 'still'];
  const scale = 0.75;
  let w = window.innerWidth || 1200;
  let h = window.innerHeight || 800;
  let t = 0;
  let last = performance.now();
  let scrollVel = 0;
  let raf = 0;
  let ptrX = 0.5;
  let ptrY = 0.5;
  let targetPtrX = 0.5;
  let targetPtrY = 0.5;
  let ptrActive = 0;
  let targetPtrActive = 0;

  const washes = [
    { bx: 0.22, by: 0.28, rx: 0.36, sx: 0.19, sy: 0.14, ph: 0.4, indigo: false, alpha: 0.036 },
    { bx: 0.78, by: 0.62, rx: 0.42, sx: 0.15, sy: 0.21, ph: 2.1, indigo: true, alpha: 0.032 },
    { bx: 0.52, by: 0.84, rx: 0.34, sx: 0.23, sy: 0.17, ph: 4.0, indigo: false, alpha: 0.028 },
  ];

  function resize() {
    w = Math.max(320, window.innerWidth || 1200);
    h = Math.max(320, window.innerHeight || 800);
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  if (isFinePointer) {
    window.addEventListener(
      'pointermove',
      (e) => {
        targetPtrX = e.clientX / Math.max(w, 1);
        targetPtrY = e.clientY / Math.max(h, 1);
        targetPtrActive = 1;
      },
      { passive: true }
    );
    document.addEventListener('pointerleave', () => {
      targetPtrActive = 0;
    });
  }

  function isCoveredByOpaquePlate() {
    if (document.documentElement.classList.contains('intro-pending')) return true;
    for (let i = 0; i < opaqueIds.length; i++) {
      const el = document.getElementById(opaqueIds[i]);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const overlap = Math.min(h, r.bottom) - Math.max(0, r.top);
      if (overlap >= h * 0.94) return true;
    }
    return false;
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const scrollShift = ((window.scrollY || 0) * 0.00018) % 1;
    const minDim = Math.min(w, h);

    // 1. Slow-breathing radial sumi-e ink-wash tonal veils
    for (let i = 0; i < washes.length; i++) {
      const ws = washes[i];
      const cx = w * (ws.bx + Math.sin(t * ws.sx + ws.ph) * 0.09);
      const rawY = (ws.by + Math.cos(t * ws.sy + ws.ph) * 0.08 - scrollShift * (0.45 + i * 0.18)) % 1.2;
      const cy = h * (rawY < -0.2 ? rawY + 1.2 : rawY);
      const rad = Math.max(w * ws.rx, minDim * 0.45);
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const rgb = ws.indigo ? '182, 139, 53' : '10, 10, 12';
      grad.addColorStop(0, `rgba(${rgb}, ${ws.alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${rgb}, ${(ws.alpha * 0.38).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Whisper-fine calligraphic tidal contour filaments
    const isNarrow = w < 768;
    const filaments = isNarrow
      ? [
          { yBase: 0.34, freq: 2.2, amp: 14, indigo: false },
          { yBase: 0.62, freq: 2.6, amp: 12, indigo: true },
        ]
      : [
          { yBase: 0.24, freq: 2.4, amp: 16, indigo: false },
          { yBase: 0.48, freq: 2.9, amp: 18, indigo: true },
          { yBase: 0.71, freq: 2.1, amp: 15, indigo: false },
          { yBase: 0.87, freq: 3.1, amp: 12, indigo: false },
        ];

    const steps = isNarrow ? 42 : 68;
    const scrollPx = (window.scrollY || 0) * 0.04;

    for (let f = 0; f < filaments.length; f++) {
      const fl = filaments[f];
      const baseY = h * fl.yBase;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const x = u * w;
        const env = Math.sin(u * Math.PI);
        let y =
          baseY +
          Math.sin(u * Math.PI * fl.freq + t * (0.48 + f * 0.09) + scrollPx * 0.04) * fl.amp * env +
          Math.cos(u * Math.PI * 5.2 - t * 0.35 + f) * (fl.amp * 0.28) * env;

        if (isFinePointer && ptrActive > 0.02) {
          const dx = u - ptrX;
          const dy = baseY / Math.max(h, 1) - ptrY;
          const weight = Math.exp(-(dx * dx * 28 + dy * dy * 18)) * ptrActive;
          y += (dy >= 0 ? 1 : -1) * 14 * weight;
        }

        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = fl.indigo ? 'rgba(182, 139, 53, 0.075)' : 'rgba(10, 10, 12, 0.055)';
      ctx.lineWidth = fl.indigo ? 1.15 : 0.9;
      ctx.stroke();
    }
  }

  function loop(now) {
    if (document.hidden) {
      raf = 0;
      return;
    }
    const dt = now - last;
    if (dt >= 38) {
      last = now;
      const step = Math.min(dt, 72) * 0.001;
      t += step * (1 + scrollVel * 1.45);
      ptrX += (targetPtrX - ptrX) * 0.08;
      ptrY += (targetPtrY - ptrY) * 0.08;
      ptrActive += (targetPtrActive - ptrActive) * 0.08;
      if (!isCoveredByOpaquePlate()) {
        draw();
      }
    }
    raf = requestAnimationFrame(loop);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
  });

  draw();
  raf = requestAnimationFrame(loop);

  return {
    setScrollVelocity(v) {
      scrollVel = Math.max(0, Math.min(1, v));
    },
  };
}
