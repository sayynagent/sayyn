// LIVING INTERACTIVE INK-PARTICLE WORDMARK ("SAYYN") IN FOOTER
// Samples Schibsted Grotesk letterforms into ~1,600 fluid sumi-e ink particles:
//   - Idle: gentle wet-ink wave ripples smoothly across S A Y Y N
//   - Pointer hover: particles swirl apart like ink in water, flashing Prussian Indigo along the wake,
//     then gracefully collapse back into crisp letterform equilibrium.
//   - Click / tap: triggers a radial Collapse Shockwave across the entire wordmark (+ water chime if Sound On).
// Respects prefers-reduced-motion (1 sharp static frame, 0 rAF), document.hidden, and IntersectionObserver.

import { isSoundEnabled, playWaterDrop } from './sound.js';

export function initFooterWordmark(canvas) {
  const noop = { setScrollVelocity() {} };
  if (!canvas) return noop;
  const ctx = canvas.getContext('2d');
  if (!ctx) return noop;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 1100;
  let h = 230;
  let particles = [];
  let visible = false;
  let raf = 0;
  let t = 0;
  let last = 0;
  let scrollVel = 0;
  let mouse = { x: -9999, y: -9999, active: false };
  let shock = { x: 0, y: 0, r: 0, active: false };

  function buildParticles() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(300, canvas.clientWidth || 1100);
    h = Math.max(120, Math.round(Math.min(240, w * 0.21)));
    canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Offscreen sample canvas
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d', { willReadFrequently: true });
    const fontSize = Math.round(Math.min(w * 0.165, h * 0.82));
    octx.fillStyle = '#0A0A0C';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.font = `700 ${fontSize}px "Schibsted Grotesk", system-ui, sans-serif`;
    // Subtle generous tracking via manual letter placement
    const word = 'SAYYN';
    const gap = fontSize * 0.11;
    const widths = [...word].map((ch) => octx.measureText(ch).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (word.length - 1);
    let cursorX = (w - totalW) / 2;
    [...word].forEach((ch, idx) => {
      octx.fillText(ch, cursorX + widths[idx] / 2, h * 0.52);
      cursorX += widths[idx] + gap;
    });

    const img = octx.getImageData(0, 0, w, h).data;
    const step = w < 520 ? 4 : w < 900 ? 5 : 6;
    const next = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const a = img[(y * w + x) * 4 + 3];
        if (a > 120) {
          next.push({
            ox: x,
            oy: y,
            x,
            y,
            vx: 0,
            vy: 0,
            size: (w < 520 ? 1.45 : 1.95) + ((x * 7 + y * 13) % 10) * 0.09,
            seed: ((x * 31 + y * 17) % 100) / 100,
            energy: 0,
          });
        }
      }
    }
    particles = next;
    draw(0);
  }

  function draw(dt) {
    ctx.clearRect(0, 0, w, h);

    if (shock.active) {
      shock.r += dt * 780;
      if (shock.r > w * 1.15) shock.active = false;
    }

    const radius = w < 520 ? 78 : 118;
    const radiusSq = radius * radius;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];

      if (!reduced) {
        // Gentle idle liquid sumi-ink breathing wave across the wordmark
        const waveGain = 1 + scrollVel * 2.2;
        const breathX = Math.sin(t * 1.15 + p.ox * 0.012 + p.seed * 3.0) * 1.1 * waveGain;
        const breathY = Math.cos(t * 1.35 + p.ox * 0.016) * 1.65 * waveGain;
        const tx = p.ox + breathX;
        const ty = p.oy + breathY;

        // Pointer magnetic ink-swirl repulsion
        if (mouse.active) {
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < radiusSq && dSq > 0.01) {
            const d = Math.sqrt(dSq);
            const force = (1 - d / radius) * 6.8;
            // Radial push + subtle tangential swirl like ink in water
            p.vx += ((dx / d) * force - (dy / d) * force * 0.35) * (dt * 60);
            p.vy += ((dy / d) * force + (dx / d) * force * 0.35) * (dt * 60);
            p.energy = Math.min(1, p.energy + 0.22);
          }
        }

        // Click collapse shockwave ring
        if (shock.active) {
          const dx = p.x - shock.x;
          const dy = p.y - shock.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          const band = Math.abs(d - shock.r);
          if (band < 36) {
            const k = (1 - band / 36) * 8.5;
            p.vx += (dx / d) * k * (dt * 60);
            p.vy += (dy / d) * k * (dt * 60);
            p.energy = Math.min(1, p.energy + 0.65);
          }
        }

        // Spring collapse back into equilibrium letterform
        p.vx += (tx - p.x) * 0.085;
        p.vy += (ty - p.y) * 0.085;
        p.vx *= 0.84;
        p.vy *= 0.84;
        p.x += p.vx;
        p.y += p.vy;
        p.energy = Math.max(0, p.energy - dt * 1.45);
      }

      // Color shifts smoothly from carbon sumi ink (#0A0A0C) to Prussian Indigo (#B68B35) when energized
      const e = p.energy;
      if (e > 0.03) {
        const r = Math.round(10 + e * (182 - 10));
        const g = Math.round(10 + e * (139 - 10));
        const b = Math.round(12 + e * (53 - 12));
        ctx.fillStyle = `rgba(${r},${g},${b},${(0.86 + e * 0.14).toFixed(2)})`;
      } else {
        ctx.fillStyle = 'rgba(10, 10, 12, 0.9)';
      }

      const sz = p.size * (1 + e * 0.55);
      ctx.beginPath();
      ctx.arc(p.x, p.y, sz * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle expanding ring stroke on click
    if (shock.active) {
      const a = Math.max(0, 1 - shock.r / (w * 0.9)) * 0.35;
      ctx.beginPath();
      ctx.arc(shock.x, shock.y, shock.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(182, 139, 53, ${a.toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  let built = false;
  let buildPending = false;
  const ensureBuilt = () => {
    if (built || buildPending) return;
    buildPending = true;
    (document.fonts?.ready || Promise.resolve()).then(() => {
      if (built) return;
      built = true;
      buildParticles();
    });
  };

  if (reduced) {
    ensureBuilt();
  }

  let rzTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      if (!built) return;
      clearTimeout(rzTimer);
      rzTimer = setTimeout(buildParticles, 160);
    },
    { passive: true }
  );

  if (reduced) return noop;

  const prebuildObs = new IntersectionObserver(
    (es, obs) => {
      if (es[0]?.isIntersecting) {
        obs.disconnect();
        ensureBuilt();
      }
    },
    { rootMargin: '500px 0px' }
  );
  prebuildObs.observe(canvas);

  canvas.addEventListener(
    'pointermove',
    (e) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      mouse.active = true;
    },
    { passive: true }
  );

  canvas.addEventListener('pointerleave', () => {
    mouse.active = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    shock = { x: e.clientX - r.left, y: e.clientY - r.top, r: 6, active: true };
    if (isSoundEnabled()) playWaterDrop(true);
  });

  let hasEntered = false;
  new IntersectionObserver(
    (es) => {
      visible = es[0]?.isIntersecting ?? false;
      if (visible) {
        ensureBuilt();
        if (!hasEntered && !reduced) {
          hasEntered = true;
          shock = { x: w * 0.5, y: h * 0.5, r: 0, active: true };
        }
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(loop);
        }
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

  function loop(now) {
    if (!visible || document.hidden) {
      raf = 0;
      return;
    }
    const dt = now - last;
    if (dt >= 22) {
      last = now;
      const step = Math.min(dt, 50) * 0.001;
      t += step;
      scrollVel *= 0.92;
      draw(step);
    }
    raf = requestAnimationFrame(loop);
  }

  return {
    setScrollVelocity(v) {
      scrollVel = Math.max(scrollVel, Math.max(0, Math.min(1, v)));
    },
  };
}
