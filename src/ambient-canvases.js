// LIVING MUSEUM CANVASES FOR SAYYN
// 1. Collective Phase Horizon: subtle living probability wave ticking across Today's Collective Collapse
// 2. Vacuum Abyss Nocturnal Current: flowing silver-white water filaments + Prussian indigo vacuum pulses
// 3. Still Water Interactive Zen Horizon: autonomous + interactive mouse/tap concentric sumi-ink ripples
// All respect prefers-reduced-motion (0 rAF), document.hidden, and IntersectionObserver.

export function initCollectiveHorizon(canvas) {
  const noop = { setScrollVelocity() {} };
  if (!canvas) return noop;
  const ctx = canvas.getContext('2d');
  if (!ctx) return noop;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 600, h = 64, visible = false, raf = 0, t = 0, last = 0, scrollVel = 0;
  let ptrX = 0.5, ptrActive = 0, targetPtrActive = 0;

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth || 600;
    h = canvas.clientHeight || 64;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fit();
  window.addEventListener('resize', () => { fit(); draw(); }, { passive: true });

  const host = canvas.parentElement;
  if (!reduced && host) {
    host.addEventListener('pointermove', (e) => {
      const r = host.getBoundingClientRect();
      ptrX = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(r.width, 1)));
      targetPtrActive = 1;
    }, { passive: true });
    host.addEventListener('pointerleave', () => {
      targetPtrActive = 0;
    });
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const mid = h * 0.5;
    for (let l = 0; l < 5; l++) {
      ctx.beginPath();
      const steps = 110;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const x = u * w;
        const env = Math.sin(u * Math.PI);
        const ptrBoost = ptrActive > 0.01 ? Math.exp(-Math.pow((u - ptrX) * 6, 2)) * ptrActive * (6.5 + l * 1.1) * Math.sin(u * 24 - t * 3.2 + l) : 0;
        const y =
          mid +
          Math.sin(u * Math.PI * (3 + l * 0.9) + t * (1.1 + l * 0.25)) * (8 + l * 2.4) * env +
          Math.cos(u * Math.PI * 8 - t * 1.4) * 3 * env +
          ptrBoost;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = l === 2 ? 'rgba(182, 139, 53, 0.72)' : `rgba(10, 10, 12, ${(0.12 + l * 0.1).toFixed(2)})`;
      ctx.lineWidth = l === 2 ? 1.5 : 1;
      ctx.stroke();
    }
  }

  draw();
  if (reduced) return noop;

  new IntersectionObserver((es) => {
    visible = es[0]?.isIntersecting ?? false;
    if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }, { threshold: 0.05 }).observe(canvas);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  });

  function loop(now) {
    if (!visible || document.hidden) { raf = 0; return; }
    const dt = now - last;
    if (dt >= 28) {
      last = now;
      t += Math.min(dt, 60) * 0.001 * (1 + scrollVel * 1.4);
      ptrActive += (targetPtrActive - ptrActive) * 0.1;
      draw();
    }
    raf = requestAnimationFrame(loop);
  }

  return {
    setScrollVelocity(v) {
      scrollVel = Math.max(0, Math.min(1, v));
    },
  };
}

export function initAbyssCanvas(canvas) {
  if (!canvas) return { pulse() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { pulse() {} };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 1200, h = 700, visible = false, raf = 0, t = 0, last = 0, flash = 0;

  const rings = Array.from({ length: 6 }, (_, i) => ({
    x: 0.16 + ((i * 29) % 68) / 100,
    y: 0.24 + ((i * 17) % 52) / 100,
    phase: i / 6,
    speed: 0.065 + (i % 3) * 0.025,
    indigo: i % 2 === 0,
  }));

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = canvas.clientWidth || 1200;
    h = canvas.clientHeight || 700;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fit();
  window.addEventListener('resize', fit, { passive: true });
  if (reduced) return { pulse() {} };

  new IntersectionObserver((es) => {
    visible = es[0]?.isIntersecting ?? false;
    if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }, { threshold: 0.02 }).observe(canvas);

  function loop(now) {
    if (!visible || document.hidden) { raf = 0; return; }
    const dt = now - last;
    if (dt >= 28) {
      last = now;
      const step = Math.min(dt, 64) * 0.001;
      t += step;
      flash = Math.max(0, flash - step * 1.4);

      ctx.clearRect(0, 0, w, h);

      // Drifting nocturnal silver-white foam filaments
      for (let i = 0; i < 7; i++) {
        const baseY = h * (0.18 + i * 0.11);
        ctx.beginPath();
        for (let s = 0; s <= 60; s++) {
          const u = s / 60;
          const x = u * w;
          const y = baseY + Math.sin(u * Math.PI * 2.5 + t * 0.45 + i) * 14 + Math.cos(u * 9 - t * 0.7) * 4;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const a = 0.05 + (i === 3 ? 0.07 : 0) + flash * 0.08;
        ctx.strokeStyle = i === 3 ? `rgba(224, 192, 112, ${a.toFixed(3)})` : `rgba(240, 244, 255, ${a.toFixed(3)})`;
        ctx.lineWidth = i === 3 ? 1.4 : 1;
        ctx.stroke();
      }

      // Expanding quantum vacuum interference ellipses
      for (const r of rings) {
        r.phase = (r.phase + step * r.speed) % 1;
        const rx = (0.04 + r.phase * 0.34) * Math.min(w, 1280);
        const ry = rx * 0.3;
        const alpha = Math.sin(r.phase * Math.PI) * (0.28 + flash * 0.22);
        ctx.beginPath();
        ctx.ellipse(r.x * w, r.y * h, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = r.indigo
          ? `rgba(224, 192, 112, ${alpha.toFixed(3)})`
          : `rgba(240, 244, 255, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = r.indigo ? 1.4 : 1;
        ctx.stroke();
      }
    }
    raf = requestAnimationFrame(loop);
  }

  return {
    pulse() { flash = 1.0; },
  };
}

export function initInteractiveStillWater(canvas, sectionEl) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;

  let w = 1200, h = 650, visible = false, raf = 0, last = 0, lastDrop = 0;

  const ripples = [
    { x: 0.56, y: 0.56, phase: 0.1, speed: 0.11, maxScale: 0.3, indigo: false },
    { x: 0.42, y: 0.52, phase: 0.55, speed: 0.09, maxScale: 0.26, indigo: true },
    { x: 0.64, y: 0.62, phase: 0.82, speed: 0.1, maxScale: 0.22, indigo: false },
  ];
  const userRipples = [];

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = canvas.clientWidth || 1200;
    h = canvas.clientHeight || 650;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fit();
  window.addEventListener('resize', fit, { passive: true });

  // Interactive zen water touch: moving or clicking drops real concentric sumi-ink ripples!
  function spawnUserRipple(e, strong = false) {
    const now = performance.now();
    if (!strong && now - lastDrop < 190) return;
    lastDrop = now;
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / Math.max(r.width, 1);
    const y = (e.clientY - r.top) / Math.max(r.height, 1);
    userRipples.push({ x, y, phase: 0, speed: strong ? 0.32 : 0.26, maxScale: strong ? 0.26 : 0.16, indigo: strong });
    if (userRipples.length > 14) userRipples.shift();
  }

  sectionEl?.addEventListener('pointermove', (e) => visible && spawnUserRipple(e, false), { passive: true });
  sectionEl?.addEventListener('pointerdown', (e) => visible && spawnUserRipple(e, true), { passive: true });

  new IntersectionObserver((es) => {
    visible = es[0]?.isIntersecting ?? false;
    if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }, { threshold: 0.02 }).observe(canvas);

  function loop(now) {
    if (!visible || document.hidden) { raf = 0; return; }
    const dt = now - last;
    if (dt >= 26) {
      last = now;
      const step = Math.min(dt, 60) * 0.001;
      ctx.clearRect(0, 0, w, h);
      const baseDim = Math.min(w, 1280);

      for (const rp of ripples) {
        rp.phase = (rp.phase + step * rp.speed) % 1;
        const rx = (0.03 + rp.phase * rp.maxScale) * baseDim;
        const ry = rx * 0.28;
        const a = Math.sin(rp.phase * Math.PI) * 0.26;
        ctx.beginPath();
        ctx.ellipse(rp.x * w, rp.y * h, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = rp.indigo ? `rgba(182, 139, 53, ${a.toFixed(3)})` : `rgba(10, 10, 12, ${a.toFixed(3)})`;
        ctx.lineWidth = rp.indigo ? 1.4 : 1;
        ctx.stroke();
      }

      for (let i = userRipples.length - 1; i >= 0; i--) {
        const ur = userRipples[i];
        ur.phase += step * ur.speed;
        if (ur.phase >= 1) {
          userRipples.splice(i, 1);
          continue;
        }
        const rx = (0.015 + ur.phase * ur.maxScale) * baseDim;
        const ry = rx * 0.3;
        const a = (1 - ur.phase) * (ur.indigo ? 0.45 : 0.26);
        ctx.beginPath();
        ctx.ellipse(ur.x * w, ur.y * h, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = ur.indigo ? `rgba(182, 139, 53, ${a.toFixed(3)})` : `rgba(10, 10, 12, ${a.toFixed(3)})`;
        ctx.lineWidth = ur.indigo ? 1.5 : 1;
        ctx.stroke();
      }
    }
    raf = requestAnimationFrame(loop);
  }
}
