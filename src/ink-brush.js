// 1. PASSIVE SCROLL-VELOCITY TRACKER (Zero scroll hijack!)
//    Provides smooth decaying scroll energy [0..1] to live water/wave engines.
// 2. GALLERY RETICLE RING CURSOR + WHISPER SUMI-E BRUSH + WATER-DROP CLICK (Desktop pointer-fine only)
//    - Hides native OS cursor (restores text I-beam inside inputs) and renders a crisp 5px center point +
//      30px hairline optical ring with silky inertia and context micro-labels.
//    - Pairs with an ultra-delicate, fast-evaporating (~0.46s) quadratic-smoothed sumi-e brush whisper
//      that paints across open gallery air & canvases (automatically suppresses over UI controls/inputs).
//    - Emits a single concentric water-drop ripple on click.
//    - Auto-sleeps (0 rAF) when pointer settles and trail evaporates; completely off on touch & reduced-motion.

export function createScrollVelocityTracker(onUpdate) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return { getEnergy: () => 0 };

  let lastY = window.scrollY;
  let lastT = performance.now();
  let energy = 0;
  let raf = 0;

  function decay() {
    energy *= 0.89;
    if (energy < 0.004) {
      energy = 0;
      onUpdate?.(0);
      raf = 0;
      return;
    }
    onUpdate?.(energy);
    raf = requestAnimationFrame(decay);
  }

  window.addEventListener(
    'scroll',
    () => {
      const now = performance.now();
      const y = window.scrollY;
      const dt = Math.max(8, now - lastT);
      const v = Math.abs(y - lastY) / dt; // px/ms
      lastY = y;
      lastT = now;
      energy = Math.min(1, Math.max(energy, v * 0.42));
      onUpdate?.(energy);
      if (!raf) raf = requestAnimationFrame(decay);
    },
    { passive: true }
  );

  return { getEnergy: () => energy };
}

export function initGalleryCursor(abyssEl) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !window.matchMedia('(pointer: fine)').matches) return;

  // Whisper sumi-e brush canvas (underneath the reticle ring, zero interference)
  const cv = document.createElement('canvas');
  cv.className = 'gc-brush-canvas';
  cv.setAttribute('aria-hidden', 'true');
  const ctx = cv.getContext('2d');

  const dot = document.createElement('div');
  dot.className = 'gc-dot';
  dot.setAttribute('aria-hidden', 'true');

  const ring = document.createElement('div');
  ring.className = 'gc-ring';
  ring.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.className = 'gc-label';
  ring.appendChild(label);

  document.body.append(cv, dot, ring);

  let cw = window.innerWidth;
  let ch = window.innerHeight;
  function fitCanvas() {
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    cw = window.innerWidth;
    ch = window.innerHeight;
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  fitCanvas();
  window.addEventListener('resize', fitCanvas, { passive: true });

  let tx = -120;
  let ty = -120;
  let rx = -120;
  let ry = -120;
  let lastBx = 0;
  let lastBy = 0;
  let hasLastB = false;
  let strokeId = 0;
  let visible = false;
  let raf = 0;
  let lastTick = performance.now();
  const pts = [];

  function detectContext(target, clientY) {
    let overDark = false;
    let overText = false;
    let overControl = false;
    let overStill = false;

    if (target instanceof Element) {
      if (target.closest('.abyss, .ca-pill, .gm-backdrop, .btn-primary')) {
        overDark = true;
      }
      if (target.closest('input[type="text"], input[type="search"], input:not([type]), textarea')) {
        overText = true;
      }
      if (target.closest('a, button, summary, input, textarea, [role="button"], .nav, .ca-dock')) {
        overControl = true;
      }
      if (target.closest('.cine-still')) {
        overStill = true;
      }
    }
    if (!overDark && ['room', 'push', 'crossing'].includes(document.documentElement.dataset.introState || '')) {
      overDark = true;
    }
    if (!overDark && abyssEl) {
      const r = abyssEl.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) overDark = true;
    }

    dot.classList.toggle('is-dark', overDark);
    ring.classList.toggle('is-dark', overDark);
    dot.classList.toggle('is-text', overText);
    ring.classList.toggle('is-text', overText);

    let mode = '';
    let tag = '';
    if (!overText && target instanceof Element) {
      if (target.closest('.wall-card, .wave-print-canvas, #inspectGalleryBtn')) {
        mode = 'focus';
        tag = 'INSPECT';
      } else if (target.closest('#collapseBtn, .nav-cta')) {
        mode = 'focus';
        tag = 'COLLAPSE';
      } else if (target.closest('.intro-skip')) {
        mode = 'focus';
        tag = 'SKIP';
      } else if (target.closest('#menuToggleBtn')) {
        mode = 'focus';
        tag = 'INDEX';
      } else if (target.closest('.rig-btn')) {
        mode = 'focus';
        tag = 'RIG';
      } else if (target.closest('#recomputeChainBtn, #tamperChainBtn, .chain-card')) {
        mode = 'focus';
        tag = 'VERIFY';
      } else if (target.closest('#callBeaconLiveBtn, #callMcpLiveBtn')) {
        mode = 'focus';
        tag = 'PROBE';
      } else if (target.closest('.cine-still')) {
        mode = 'focus';
        const stillEl = target.closest('.cine-still');
        const r = stillEl.getBoundingClientRect();
        const waterLine = Number(document.getElementById('stillCanvas')?.dataset.waterLinePx) || r.height * 0.54;
        tag = clientY - r.top < waterLine ? 'DROP' : 'WAVE';
      } else if (target.closest('.footer-logo-canvas')) {
        mode = 'focus';
        tag = 'DISTURB';
      } else if (target.closest('.abyss-threshold')) {
        mode = 'focus';
        tag = 'DRIFT';
      } else if (target.closest('a, button, summary, [role="button"]')) {
        mode = 'hover';
      }
    }

    ring.classList.toggle('is-hover', mode === 'hover' || mode === 'focus');
    ring.classList.toggle('is-focus', mode === 'focus');
    if (label.textContent !== tag) label.textContent = tag;
    return { overDark, overText, overControl, overStill };
  }

  function renderBrush(dt) {
    if (!ctx) return;
    ctx.clearRect(0, 0, cw, ch);

    for (let i = pts.length - 1; i >= 0; i--) {
      pts[i].age += dt;
      if (pts[i].age >= pts[i].maxAge) pts.splice(i, 1);
    }

    if (pts.length < 3) return;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Quadratic midpoint smoothing for authentic silky fude-brush arcs
    for (let i = 1; i < pts.length - 1; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      if (p0.strokeId !== p1.strokeId || p1.strokeId !== p2.strokeId) continue;
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 110 || Math.hypot(p2.x - p1.x, p2.y - p1.y) > 110) continue;

      const mx0 = (p0.x + p1.x) * 0.5;
      const my0 = (p0.y + p1.y) * 0.5;
      const mx1 = (p1.x + p2.x) * 0.5;
      const my1 = (p1.y + p2.y) * 0.5;

      const life = 1 - p1.age / p1.maxAge;
      const easeLife = life * life;
      // Soft wide wet-ink wash halo
      const washAlpha = easeLife * (p1.indigo ? 0.14 : 0.11);
      const rgb = p1.indigo
        ? p1.dark
          ? '224,192,112'
          : '182,139,53'
        : p1.dark
          ? '236,242,255'
          : '10,10,12';

      ctx.strokeStyle = `rgba(${rgb}, ${washAlpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.5, p1.w * easeLife * 1.45);
      ctx.beginPath();
      ctx.moveTo(mx0, my0);
      ctx.quadraticCurveTo(p1.x, p1.y, mx1, my1);
      ctx.stroke();

      // Razor-fine dry-brush core filament inside the wash
      ctx.strokeStyle = `rgba(${rgb}, ${(washAlpha * 1.45).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.35, p1.w * easeLife * 0.45);
      ctx.beginPath();
      ctx.moveTo(mx0, my0);
      ctx.quadraticCurveTo(p1.x, p1.y, mx1, my1);
      ctx.stroke();
    }
  }

  function step(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) * 0.001));
    lastTick = now;

    rx += (tx - rx) * 0.18;
    ry += (ty - ry) * 0.18;
    ring.style.transform = `translate3d(${rx.toFixed(1)}px, ${ry.toFixed(1)}px, 0)`;

    renderBrush(dt);

    const ringMoving = Math.abs(tx - rx) + Math.abs(ty - ry) > 0.18;
    if ((ringMoving || pts.length > 0) && !document.hidden) {
      raf = requestAnimationFrame(step);
    } else {
      rx = tx;
      ry = ty;
      ring.style.transform = `translate3d(${rx.toFixed(1)}px, ${ry.toFixed(1)}px, 0)`;
      if (ctx) ctx.clearRect(0, 0, cw, ch);
      raf = 0;
    }
  }

  let lastOverDark = false;

  window.addEventListener(
    'pointermove',
    (e) => {
      tx = e.clientX;
      ty = e.clientY;
      dot.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;

      if (!visible) {
        visible = true;
        document.documentElement.classList.add('has-gallery-cursor');
        rx = tx;
        ry = ty;
        ring.style.transform = `translate3d(${rx.toFixed(1)}px, ${ry.toFixed(1)}px, 0)`;
        dot.classList.add('on');
        ring.classList.add('on');
      }

      const { overDark, overText, overControl, overStill } = detectContext(e.target, ty);
      lastOverDark = overDark;

      if (overStill) {
        // Plate IV owns its own falling raindrops & water ripples; keep its sky free of cursor brush trails
        if (pts.length > 0) {
          pts.length = 0;
          if (ctx) ctx.clearRect(0, 0, cw, ch);
        }
        hasLastB = false;
        strokeId++;
      } else if (overText || overControl) {
        hasLastB = false;
        strokeId++;
      } else {
        // Paint delicate fude brush whisper over open gallery space & canvases (suppress over buttons/inputs/Plate IV)
        const dist = hasLastB ? Math.hypot(tx - lastBx, ty - lastBy) : 0;
        lastBx = tx;
        lastBy = ty;
        hasLastB = true;

        if (dist >= 3.0) {
          const w = Math.max(0.7, Math.min(2.9, 3.1 - dist * 0.055));
          pts.push({
            x: tx,
            y: ty,
            w,
            age: 0,
            maxAge: 0.46,
            dark: overDark,
            indigo: dist > 22,
            strokeId,
          });
          if (pts.length > 34) pts.shift();
        }
      }

      if (!raf) {
        lastTick = performance.now();
        raf = requestAnimationFrame(step);
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      ring.classList.add('is-pressed');
      if (e.target instanceof Element && e.target.closest('.cine-still')) return;

      const drop = document.createElement('span');
      drop.className = lastOverDark ? 'gc-drop is-dark' : 'gc-drop';
      drop.setAttribute('aria-hidden', 'true');
      drop.style.left = `${e.clientX}px`;
      drop.style.top = `${e.clientY}px`;
      document.body.appendChild(drop);
      drop.addEventListener('animationend', () => drop.remove(), { once: true });
    },
    { passive: true }
  );

  window.addEventListener(
    'pointerup',
    () => {
      ring.classList.remove('is-pressed');
    },
    { passive: true }
  );

  document.addEventListener('pointerleave', () => {
    visible = false;
    hasLastB = false;
    dot.classList.remove('on');
    ring.classList.remove('on');
  });
}
