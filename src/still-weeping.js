// PLATE IV · WEEPING STILL WATER ENGINE (TWO-ZONE + FALLING SKY DROP + HEADLINE-PROTECTED)
// Strictly honors the Plate IV vertical boundary:
//   - Upper Sky Zone (clickY < waterLinePx): clicking spawns a visible sumi-e + Prussian Indigo
//     teardrop that falls with gravity from the click point down to the water line, then erupts
//     into a 3-ring concentric ripple cluster + splash crown strictly below waterLinePx.
//   - Lower Water Zone (clickY >= waterLinePx): clicking produces an undulating calligraphic
//     sumi-e ink wave swell radiating horizontally from the click point.
//   - Idle: calm autonomous falling teardrops (1.2-2.5s cadence, sometimes paired) that fall from
//     the sky -> splash crown -> concentric rings strictly below waterLinePx (no audio on idle).
//   - Double-locked constraint: falling drop terminates at impactY >= waterLinePx + ry + 10, and
//     all ripples/waves/splashes render inside a hard ctx.clip() below waterLinePx.
//   - Respects prefers-reduced-motion (1 crisp static frame, 0 rAF), document.hidden, IntersectionObserver.

import { isSoundEnabled, playMorphChime, playWaterDrop } from './sound.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function initWeepingStillWater({ canvas, sectionEl, imgEl }) {
  if (!canvas) return { setScrollVelocity() {}, setScroll() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { setScrollVelocity() {}, setScroll() {} };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 1200;
  let h = 680;
  let waterLinePx = 370;
  let headlineBottomPx = 290;
  let textBottomPx = 344;
  let visible = false;
  let raf = 0;
  let t = 0;
  let last = 0;
  let scrollVel = 0;
  let scrollProg = 0.5;
  let targetScrollProg = 0.5;
  let pointerHover = { x: 0.5, y: 0.72, active: false };
  let nextIdleDropAt = 0.45;
  let ambientDropsSpawned = 0;
  let ambientDropsImpacted = 0;
  const pendingAmbientDrops = [];

  // Active falling droplets (autonomous ambient + upper-sky clicks: sky -> water line)
  const fallingDrops = [];
  // Concentric raindrop rings (strictly clamped below waterLinePx)
  const ripples = [];
  // Short-lived vertical splash crowns at drop impact (strictly below waterLinePx)
  const splashes = [];
  // Calligraphic ink wave swell impulses from lower-zone clicks
  const waves = [];

  // 11 horizontal water ink ribbons spanning waterLinePx + 18 .. h - 14
  const ribbons = Array.from({ length: 11 }, (_, i) => ({
    uY: i / 10,
    amp: 2.0 + (i % 4) * 0.65,
    freq: 2.1 + i * 0.34,
    speed: 0.42 + (i % 3) * 0.12,
    alpha: i === 4 ? 0.42 : 0.10 + (1 - Math.abs(i / 10 - 0.45)) * 0.22,
    indigo: i === 4,
    width: i === 4 ? 1.55 : 0.85 + (1 - Math.abs(i / 10 - 0.42)) * 0.9,
  }));

  function computeWaterLine() {
    if (!sectionEl) {
      waterLinePx = Math.round(h * 0.54);
      headlineBottomPx = Math.round(h * 0.38);
      textBottomPx = Math.round(h * 0.48);
    } else {
      const secRect = sectionEl.getBoundingClientRect();
      const copyEl = sectionEl.querySelector('.cine-copy');
      const headEl = sectionEl.querySelector('.cine-statement');
      const subEl = sectionEl.querySelector('.cine-sub');

      const headBot = headEl ? headEl.getBoundingClientRect().bottom - secRect.top : h * 0.35;
      const copyBot = copyEl ? copyEl.getBoundingClientRect().bottom - secRect.top : h * 0.46;
      const subBot = subEl ? subEl.getBoundingClientRect().bottom - secRect.top : copyBot;

      headlineBottomPx = Math.round(headBot);
      textBottomPx = Math.round(Math.max(copyBot, headBot, subBot));
      const clearance = h < 420 ? 14 : 26;
      waterLinePx = Math.round(clamp(Math.max(h * 0.52, textBottomPx + clearance), h * 0.46, h * 0.70));
    }

    canvas.dataset.waterLinePx = String(waterLinePx);
    canvas.dataset.headlineBottomPx = String(headlineBottomPx);
    canvas.dataset.textBottomPx = String(textBottomPx);
  }

  function maxRxForRipple(strong) {
    const isNarrow = w < 640;
    if (isNarrow) return strong ? 42 + Math.random() * 14 : 26 + Math.random() * 12;
    return strong ? 76 + Math.random() * 26 : 44 + Math.random() * 24;
  }

  function clampRippleY(desiredYNorm, maxRx) {
    const maxRy = maxRx * 0.24;
    const minCy = waterLinePx + maxRy + 6;
    const maxCy = Math.max(minCy, h - maxRy - 8);
    return clamp(desiredYNorm * h, minCy, maxCy) / Math.max(h, 1);
  }

  function spawnDropCluster(
    xNorm,
    { strong = false, yNormHint = null, impactYPx = null, baseMaxRx = null, withSplash = strong } = {}
  ) {
    const x = clamp(xNorm, 0.05, 0.95);
    const lowerH = Math.max(40, h - waterLinePx);
    const resolvedMaxRx = baseMaxRx ?? maxRxForRipple(strong);
    const defaultYNorm =
      impactYPx !== null
        ? impactYPx / Math.max(h, 1)
        : (waterLinePx + resolvedMaxRx * 0.24 + 14 + Math.random() * Math.min(36, lowerH * 0.28)) / Math.max(h, 1);
    const yNorm = clampRippleY(yNormHint ?? defaultYNorm, resolvedMaxRx);

    const ringCount = strong ? 3 : 2;
    for (let i = 0; i < ringCount; i++) {
      const maxRx = resolvedMaxRx * (1 - i * 0.14);
      ripples.push({
        x,
        y: clampRippleY(yNorm, maxRx),
        phase: -i * 0.10,
        speed: strong ? 0.40 : 0.22,
        maxRx,
        indigo: strong ? i === 1 : i === 0 && Math.random() < 0.35,
        strong,
      });
    }

    if (withSplash) {
      splashes.push({
        x,
        y: clampRippleY(yNorm, resolvedMaxRx),
        phase: 0,
        speed: strong ? 2.5 : 2.2,
        scale: strong ? 1.0 : 0.78,
      });
    }

    while (ripples.length > 26) ripples.shift();
    while (splashes.length > 8) splashes.shift();
  }

  function spawnFallingDrop({ xNorm, startY, strong = false, source = 'ambient' }) {
    const xClampedNorm = clamp(xNorm, 0.06, 0.94);
    const baseMaxRx = maxRxForRipple(strong);
    const maxRy = baseMaxRx * 0.24;
    const impactY = clamp(waterLinePx + maxRy + 12, waterLinePx + 24, Math.max(waterLinePx + 28, h - maxRy - 10));
    const clampedStartY = clamp(startY, 8, Math.max(8, waterLinePx - 14));
    const isClick = source === 'click';

    const drop = {
      x: clamp(xClampedNorm * w, 12, w - 12),
      xNorm: xClampedNorm,
      startY: clampedStartY,
      y: clampedStartY,
      vy: isClick ? 190 : 115 + Math.random() * 45,
      g: isClick ? 1850 : 1080 + Math.random() * 240,
      impactY,
      baseMaxRx,
      strong,
      source,
    };

    fallingDrops.push(drop);
    while (fallingDrops.length > 14) fallingDrops.shift();

    if (source === 'ambient') {
      ambientDropsSpawned++;
      canvas.dataset.ambientDropsSpawned = String(ambientDropsSpawned);
    }
    return drop;
  }

  function spawnWaveSwell(xNorm, clickYPx) {
    const x = clamp(xNorm, 0.04, 0.96);
    const yPx = clamp(clickYPx, waterLinePx + 24, Math.max(waterLinePx + 24, h - 18));
    waves.push({
      x,
      yNorm: yPx / Math.max(h, 1),
      age: 0,
      duration: 2.4,
      amp: w < 640 ? 15 : 26,
    });
    while (waves.length > 6) waves.shift();
  }

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    w = canvas.clientWidth || sectionEl?.clientWidth || 1200;
    h = canvas.clientHeight || sectionEl?.clientHeight || 680;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    computeWaterLine();
    // Re-clamp existing ripples after resize so none can ever cross above waterLinePx
    for (const rp of ripples) {
      rp.y = clampRippleY(rp.y, rp.maxRx);
    }
  }

  fit();
  canvas.dataset.ambientDropsSpawned = '0';
  canvas.dataset.ambientDropsImpacted = '0';
  canvas.dataset.activeAmbientDrops = '0';
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      fit();
      draw(0);
    });
  }
  window.addEventListener(
    'resize',
    () => {
      fit();
      draw(0);
    },
    { passive: true }
  );

  // Seed 2 calm autonomous ripples cleanly below the water line
  spawnDropCluster(0.36, { strong: false, yNormHint: (waterLinePx + 42) / Math.max(h, 1) });
  spawnDropCluster(0.64, { strong: false, yNormHint: (waterLinePx + 74) / Math.max(h, 1) });
  ripples.forEach((rp, idx) => {
    rp.phase = (idx * 0.27) % 0.68;
  });

  function ensureAnimating() {
    if (reduced) return;
    visible = true;
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
  }

  function handlePointerDown(e) {
    const targetRect = canvas.getBoundingClientRect();
    const r = targetRect.width > 0 && targetRect.height > 0 ? targetRect : sectionEl?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return;

    if (Math.abs(r.width - w) > 2 || Math.abs(r.height - h) > 2) {
      fit();
    } else {
      computeWaterLine();
    }

    const clickXPx = e.clientX - r.left;
    const clickYPx = e.clientY - r.top;
    const clickXNorm = clamp(clickXPx / Math.max(r.width, 1), 0.04, 0.96);

    canvas.dataset.lastClickX = String(Math.round(clickXNorm * w));
    canvas.dataset.lastClickY = String(Math.round(clickYPx));

    if (clickYPx < waterLinePx) {
      // UPPER SKY REGION -> Visible falling teardrop from click point down to water line, then rings
      canvas.dataset.lastZone = 'upper';
      if (reduced) {
        canvas.dataset.lastResponse = 'raindrop-ripples';
        canvas.dataset.lastDropState = 'impacted';
        spawnDropCluster(clickXNorm, { strong: true });
        if (isSoundEnabled()) playWaterDrop(true);
        draw(0);
        return;
      }

      const drop = spawnFallingDrop({
        xNorm: clickXNorm,
        startY: clickYPx,
        strong: true,
        source: 'click',
      });

      canvas.dataset.lastResponse = 'falling-drop';
      canvas.dataset.lastDropState = 'falling';
      canvas.dataset.activeDrops = String(fallingDrops.length);
      canvas.dataset.lastDropStartY = String(Math.round(drop.startY));
      canvas.dataset.lastDropY = String(Math.round(drop.startY));

      ensureAnimating();
      draw(0);
    } else {
      // LOWER WATER REGION -> Calligraphic Ink Wave Swell around click point
      canvas.dataset.lastZone = 'lower';
      canvas.dataset.lastResponse = 'wave-swell';
      spawnWaveSwell(clickXNorm, clickYPx);
      if (isSoundEnabled()) playMorphChime('NO');

      if (reduced) draw(0);
      else {
        ensureAnimating();
        draw(0);
      }
    }
  }

  sectionEl?.addEventListener('pointerdown', handlePointerDown, { passive: true });
  sectionEl?.addEventListener(
    'pointermove',
    (e) => {
      if (!visible || !sectionEl) return;
      const r = sectionEl.getBoundingClientRect();
      const py = e.clientY - r.top;
      if (py >= waterLinePx) {
        pointerHover.x = clamp((e.clientX - r.left) / Math.max(r.width, 1), 0.04, 0.96);
        pointerHover.y = clamp(py / Math.max(r.height, 1), 0.5, 0.98);
        pointerHover.active = true;
      } else {
        pointerHover.active = false;
      }
    },
    { passive: true }
  );
  sectionEl?.addEventListener('pointerleave', () => {
    pointerHover.active = false;
  });

  function drawFallingDrop(d) {
    const x = d.x;
    const y = d.y;
    const s = d.strong ? 1 : 0.88;
    const speedFrac = clamp((d.vy - 180) / 850, 0, 1);
    const tailLen = (14 + speedFrac * 24) * s;
    const tipY = Math.max(4, y - tailLen);

    ctx.save();
    // Velocity wake filament above the falling droplet
    if (y - 5 > tipY) {
      const grad = ctx.createLinearGradient(x, tipY, x, y);
      grad.addColorStop(0, 'rgba(182, 139, 53, 0)');
      grad.addColorStop(0.55, 'rgba(182, 139, 53, 0.28)');
      grad.addColorStop(1, 'rgba(10, 10, 12, 0.65)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.5 * s;
      ctx.beginPath();
      ctx.moveTo(x, tipY);
      ctx.lineTo(x, y - 4);
      ctx.stroke();
    }

    // Tapered sumi-ink teardrop silhouette with Prussian Indigo accent
    const rx = 3.4 * s;
    const bodyH = (11 + speedFrac * 3.5) * s;
    ctx.beginPath();
    ctx.moveTo(x, y - bodyH);
    ctx.bezierCurveTo(x + rx * 0.45, y - bodyH * 0.42, x + rx, y - rx * 0.55, x + rx, y);
    ctx.arc(x, y, rx, 0, Math.PI, false);
    ctx.bezierCurveTo(x - rx, y - rx * 0.55, x - rx * 0.45, y - bodyH * 0.42, x, y - bodyH);
    ctx.closePath();

    ctx.fillStyle = '#0A0A0C';
    ctx.fill();
    ctx.lineWidth = 1.1 * s;
    ctx.strokeStyle = 'rgba(182, 139, 53, 0.72)';
    ctx.stroke();

    // Tiny crisp highlight inside the bead
    ctx.fillStyle = 'rgba(250, 250, 250, 0.85)';
    ctx.beginPath();
    ctx.arc(x - 1.0 * s, y - 0.6 * s, 1.05 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw(step) {
    ctx.clearRect(0, 0, w + 2, h + 2);

    // Subtle liquid reflection breath on underlying painting (+ sympathetic wave heave)
    let waveEnergy = 0;
    for (const wv of waves) {
      const p = wv.age / wv.duration;
      waveEnergy += Math.sin(p * Math.PI) * (1 - p * 0.4);
    }
    if (imgEl && !reduced) {
      const swayX = Math.sin(t * 0.42) * 5 + Math.sin(t * 2.2) * Math.min(1, waveEnergy) * 4;
      const swayY = Math.cos(t * 0.35) * 3.5 + Math.cos(t * 1.9) * Math.min(1, waveEnergy) * 3 + (scrollProg - 0.5) * 10;
      const sc = 1.035 + Math.sin(t * 0.28) * 0.01;
      imgEl.style.transform = `translate3d(${swayX.toFixed(1)}px, ${swayY.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
    }

    // 0. PRE-CLIP SKY PASS: autonomous ambient drops + upper-sky click drops falling to the water line
    let activeAmbient = 0;
    for (let i = fallingDrops.length - 1; i >= 0; i--) {
      const d = fallingDrops[i];
      if (!reduced && step > 0) {
        d.vy += d.g * step;
        d.y += d.vy * step;
      }
      if (d.y >= d.impactY) {
        fallingDrops.splice(i, 1);
        spawnDropCluster(d.xNorm, {
          strong: d.strong,
          impactYPx: d.impactY,
          baseMaxRx: d.baseMaxRx,
          withSplash: true,
        });
        if (d.source === 'click') {
          canvas.dataset.lastDropState = 'impacted';
          canvas.dataset.lastResponse = 'drop-and-rings';
          canvas.dataset.lastDropY = String(Math.round(d.impactY));
          if (isSoundEnabled()) playWaterDrop(true);
        } else {
          ambientDropsImpacted++;
          canvas.dataset.ambientDropsImpacted = String(ambientDropsImpacted);
        }
        continue;
      }
      drawFallingDrop(d);
      if (d.source === 'click') {
        canvas.dataset.lastDropY = String(Math.round(d.y));
      } else {
        activeAmbient++;
        canvas.dataset.lastAmbientDropX = String(Math.round(d.x));
        canvas.dataset.lastAmbientDropY = String(Math.round(d.y));
      }
    }
    canvas.dataset.activeDrops = String(fallingDrops.length);
    canvas.dataset.activeAmbientDrops = String(activeAmbient);

    // HARD CLIPPING PLANE: water ribbons, impact splashes, and concentric rings stay strictly below waterLinePx
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, waterLinePx, w, Math.max(0, h - waterLinePx));
    ctx.clip();

    // 1. Layered calligraphic water ribbons + Lower-zone Wave Swells
    const ribbonTop = waterLinePx + 18;
    const ribbonSpan = Math.max(36, h - ribbonTop - 16);
    const steps = w < 640 ? 48 : 84;

    for (let rIdx = 0; rIdx < ribbons.length; rIdx++) {
      const rb = ribbons[rIdx];
      const baseY = ribbonTop + rb.uY * ribbonSpan;
      let swellBoost = 0;

      ctx.beginPath();
      const ptsX = new Float32Array(steps + 1);
      const ptsY = new Float32Array(steps + 1);

      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const px = u * w;
        const env = Math.sin(u * Math.PI);

        // Gentle autonomous idle ripple motion + subtle scroll-coupled phase
        let py =
          baseY +
          Math.sin(u * Math.PI * rb.freq + t * rb.speed + rIdx * 0.4 + (scrollProg - 0.5) * 1.15) * rb.amp * env +
          Math.cos(u * Math.PI * 4.2 - t * 0.36 + rIdx) * (rb.amp * 0.35) * env;

        // Subtle pointer presence on lower water
        if (pointerHover.active && !reduced) {
          const pdx = u - pointerHover.x;
          const pdy = baseY / Math.max(h, 1) - pointerHover.y;
          const pWeight = Math.exp(-(pdx * pdx * 38 + pdy * pdy * 24));
          py += Math.sin(pdx * 26 - t * 2.2) * 3.2 * pWeight;
        }

        // Active Lower-Zone Wave Swell Impulses radiating horizontally from click X
        for (const wv of waves) {
          const p = wv.age / wv.duration;
          const fade = Math.sin(p * Math.PI) * (1 - p * 0.35);
          const dx = u - wv.x;
          const dy = baseY / Math.max(h, 1) - wv.yNorm;
          const yWeight = Math.exp(-(dy * dy) * 34);
          const front = p * 0.56;
          const distX = Math.hypot(dx, 0.028);
          const packet = Math.exp(-Math.pow((distX - front * 0.42) * 5.2, 2));
          const core = Math.exp(-(dx * dx) * 28);
          const waveShape =
            Math.cos(distX * 34 - p * 12.5) * packet * 0.85 -
            Math.sin(p * Math.PI * 1.4) * core * 0.55;

          const disp = waveShape * wv.amp * fade * yWeight;
          py += disp;
          swellBoost = Math.max(swellBoost, Math.abs(disp) / Math.max(1, wv.amp));
        }

        py = Math.max(waterLinePx + 4, py);
        ptsX[s] = px;
        ptsY[s] = py;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }

      // Soft translucent sumi-ink wash under strongly swelling wave crests
      if (swellBoost > 0.16 && rIdx >= 2 && rIdx <= 8) {
        ctx.save();
        ctx.lineTo(w, Math.min(h, baseY + 28));
        ctx.lineTo(0, Math.min(h, baseY + 28));
        ctx.closePath();
        ctx.fillStyle = rb.indigo
          ? `rgba(182, 139, 53, ${(swellBoost * 0.08).toFixed(3)})`
          : `rgba(10, 10, 12, ${(swellBoost * 0.06).toFixed(3)})`;
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          if (s === 0) ctx.moveTo(ptsX[s], ptsY[s]);
          else ctx.lineTo(ptsX[s], ptsY[s]);
        }
      }

      const alpha = Math.min(0.88, rb.alpha + swellBoost * 0.42);
      const rgb = rb.indigo || swellBoost > 0.42 ? '182, 139, 53' : '10, 10, 12';
      const edgeFade = ctx.createLinearGradient(0, 0, w, 0);
      edgeFade.addColorStop(0, `rgba(${rgb}, 0)`);
      edgeFade.addColorStop(0.08, `rgba(${rgb}, ${alpha.toFixed(3)})`);
      edgeFade.addColorStop(0.92, `rgba(${rgb}, ${alpha.toFixed(3)})`);
      edgeFade.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.strokeStyle = edgeFade;
      ctx.lineWidth = rb.width + swellBoost * 1.25;
      ctx.stroke();
    }

    // 2. Crisp concentric raindrop ripples (Drop impact & calm autonomous cadence)
    let minRingTop = h;
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      if (!reduced) {
        rp.phase += step * rp.speed;
        if (rp.phase >= 1) {
          ripples.splice(i, 1);
          continue;
        }
      }
      if (rp.phase < 0) continue;

      const easeP = 1 - Math.pow(1 - rp.phase, 2.2);
      const rx = 6 + easeP * rp.maxRx;
      const ry = rx * 0.24;
      const cy = Math.max(waterLinePx + ry + 6, rp.y * h);
      const cx = rp.x * w;
      const ringTop = cy - ry;
      if (ringTop < minRingTop) minRingTop = ringTop;

      const fadeEnv = rp.strong ? Math.sin(Math.pow(rp.phase, 0.62) * Math.PI) : Math.sin(rp.phase * Math.PI);
      const fade = reduced ? 0.55 : fadeEnv * (1 - rp.phase * 0.22);
      const rgb = rp.indigo ? '182, 139, 53' : '10, 10, 12';
      const alpha = clamp(fade * (rp.strong ? 0.86 : 0.34), 0, 0.86);

      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = rp.strong ? 2.0 : 1.05;
      ctx.stroke();

      if (rp.phase > 0.12) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * 0.56, ry * 0.56, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${(alpha * 0.56).toFixed(3)})`;
        ctx.lineWidth = rp.strong ? 1.2 : 0.85;
        ctx.stroke();
      }
    }

    // 3. Crisp 3-bead splash crown below waterLinePx on drop impact
    for (let i = splashes.length - 1; i >= 0; i--) {
      const sp = splashes[i];
      sp.phase += step * sp.speed;
      if (sp.phase >= 1) {
        splashes.splice(i, 1);
        continue;
      }
      const cx = sp.x * w;
      const cy = Math.max(waterLinePx + 18, sp.y * h);
      const sc = sp.scale ?? 1;
      const lift = Math.sin(sp.phase * Math.PI) * 15 * sc;
      const a = (1 - sp.phase) * 0.84;
      ctx.strokeStyle = `rgba(182, 139, 53, ${a.toFixed(3)})`;
      ctx.lineWidth = 1.45 * sc;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, Math.max(waterLinePx + 3, cy - lift));
      ctx.stroke();

      // Flanking crown droplets arcing outward while staying cleanly below waterLinePx
      const spread = sp.phase * 13 * sc;
      const sideY = Math.max(waterLinePx + 4, cy - lift * 0.65);
      const beadR = 1.5 * sc;
      ctx.fillStyle = `rgba(10, 10, 12, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx - spread, sideY, beadR, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + spread, sideY, beadR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    canvas.dataset.minRingTopPx = String(Math.round(minRingTop));
  }

  // Render crisp initial frame even under reduced motion
  draw(0);
  if (reduced) {
    return { setScrollVelocity() {}, setScroll() {} };
  }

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

  function loop(now) {
    if (!visible || document.hidden) {
      raf = 0;
      return;
    }
    const dt = now - last;
    if (dt >= 24) {
      last = now;
      const step = Math.min(dt, 64) * 0.001 * (1 + scrollVel * 1.15);
      t += step;
      scrollProg += (targetScrollProg - scrollProg) * 0.1;

      for (let i = waves.length - 1; i >= 0; i--) {
        waves[i].age += step;
        if (waves[i].age >= waves[i].duration) waves.splice(i, 1);
      }

      if (t >= nextIdleDropAt) {
        nextIdleDropAt = t + 1.2 + Math.random() * 1.3; // 1.2s - 2.5s gentle weeping cadence
        const x1 = 0.08 + Math.random() * 0.84;
        const startY1 = 10 + Math.random() * Math.min(34, Math.max(12, waterLinePx * 0.12));
        spawnFallingDrop({ xNorm: x1, startY: startY1, strong: false, source: 'ambient' });
        if (Math.random() < 0.32) {
          const offset = (Math.random() < 0.5 ? -1 : 1) * (0.10 + Math.random() * 0.18);
          pendingAmbientDrops.push({
            dueAt: t + 0.20 + Math.random() * 0.22,
            xNorm: clamp(x1 + offset, 0.08, 0.92),
          });
        }
      }

      for (let i = pendingAmbientDrops.length - 1; i >= 0; i--) {
        if (t >= pendingAmbientDrops[i].dueAt) {
          const pDrop = pendingAmbientDrops.splice(i, 1)[0];
          const startY2 = 10 + Math.random() * Math.min(34, Math.max(12, waterLinePx * 0.12));
          spawnFallingDrop({ xNorm: pDrop.xNorm, startY: startY2, strong: false, source: 'ambient' });
        }
      }

      draw(step);
    }
    raf = requestAnimationFrame(loop);
  }

  return {
    setScrollVelocity(v) {
      scrollVel = v;
    },
    setScroll(p) {
      targetScrollProg = clamp(p, 0, 1);
    },
  };
}
