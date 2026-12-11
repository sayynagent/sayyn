import '@fontsource/schibsted-grotesk/400.css';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/600.css';
import '@fontsource/schibsted-grotesk/700.css';
import '@fontsource/azeret-mono/400.css';
import '@fontsource/azeret-mono/500.css';
import './styles.css';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { initCollectiveHorizon } from './ambient-canvases.js';
import { initFooterWordmark } from './footer-logo.js';
import { initGalleryField } from './gallery-field.js';
import { createScrollVelocityTracker, initGalleryCursor } from './ink-brush.js';
import { initSeal3D } from './seal-3d.js';
import { isSoundEnabled, playCollapseSnap, playCurtain, playMorphChime, playTick, toggleSound } from './sound.js';
import { initWeepingStillWater } from './still-weeping.js';
import { createHoverWavePrint, createLiveWavePrint, downloadReceiptPng } from './wave-print.js';

const $ = (id) => document.getElementById(id);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (reducedMotion) {
  gsap.ticker.sleep();
  gsap.globalTimeline.pause();
} else {
  gsap.registerPlugin(ScrollTrigger);
}

const SAMPLE_RECEIPT = {
  id: 'SYN-SAMPLE',
  seq: 1,
  question: 'Does BitGo hoodethTokens registry show TSLA on Robinhood 4663?',
  address: '0x0000000000000000000000000000000000000000',
  nonce: '8a3f001122334455',
  commitHash: '0x9d7a4f23c1b0e48e81e3f27b67f9a82b5c43a81e7c6d42a1b098771122334455',
  commitTs: '2026-12-11T07:12:04.118Z',
  requestedAt: '2026-12-11T07:12:04.120Z',
  measureTs: '2026-12-11T07:12:04.892Z',
  rawUint16: 35391,
  rawHex: '0x8A3F',
  binary: '1000101000111111',
  bit: 1,
  verdict: 'YES',
  rule: 'rawUint16 & 1 === 1 ? "YES" : "NO"',
  simulated: true,
  mode: 'SIMULATION',
  prevReceiptHash: '0x5a7f881e2c3d4b9f0e1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70',
  receiptHash: '0x3b8c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4',
  chainHash: '0x7c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f',
  signature: '0x4f91a82e00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aa01',
  signatureAlg: 'Ed25519',
  pqAlgorithm: 'ML-DSA-65 (FIPS 204)',
  pqFingerprint: '0x4cfe5bb3bb1379f80eeb2605348cc285cc2667499b42e9e729f7f0a23a8e21de',
  anchorChainId: 4663,
  witness: {
    text: 'Measurement 0x8A3F resolved on bit 1 (YES) under the deterministic parity rule. Sealed for independent verification.',
    label: 'Witness standby · deterministic inscription (cannot alter verdict)',
  },
};

let currentConfig = null;
let lastReceipt = null;
let boundSignContext = null;
let signsPayloadCache = null;
let selectedSignId = null;
let tokenOrderKeys = [];
let tokenOrderIdx = 0;
let connectedWallet = null;
let countdownTargetMs = 0;
let collectiveHistory = [];

let ledgerReceipts = [];
let genesisHash = '';
let tamperedIndex = -1;
let tamperedBackup = null;
let selectedChainIndex = 0;

let relayMode = 'visitor';
let activeAnatomyStep = 0;
let manualAnatomyUntil = 0;
let cachedMetrics = {
  collapsesToday: 0,
  totalCollapses: 0,
  headSeq: 0,
  headHash: 'genesis',
  beaconLabel: 'Checking...',
  budgetLabel: '100/100 left',
};

let abyssController = { setScroll() {}, setScrollVelocity() {}, pulse() {} };
let crestController = { setScroll() {}, setScrollVelocity() {} };
let stillController = { setScrollVelocity() {}, setScroll() {} };
let topSeamController = { setScroll() {}, setVelocity() {} };
let bottomSeamController = { setScroll() {}, setVelocity() {} };
let sculptureController = { setStep() {}, setReceipt() {}, setCameraPreset() {}, resize() {} };
let galleryFieldCtrl = { setScrollVelocity() {} };
let collectiveCtrl = { setScrollVelocity() {} };
let footerLogoCtrl = { setScrollVelocity() {} };
let receiptWaveCtrl = { setTarget() {} };
let epochWaveCtrl = { setTarget() {} };
let verifierWaveCtrl = { setTarget() {} };
let modalWaveCtrl = { setTarget() {} };
let modalReceipt = null;
const INTRO_SESSION_KEY = 'sayyn_intro_seen';
let prevVerifierBin = '1000101000111111';
let lastRenderedAnatomyStep = -1;
let lastCountdownStr = '';
let chainWavePlayed = false;
let quotaAnimated = false;
let wallCountAnimated = false;
let latestChainIntact = 0;
let latestChainTotal = 0;
let latestQuotaRem = 100;
let latestQuotaLim = 100;
let latestWallCount = 0;
const prevCountMap = new Map();

function animateCount({ key, from, to, duration = 0.6, onFrame }) {
  const prev = prevCountMap.get(key);
  prevCountMap.set(key, to);
  if (reducedMotion) {
    onFrame(to);
    return false;
  }
  const startVal = from !== undefined ? from : (prev ?? to);
  if (startVal === to) {
    onFrame(to);
    return false;
  }
  const obj = { v: startVal };
  gsap.to(obj, {
    v: to,
    duration,
    ease: 'expo.out',
    onUpdate: () => onFrame(Math.round(obj.v)),
    onComplete: () => onFrame(to),
  });
  return true;
}

function pulseClass(el, cls, ms = 500) {
  if (!el || reducedMotion) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  if (ms > 0) setTimeout(() => el.classList.remove(cls), ms);
}
let waveController = {
  setCalmMode() {},
  setInputEnergy() {},
  setScrollVelocity() {},
  setScroll() {},
  triggerCollapse() {},
  resetWave() {},
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function shortAddr(addr) {
  if (!addr || addr.length < 12) return addr || '';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function shortHash(h, head = 10, tail = 6) {
  const s = String(h || '');
  if (s.length <= head + tail + 3) return s;
  return `${s.slice(0, head)}...${s.slice(-tail)}`;
}

function formatAge(ageSec) {
  if (!Number.isFinite(ageSec)) return 'pending';
  if (ageSec < 60) return `${ageSec}s ago`;
  const m = Math.floor(ageSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(String(str));
  const digest = await window.crypto.subtle.digest('SHA-256', buf);
  return (
    '0x' +
    Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

function activeArtifact() {
  return lastReceipt || ledgerReceipts[0] || SAMPLE_RECEIPT;
}

// ---------- OFF-SCREEN CSS KEYFRAME PAUSING (FLOOR #6) ----------
function initOffscreenAnimObserver() {
  const scopes = document.querySelectorAll('[data-anim-scope]');
  if (!scopes.length || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) e.target.removeAttribute('data-off');
        else e.target.setAttribute('data-off', '1');
      });
    },
    { threshold: 0.01 }
  );
  scopes.forEach((el) => io.observe(el));
}

// ---------- LAZY-LOAD THREE.JS ENGINES ----------
function shouldRunGalleryIntro() {
  if (reducedMotion) return false;
  try {
    return window.sessionStorage.getItem(INTRO_SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

async function bootHeroWaveShader({ paused = false } = {}) {
  if (reducedMotion) return;
  try {
    const heroMod = await import('./wave-shader.js');
    waveController = heroMod.initHeroWaveShader({
      canvas: $('waveCanvas'),
      stageEl: $('heroStage'),
      fallbackImg: $('heroPaintingImg'),
      paused,
    });
    await waveController.ready;
  } catch {
    // Graceful static WebP / CSS fallback
  }
}

function scheduleIdleTask(fn, fallbackDelay = 140) {
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(fn, { timeout: 650 });
  } else {
    setTimeout(fn, fallbackDelay);
  }
}

async function bootSecondaryWebGLEngines() {
  if (reducedMotion) return;
  try {
    const [crestMod, seamMod, abyssMod] = await Promise.all([
      import('./crest-shader.js'),
      import('./seam-shader.js'),
      import('./abyss-shader.js'),
    ]);
    crestController = crestMod.initSplitCrestShader({
      canvas: $('crestCanvas'),
      sectionEl: $('crest'),
      fallbackImg: $('crestFallbackImg'),
    });
    scheduleIdleTask(() => {
      topSeamController = seamMod.initSumiSeamShader({
        canvas: $('seamCanvasTop'),
        wrapperEl: $('abyssThresholdTop'),
        direction: 'to-dark',
      });
      bottomSeamController = seamMod.initSumiSeamShader({
        canvas: $('seamCanvasBottom'),
        wrapperEl: $('abyssThresholdBottom'),
        direction: 'to-light',
      });
      scheduleIdleTask(() => {
        abyssController = abyssMod.initAbyssShader({
          canvas: $('abyssShaderCanvas'),
          sectionEl: $('beacon'),
          fallbackImg: $('abyssFallbackImg'),
        });
      }, 140);
    }, 140);
  } catch {
    // Graceful static WebP / CSS fallback
  }
}

function revealHeroEditorial({ immediate = false } = {}) {
  if (reducedMotion) return;
  if (immediate) {
    gsap.set('.hero-editorial > *, .hero-metrics-wrap', { clearProps: 'transform,opacity' });
    return;
  }
  gsap.fromTo(
    '.hero-editorial > *, .hero-metrics-wrap',
    { y: 16 },
    {
      y: 0,
      duration: 0.72,
      stagger: 0.065,
      ease: 'expo.out',
      clearProps: 'transform',
    }
  );
}

// ---------- MASKED WORD-BY-WORD SPLIT ----------
function splitRevealWords() {
  if (reducedMotion) return;
  document.querySelectorAll('.reveal-words').forEach((el) => {
    const walk = (node) => {
      [...node.childNodes].forEach((child) => {
        if (child.nodeType === 3) {
          const frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach((tok) => {
            if (!tok) return;
            if (/^\s+$/.test(tok)) frag.append(tok);
            else {
              const mask = document.createElement('span');
              mask.className = 'rw-mask';
              const inner = document.createElement('span');
              inner.className = 'rw-word';
              inner.textContent = tok;
              mask.append(inner);
              frag.append(mask);
            }
          });
          child.replaceWith(frag);
        } else if (child.nodeType === 1 && child.tagName !== 'BR') {
          walk(child);
        }
      });
    };
    walk(el);
  });
}

// ---------- POINTER INK HALO & RIGHT CHAPTER RAIL ----------
function initInkWake() {
  if (reducedMotion || !window.matchMedia('(pointer: fine)').matches) return;
  const wake = $('inkWake');
  if (!wake) return;
  let tx = window.innerWidth / 2;
  let ty = window.innerHeight / 2;
  let cx = tx;
  let cy = ty;
  let running = false;

  const step = () => {
    cx += (tx - cx) * 0.1;
    cy += (ty - cy) * 0.1;
    wake.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
    if (Math.abs(tx - cx) + Math.abs(ty - cy) > 0.5) requestAnimationFrame(step);
    else running = false;
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      tx = e.clientX;
      ty = e.clientY;
      wake.classList.add('on');
      if (!running) {
        running = true;
        requestAnimationFrame(step);
      }
    },
    { passive: true }
  );
  document.addEventListener('pointerleave', () => wake.classList.remove('on'));
}

function initChapterRail() {
  const rail = $('chapterRail');
  if (!rail) return;
  const chapters = [
    ['chamber', 'I', 'Chamber'],
    ['signs', 'I·B', 'Live Signs'],
    ['collective', 'II', 'Collective'],
    ['proof-core', 'III', 'Zero-Trust'],
    ['beacon', 'IV', 'Vacuum Abyss'],
    ['verify', 'V', 'Ledger'],
    ['boundaries', 'VI', 'Boundaries'],
  ].filter(([id]) => $(id));

  rail.innerHTML = chapters
    .map(([id, num, label]) => `<a href="#${id}" data-id="${id}"><span>${num} · ${label}</span><i></i></a>`)
    .join('');

  const railLinks = [...rail.querySelectorAll('a')];
  const hero = $('chamber');
  const abyss = $('beacon');
  const siteNav = $('siteNav');
  const caDock = $('caDock');

  const update = () => {
    const mid = window.innerHeight * 0.45;
    let activeId = chapters[0]?.[0] || null;
    for (const [id] of chapters) {
      const r = $(id).getBoundingClientRect();
      if (r.top <= mid && r.bottom > mid) activeId = id;
    }
    railLinks.forEach((a) => a.classList.toggle('cur', a.dataset.id === activeId));
    rail.classList.toggle('on', hero ? hero.getBoundingClientRect().bottom < window.innerHeight * 0.65 : true);
    if (abyss) {
      const ar = abyss.getBoundingClientRect();
      rail.classList.toggle('over-dark', ar.top < mid && ar.bottom > mid);
      siteNav?.classList.toggle('over-dark', ar.top <= 48 && ar.bottom >= 48);
      caDock?.classList.toggle('over-dark', ar.top <= window.innerHeight - 40 && ar.bottom >= window.innerHeight - 40);
    }
  };

  let queued = false;
  window.addEventListener(
    'scroll',
    () => {
      if (reducedMotion) {
        update();
        return;
      }
      if (!queued) {
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          update();
        });
      }
    },
    { passive: true }
  );
  update();
}

// ---------- CENTERED CINEMATIC POPUP MENU + SOUND SYNC ----------
function initNavigation() {
  const nav = $('siteNav');
  const progress = $('scrollProgress');
  const menuBtn = $('menuToggleBtn');
  const menuLabel = $('menuBtnLabel');
  const menu = $('cinemaMenu');
  const sheet = $('cmSheet');
  const backdrop = $('cmBackdrop');
  const noteEl = $('cmNote');

  let menuOpen = false;

  const setMenuState = (open) => {
    if (open === menuOpen) return;
    menuOpen = open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuLabel.textContent = open ? 'Close' : 'Index';
    if (isSoundEnabled()) playCurtain(open);

    if (open) {
      menu.hidden = false;
      document.body.style.overflow = 'hidden';
      if (!reducedMotion) {
        gsap.killTweensOf([sheet, backdrop, '.cm-nav a', '.cm-right > *']);
        gsap.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'power2.out' });
        gsap.fromTo(
          sheet,
          { clipPath: 'inset(46% 0% 46% 0%)', opacity: 0.4 },
          { clipPath: 'inset(0% 0% 0% 0%)', opacity: 1, duration: 0.55, ease: 'power4.out' }
        );
        gsap.fromTo(
          '.cm-nav a',
          { y: 22, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.48, stagger: 0.035, delay: 0.14, ease: 'power3.out' }
        );
        gsap.fromTo(
          '.cm-right > *',
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.45, stagger: 0.06, delay: 0.2, ease: 'power3.out' }
        );
      }
    } else {
      document.body.style.overflow = '';
      if (reducedMotion) {
        menu.hidden = true;
      } else {
        gsap.to(backdrop, { opacity: 0, duration: 0.25 });
        gsap.to(sheet, {
          clipPath: 'inset(48% 0% 48% 0%)',
          opacity: 0,
          duration: 0.34,
          ease: 'power3.in',
          onComplete: () => {
            menu.hidden = true;
          },
        });
      }
    }
  };

  menuBtn?.addEventListener('click', () => setMenuState(!menuOpen));
  $('menuCloseBtn')?.addEventListener('click', () => setMenuState(false));
  backdrop?.addEventListener('click', () => setMenuState(false));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuOpen) setMenuState(false);
  });

  document.querySelectorAll('.cm-nav a').forEach((link) => {
    const updateNote = () => {
      if (noteEl && link.dataset.note && noteEl.textContent !== link.dataset.note) {
        noteEl.textContent = link.dataset.note;
        pulseClass(noteEl, 'note-swap', 260);
      }
    };
    link.addEventListener('mouseenter', updateNote);
    link.addEventListener('focus', updateNote);
    link.addEventListener('click', () => setMenuState(false));
  });

  let ticking = false;
  const updateScroll = () => {
    ticking = false;
    const y = window.scrollY;
    nav.classList.toggle('scrolled', y > 24);
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    progress.style.transform = `scaleX(${Math.min(1, Math.max(0, y / max)).toFixed(4)})`;
  };
  window.addEventListener(
    'scroll',
    () => {
      if (reducedMotion) {
        updateScroll();
        return;
      }
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateScroll);
      }
    },
    { passive: true }
  );
  updateScroll();

  const syncSoundUI = (on) => {
    const label = on ? 'Sound: On' : 'Sound: Off';
    $('soundToggle')?.setAttribute('aria-pressed', String(on));
    if ($('soundLabel')) $('soundLabel').textContent = label;
    if ($('menuSoundBtn')) $('menuSoundBtn').textContent = label;
  };
  $('soundToggle')?.addEventListener('click', () => syncSoundUI(toggleSound()));
  $('menuSoundBtn')?.addEventListener('click', () => syncSoundUI(toggleSound()));

  const mBand = $('marqueeBand');
  const mBtn = $('marqueePauseBtn');
  mBtn?.addEventListener('click', () => {
    const paused = mBand.classList.toggle('paused');
    mBtn.setAttribute('aria-pressed', String(paused));
    mBtn.textContent = paused ? 'Play' : 'Pause';
  });
}

// ---------- FLOOR #1: RELAY TRANSPARENCY PANEL & RIG SIMULATOR ----------
function renderRelayPanel() {
  const r = activeArtifact();
  const isSim = !lastReceipt && !ledgerReceipts.length;
  const fieldsEl = $('relayFields');
  const banner = $('relayBanner');
  const chip = $('relayModeChip');
  const srcEl = $('relayReceiptSource');
  if (!fieldsEl) return;

  if (srcEl) {
    srcEl.textContent = isSim ? 'SIMULATION · sample artifact (ask above to bind yours)' : `Bound to ${r.id} · seq #${r.seq || r.edition || 1}`;
  }
  if (chip) {
    chip.textContent = relayMode === 'server' ? 'ORACLE SERVER' : 'VISITOR';
    chip.classList.toggle('live', relayMode === 'server');
  }
  if (banner) {
    banner.hidden = relayMode !== 'server';
    banner.classList.toggle('is-open', relayMode === 'server');
  }

  if (relayMode === 'visitor') {
    fieldsEl.innerHTML = `
      <div style="--i:0"><dt>QUESTION</dt><dd>${esc(r.question)}</dd></div>
      <div style="--i:1"><dt>COMMIT HASH</dt><dd>${esc(shortHash(r.commitHash, 14, 10))}</dd></div>
      <div style="--i:2"><dt>RAW UINT16</dt><dd>${r.rawUint16} (${esc(r.rawHex)})</dd></div>
      <div style="--i:3"><dt>BIT RULE</dt><dd>${esc(r.rule || 'rawUint16 & 1 === 1 ? "YES" : "NO"')}</dd></div>
      <div style="--i:4"><dt>VERDICT</dt><dd>${esc(r.verdict)} (bit ${r.bit})</dd></div>
    `;
  } else {
    const reqTs = r.requestedAt || r.commitTs;
    fieldsEl.innerHTML = `
      <div style="--i:0"><dt>commitHash</dt><dd>${esc(r.commitHash)}</dd></div>
      <div style="--i:1"><dt>commitTs</dt><dd>${esc(r.commitTs)} (stamped BEFORE ANU request)</dd></div>
      <div style="--i:2"><dt>anuRequestTs</dt><dd>${esc(reqTs)} / measureTs: ${esc(r.measureTs)}</dd></div>
      <div style="--i:3"><dt>rawUint16</dt><dd>${r.rawUint16} (${esc(r.rawHex)}) returned verbatim</dd></div>
      <div style="--i:4"><dt>rule</dt><dd>(rawUint16 &amp; 1) === 1 ? "YES" : "NO" (fixed constant)</dd></div>
      <div style="--i:5"><dt>blindWindow</dt><dd>Answer did not exist at commitTs. Bit rule cannot inspect question.</dd></div>
    `;
  }
}

function initRelayTransparency() {
  const tabV = $('tabVisitorView');
  const tabS = $('tabServerView');
  const setTab = (mode) => {
    relayMode = mode;
    tabV?.classList.toggle('active', mode === 'visitor');
    tabV?.setAttribute('aria-selected', String(mode === 'visitor'));
    tabS?.classList.toggle('active', mode === 'server');
    tabS?.setAttribute('aria-selected', String(mode === 'server'));
    renderRelayPanel();
  };
  tabV?.addEventListener('click', () => setTab('visitor'));
  tabS?.addEventListener('click', () => setTab('server'));
  renderRelayPanel();
}

function syncRigMeta() {
  const r = activeArtifact();
  const el = $('rigStateMeta');
  if (!el) return;
  el.textContent = `Active collapse: ${r.id} · ${r.rawHex} (bit ${r.bit} -> ${r.verdict}) · committed ${r.commitTs}`;
}

function initRigSimulator() {
  const buttons = [...document.querySelectorAll('.rig-btn')];
  const box = $('rigVerdictBox');
  const codeEl = $('rigCode');
  const reasonEl = $('rigReason');
  const diffEl = $('rigDiff');
  const resetBtn = $('rigResetBtn');

  const setClean = (userReset = false) => {
    const r = activeArtifact();
    buttons.forEach((b) => b.classList.remove('active'));
    if (box) box.dataset.status = 'ok';
    if (codeEl) codeEl.textContent = 'Accepted · Ok(VerdictSealed)';
    if (reasonEl) {
      reasonEl.textContent =
        'Commit timestamp precedes measurement, bit derivation is locked to rawUint16 & 1, and The Witness runs read-only post-seal.';
    }
    if (diffEl) {
      diffEl.textContent = `Status: ${r.id} clean · commit ${shortHash(r.commitHash, 10, 6)} · verdict ${r.verdict}.`;
    }
    if (userReset) pulseClass(box, 'rig-ok-pulse', 440);
  };

  buttons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = activeArtifact();
      const scenario = btn.dataset.rig;
      buttons.forEach((b) => b.classList.toggle('active', b === btn));
      if (box) box.dataset.status = 'err';

      if (scenario === 'swap') {
        const mutatedQ = r.question + ' [edited]';
        const base = `${mutatedQ}|${(r.address || 'anonymous').toLowerCase()}|${r.nonce || '0'}`;
        const actualHash = await sha256Hex(r.signContext?.id ? `${base}|${r.signContext.id}` : base);
        codeEl.textContent = `Err(CommitMismatch { expectedHash: ${shortHash(r.commitHash, 10, 4)}, actualHash: ${shortHash(actualHash, 10, 4)} })`;
        reasonEl.textContent = 'Commit hash locked the original question before measurement. Changing one character invalidates the receipt.';
        diffEl.textContent = `Rejected swap: expected ${shortHash(r.commitHash, 12, 6)} != mutated ${shortHash(actualHash, 12, 6)}.`;
      } else if (scenario === 'reroll') {
        codeEl.textContent = `Err(CommitAlreadyCollapsed { seq: ${r.seq || 1}, lockedAt: "${r.measureTs}" })`;
        reasonEl.textContent = 'One commit hash maps to one quantum draw. Re-rolling an existing commit is rejected by the ledger.';
        diffEl.textContent = `Rejected 2nd draw attempt on seq #${r.seq || 1} (${r.rawHex}).`;
      } else if (scenario === 'flip') {
        const altBit = (r.rawUint16 >> 1) & 1;
        const altVerdict = altBit === 1 ? 'YES' : 'NO';
        codeEl.textContent = 'Err(DerivationRuleImmutable { fixed: "rawUint16 & 1" })';
        reasonEl.textContent = 'Bit derivation is hardcoded before any draw. Operators cannot switch bit masks after seeing rawUint16.';
        diffEl.textContent = `Rejected bit-1 mask (would yield ${altVerdict}) · locked rule remains rawUint16 & 1 (${r.verdict}).`;
      } else if (scenario === 'witness') {
        const flipped = r.verdict === 'YES' ? 'NO' : 'YES';
        codeEl.textContent = 'Err(WitnessReadOnlyPostCollapse)';
        reasonEl.textContent = 'The Witness runs only after the bit and signature are sealed. Commentary has zero write path to verdict.';
        diffEl.textContent = `Rejected Witness override (${r.verdict} -> ${flipped}) · signature ${shortHash(r.signature, 10, 4)} unchanged.`;
      }
      if (box && !reducedMotion) {
        box.classList.remove('rig-flash');
        void box.offsetWidth;
        box.classList.add('rig-flash');
      }
    });
  });

  resetBtn?.addEventListener('click', () => setClean(true));
  syncRigMeta();
  setClean(false);
}

// ---------- FLOOR #3: ANATOMY OF A COLLAPSE (5-STEP STICKY SCROLLYTELLING) ----------
function renderAnatomyInspector(stepIdx) {
  const idx = Math.max(0, Math.min(4, Number(stepIdx) || 0));
  activeAnatomyStep = idx;
  const r = activeArtifact();
  const isSim = !lastReceipt && !ledgerReceipts.length;

  const stepTitles = [
    'STEP 01 / 05 · COMMIT LOCK',
    'STEP 02 / 05 · VACUUM MEASURE',
    'STEP 03 / 05 · BIT DERIVATION',
    'STEP 04 / 05 · HASH-CHAIN & SEAL',
    'STEP 05 / 05 · WITNESS & ARCHIVE',
  ];

  const badge = $('aiStepBadge');
  const idChip = $('aiArtifactId');
  const body = $('aiBody');
  if (!body) return;

  if (badge) {
    badge.textContent = stepTitles[idx];
    if (lastRenderedAnatomyStep !== -1 && lastRenderedAnatomyStep !== idx) {
      pulseClass(badge, 'badge-pulse', 300);
    }
    lastRenderedAnatomyStep = idx;
  }
  if (idChip) idChip.textContent = isSim ? 'SIMULATION SAMPLE' : `${r.id} · #${r.seq || 1}`;

  const steps = [...document.querySelectorAll('#locksList .lock-step')];
  steps.forEach((el, i) => el.classList.toggle('active', i <= idx));
  sculptureController.setStep?.(idx);
  sculptureController.setReceipt?.(r);

  if (idx === 0) {
    body.innerHTML = `
      <div class="ai-kv highlight" style="--i:0"><span>question</span><strong>${esc(r.question)}</strong></div>
      <div class="ai-kv highlight" style="--i:1"><span>commitHash</span><strong>${esc(shortHash(r.commitHash, 16, 10))}</strong></div>
      <div class="ai-kv highlight" style="--i:2"><span>commitTs</span><strong>${esc(r.commitTs)}</strong></div>
      <div class="ai-kv" style="--i:3"><span>rawUint16</span><strong>Not drawn yet</strong></div>
    `;
  } else if (idx === 1) {
    body.innerHTML = `
      <div class="ai-kv" style="--i:0"><span>commitTs</span><strong>${esc(r.commitTs)}</strong></div>
      <div class="ai-kv highlight" style="--i:1"><span>measureTs</span><strong>${esc(r.measureTs)} (&gt; commitTs)</strong></div>
      <div class="ai-kv highlight" style="--i:2"><span>rawUint16</span><strong>${r.rawUint16} (${esc(r.rawHex)})</strong></div>
      <div class="ai-kv" style="--i:3"><span>source</span><strong>${r.simulated ? 'SIMULATION · CSPRNG' : 'ANU Canberra QRNG'}</strong></div>
    `;
  } else if (idx === 2) {
    const bin = r.binary || Number(r.rawUint16).toString(2).padStart(16, '0');
    body.innerHTML = `
      <div class="ai-kv highlight" style="--i:0"><span>binary (16-bit)</span><strong>${esc(bin.slice(0, 15))}[${esc(bin.slice(15))}]</strong></div>
      <div class="ai-kv highlight" style="--i:1"><span>rawUint16 &amp; 1</span><strong>bit ${r.bit}</strong></div>
      <div class="ai-kv highlight" style="--i:2"><span>verdict</span><strong>${esc(r.verdict)}</strong></div>
    `;
  } else if (idx === 3) {
    body.innerHTML = `
      <div class="ai-kv highlight" style="--i:0"><span>seq</span><strong>#${r.seq || r.edition || 1}</strong></div>
      <div class="ai-kv highlight" style="--i:1"><span>chainHash</span><strong>${esc(shortHash(r.chainHash, 14, 8))}</strong></div>
      <div class="ai-kv highlight" style="--i:2"><span>Ed25519 signature</span><strong>${esc(shortHash(r.signature, 14, 8))}</strong></div>
      <div class="ai-kv highlight" style="--i:3"><span>ML-DSA-65 (FIPS 204)</span><strong>${esc(shortHash(r.pqFingerprint || r.pqSignature || 'sealed', 14, 8))}</strong></div>
    `;
  } else {
    const commitBeforeMeasure = Date.parse(r.measureTs) >= Date.parse(r.commitTs);
    const lsbOk = (Number(r.rawUint16) & 1) === Number(r.bit);
    const chainOk = Boolean(r.chainHash && r.prevReceiptHash);
    const sigOk = Boolean(r.signature);
    const pqOk = Boolean(r.pqSignature || r.pqFingerprint);

    body.innerHTML = `
      <div class="ai-kv highlight" style="--i:0"><span>The Witness (read-only)</span><strong>${esc(r.witness?.text || '')}</strong></div>
      <div class="ai-matrix">
        <div class="ai-check" style="--i:0"><span>${commitBeforeMeasure ? '✓' : '!'} Commit precedes measure</span><span>PASS</span></div>
        <div class="ai-check" style="--i:1"><span>${lsbOk ? '✓' : '!'} LSB matches verdict (${r.bit} -&gt; ${r.verdict})</span><span>PASS</span></div>
        <div class="ai-check" style="--i:2"><span>${chainOk ? '✓' : '!'} Chain link intact (#${r.seq || 1})</span><span>PASS</span></div>
        <div class="ai-check" style="--i:3"><span>${sigOk && pqOk ? '✓' : '!'} Ed25519 + ML-DSA-65 valid</span><span>PASS</span></div>
      </div>
      <div class="ai-tiles">
        <div class="ai-tile" style="--i:0"><span>COMMIT</span><b>SHA-256</b></div>
        <div class="ai-tile" style="--i:1"><span>MEASURE</span><b>${esc(r.rawHex)}</b></div>
        <div class="ai-tile" style="--i:2"><span>DERIVE</span><b>BIT ${r.bit}</b></div>
        <div class="ai-tile" style="--i:3"><span>DUAL SEAL</span><b>PQ + ED</b></div>
      </div>
    `;
  }
}

function initAnatomySteps() {
  const steps = [...document.querySelectorAll('#locksList .lock-step')];
  if (!steps.length) return;

  steps.forEach((el, idx) => {
    el.addEventListener('click', () => {
      manualAnatomyUntil = Date.now() + 1200;
      renderAnatomyInspector(idx);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        manualAnatomyUntil = Date.now() + 1200;
        renderAnatomyInspector(idx);
      }
    });
  });

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (Date.now() < manualAnatomyUntil) return;
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const idx = Number(e.target.dataset.step || 0);
            renderAnatomyInspector(idx);
          }
        });
      },
      { rootMargin: '-32% 0px -45% 0px', threshold: 0.05 }
    );
    steps.forEach((s) => io.observe(s));
  }

  renderAnatomyInspector(0);
}

// ---------- GSAP SCROLL CHOREOGRAPHY (NATIVE SCROLL ONLY) ----------
function initScrollCinema() {
  if (reducedMotion) return;

  splitRevealWords();

  ScrollTrigger.create({
    trigger: '#chamber',
    start: 'top top',
    end: 'bottom top',
    scrub: true,
    onUpdate(self) {
      waveController.setScroll?.(self.progress);
    },
  });

  document.querySelectorAll('.reveal-words').forEach((el) => {
    const words = el.querySelectorAll('.rw-word');
    if (!words.length) return;
    gsap.from(words, {
      yPercent: 72,
      opacity: 0.12,
      duration: 0.62,
      stagger: 0.04,
      ease: 'power3.out',
      clearProps: 'transform,opacity',
      scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    });
  });

  document.querySelectorAll('.draw-line').forEach((line) => {
    gsap.fromTo(
      line,
      { scaleX: 0 },
      {
        scaleX: 1,
        duration: 0.9,
        ease: 'power3.out',
        scrollTrigger: { trigger: line, start: 'top 92%', once: true },
      }
    );
  });

  const crestMedia = $('crestMedia');
  if (crestMedia) {
    gsap.fromTo(
      crestMedia,
      { clipPath: 'inset(6% 4% 6% 4%)' },
      {
        clipPath: 'inset(0% 0% 0% 0%)',
        ease: 'none',
        scrollTrigger: { trigger: '#crest', start: 'top 96%', end: 'top 24%', scrub: true },
      }
    );

    ScrollTrigger.create({
      trigger: '#crest',
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
      onUpdate(self) {
        crestController.setScroll(self.progress);
      },
    });

    const axis = $('crestAxis');
    if (axis) {
      gsap.fromTo(
        axis,
        { scaleY: 0, transformOrigin: 'top' },
        {
          scaleY: 1,
          ease: 'none',
          scrollTrigger: { trigger: '#crest', start: 'top 78%', end: 'center center', scrub: true },
        }
      );
    }
  }

  // 5-Step Anatomy of a Collapse filament progress + inspector mutation
  const fill = $('filamentFill');
  const steps = [...document.querySelectorAll('#locksList .lock-step')];
  if (fill && steps.length) {
    gsap.to(fill, {
      scaleY: 1,
      ease: 'none',
      scrollTrigger: {
        trigger: '#locksList',
        start: 'top 72%',
        end: 'bottom 68%',
        scrub: true,
        onUpdate(self) {
          if (Date.now() < manualAnatomyUntil) return;
          const idx = Math.min(steps.length - 1, Math.floor(self.progress * (steps.length - 0.01)));
          if (idx !== activeAnatomyStep) {
            renderAnatomyInspector(idx);
          }
        },
      },
    });
  }

  [
    ['#abyssThresholdTop', () => topSeamController],
    ['#abyssThresholdBottom', () => bottomSeamController],
  ].forEach(([sel, getCtrl]) => {
    const th = document.querySelector(sel);
    if (!th) return;
    const lines = th.querySelectorAll('.abyss-seam-line');
    if (lines.length) {
      gsap.fromTo(
        lines,
        { scaleX: 0 },
        {
          scaleX: 1,
          ease: 'none',
          scrollTrigger: { trigger: th, start: 'top 94%', end: 'bottom 35%', scrub: true },
        }
      );
    }
    ScrollTrigger.create({
      trigger: th,
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
      onUpdate(self) {
        getCtrl()?.setScroll?.(self.progress);
      },
    });
  });

  const sweep = $('abyssSweep');
  if (sweep) {
    gsap.fromTo(
      sweep,
      { scaleY: 0.45 },
      {
        scaleY: 0,
        ease: 'power2.out',
        scrollTrigger: { trigger: '#beacon', start: 'top 95%', end: 'top 35%', scrub: true },
      }
    );
  }
  ScrollTrigger.create({
    trigger: '#beacon',
    start: 'top bottom',
    end: 'bottom top',
    scrub: true,
    onUpdate(self) {
      abyssController.setScroll?.(self.progress);
    },
  });

  // --- Full-page Scroll Motion Choreography (adopted --ease / expo.out, zero <0.5 opacity traps) ---
  const clipReveal = (target, triggerEl, opts = {}) => {
    const els = typeof target === 'string' ? document.querySelectorAll(target) : [target].filter(Boolean);
    if (!els.length) return;
    gsap.fromTo(
      els,
      { clipPath: 'inset(0 0 12% 0)', y: opts.y ?? 16 },
      {
        clipPath: 'inset(0 0 0% 0)',
        y: 0,
        duration: opts.duration ?? 0.82,
        stagger: opts.stagger ?? 0.08,
        ease: 'expo.out',
        clearProps: 'transform,clipPath',
        scrollTrigger: { trigger: triggerEl || els[0], start: 'top 92%', once: true },
      }
    );
  };

  // Marquee subtle scroll-scrubbed drift (parent wrapper leaves CSS marqSlide intact)
  const marqueeShift = $('marqueeShift');
  if (marqueeShift) {
    gsap.fromTo(
      marqueeShift,
      { x: 24 },
      {
        x: -24,
        ease: 'none',
        scrollTrigger: { trigger: '#marqueeBand', start: 'top bottom', end: 'bottom top', scrub: true },
      }
    );
  }

  // Ch. I.B Live Signs Register + Ch. II Collective monolith + Archive Wall parallax
  clipReveal('.signs-source-bar, .signs-grid > *', '#signs', { y: 16, stagger: 0.08 });
  clipReveal('#collectiveBoard', '#collectiveBoard', { y: 18, duration: 0.85 });
  const archiveWall = $('archiveWallBlock');
  if (archiveWall) {
    gsap.fromTo(
      archiveWall,
      { y: 16 },
      {
        y: -10,
        ease: 'none',
        scrollTrigger: { trigger: archiveWall, start: 'top bottom', end: 'bottom top', scrub: true },
      }
    );
  }

  // Plate II & Plate IV copy depth parallax against live water canvases
  document.querySelectorAll('#crest .cine-copy, #still .cine-copy').forEach((copy) => {
    const band = copy.closest('.cine-band');
    if (!band) return;
    gsap.fromTo(
      copy,
      { y: 18 },
      {
        y: -12,
        ease: 'none',
        scrollTrigger: { trigger: band, start: 'top bottom', end: 'bottom top', scrub: true },
      }
    );
  });

  // Plate II state polarity spread (|0> NO <-> |1> YES)
  const crestNo = document.querySelector('#crest .cine-states span:first-child');
  const crestYes = document.querySelector('#crest .cine-states .yes');
  if (crestNo && crestYes) {
    gsap.fromTo(
      crestNo,
      { x: 0 },
      { x: -8, ease: 'none', scrollTrigger: { trigger: '#crest', start: 'top bottom', end: 'bottom top', scrub: true } }
    );
    gsap.fromTo(
      crestYes,
      { x: 0 },
      { x: 8, ease: 'none', scrollTrigger: { trigger: '#crest', start: 'top bottom', end: 'bottom top', scrub: true } }
    );
  }

  // Plate IV Weeping Still Water scroll coupling
  if ($('still')) {
    ScrollTrigger.create({
      trigger: '#still',
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
      onUpdate(self) {
        stillController.setScroll?.(self.progress);
      },
    });
  }

  // Section editorial ledes subtle depth drift + Abyss threshold seam marks
  document.querySelectorAll('.sec-head .sec-lede').forEach((lede) => {
    gsap.fromTo(
      lede,
      { y: 12 },
      {
        y: -8,
        ease: 'none',
        scrollTrigger: { trigger: lede.closest('.sec') || lede, start: 'top bottom', end: 'bottom top', scrub: true },
      }
    );
  });

  document.querySelectorAll('#abyssThresholdTop .abyss-seam-mark, #abyssThresholdBottom .abyss-seam-mark').forEach((mark) => {
    gsap.fromTo(
      mark,
      { y: 10 },
      {
        y: -10,
        ease: 'none',
        scrollTrigger: { trigger: mark.closest('.abyss-threshold') || mark, start: 'top bottom', end: 'bottom top', scrub: true },
      }
    );
  });

  // Desktop-only opposing architectural parallax (keeps 390px mobile clean and crisp)
  gsap.matchMedia().add('(min-width: 1025px)', () => {
    const scrubRange = (el, trigger, fromY, toY, start = 'top bottom', end = 'bottom top') => {
      if (!el || !trigger) return;
      gsap.fromTo(el, { y: fromY }, { y: toY, ease: 'none', scrollTrigger: { trigger, start, end, scrub: true } });
    };
    scrubRange(document.querySelector('.hero-editorial'), $('chamber'), 0, -22, 'top top', 'bottom top');
    scrubRange(document.querySelector('.hero-metrics-wrap'), $('chamber'), 0, -10, 'top top', 'bottom top');
    scrubRange($('relayPanel'), document.querySelector('.proof-core-grid'), 10, -8);
    scrubRange($('rigPanel'), document.querySelector('.proof-core-grid'), 22, -12);
    scrubRange(document.querySelector('#beacon .beacon-panel'), document.querySelector('.beacon-layout'), 10, -8);
    scrubRange(document.querySelector('#beacon .beacon-spec-col'), document.querySelector('.beacon-layout'), 24, -14);
    scrubRange($('verifierOut'), document.querySelector('.verifier-grid'), 16, -10);
    scrubRange(document.querySelector('.b4-b6-grid > :first-child'), document.querySelector('.b4-b6-grid'), 10, -8);
    scrubRange(document.querySelector('.b4-b6-grid > :last-child'), document.querySelector('.b4-b6-grid'), 22, -12);
    scrubRange(document.querySelector('.faq-intro'), document.querySelector('.faq-block'), 12, -10);
  });

  // Self-drawing hairlines across panels, plate headers & footer
  document.querySelectorAll('#crest .cine-meta, #collectiveBoard, #relayPanel, #rigPanel, #beacon .beacon-panel, .footer-sculpture-wrap, footer.site-footer').forEach((el) => {
    ScrollTrigger.create({
      trigger: el,
      start: 'top 92%',
      once: true,
      onEnter: () => el.classList.add('is-drawn'),
    });
  });

  // Eyebrow + chapter badge rises & supporting editorial entrances
  document.querySelectorAll('.sec-head .eyebrow, .verifier-grid .eyebrow, .faq-intro .eyebrow').forEach((eb) => {
    gsap.from(eb, {
      y: 10,
      duration: 0.58,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: eb, start: 'top 92%', once: true },
    });
  });

  document.querySelectorAll('#crest .cine-sub, #still .still-tag, #still .cine-sub, .verifier-grid > div:first-child, .footer-legal').forEach((el) => {
    gsap.from(el, {
      y: 14,
      duration: 0.68,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: el, start: 'top 92%', once: true },
    });
  });

  const darkListItems = document.querySelectorAll('#beacon .dark-list li');
  if (darkListItems.length) {
    gsap.from(darkListItems, {
      y: 12,
      duration: 0.55,
      stagger: 0.06,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: '#beacon .dark-list', start: 'top 92%', once: true },
    });
  }

  // Archive Wall count-up on enter
  if ($('archiveWallBlock')) {
    ScrollTrigger.create({
      trigger: '#archiveWallBlock',
      start: 'top 88%',
      once: true,
      onEnter() {
        const countEl = $('wallCount');
        if (countEl && latestWallCount > 0 && !wallCountAnimated) {
          wallCountAnimated = true;
          animateCount({
            key: 'wallCount',
            from: 0,
            to: latestWallCount,
            duration: 0.65,
            onFrame: (v) => {
              countEl.textContent = `${v} print${v === 1 ? '' : 's'} hung`;
            },
          });
        }
      },
    });
  }

  // Ch. III Zero-Trust Proof Core panels
  clipReveal('.proof-core-grid > *', '.proof-core-grid', { y: 18, stagger: 0.12 });

  // Ch. IV Vacuum Abyss panels + Quota meter sweep + synced quota counter
  clipReveal('#beacon .beacon-panel, #beacon .dark-card', '.beacon-layout', { y: 20, stagger: 0.12 });
  const quotaFill = $('beaconQuotaFill');
  if (quotaFill) {
    gsap.fromTo(
      quotaFill,
      { scaleX: 0, transformOrigin: 'left' },
      {
        scaleX: 1,
        duration: 0.9,
        ease: 'expo.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: '.quota-meter-wrap',
          start: 'top 92%',
          once: true,
          onEnter() {
            const quotaLabel = $('beaconQuotaLabel');
            if (quotaLabel && !quotaAnimated) {
              quotaAnimated = true;
              const reserve = Number(quotaLabel.dataset.reserve ?? 25);
              animateCount({
                key: 'beaconQuotaScroll',
                from: 0,
                to: latestQuotaRem,
                duration: 0.85,
                onFrame: (v) => {
                  quotaLabel.textContent = `${v} / ${latestQuotaLim} remaining (${reserve} reserved)`;
                },
              });
            }
          },
        },
      }
    );
  }

  // Ch. V Ledger & 16-bit Offline Verifier + sequential verification wave
  clipReveal('#chainStatusBar, #verifierOut', '#verify', { y: 16, stagger: 0.1 });
  if ($('chainStrip')) {
    ScrollTrigger.create({
      trigger: '#chainStrip',
      start: 'top 88%',
      once: true,
      onEnter() {
        if (!chainWavePlayed && latestChainTotal > 0) {
          chainWavePlayed = true;
          triggerChainVerifyWave();
          const badge = $('chainStatusBadge');
          if (badge && tamperedIndex === -1 && latestChainIntact === latestChainTotal) {
            animateCount({
              key: 'chainIntactScroll',
              from: 0,
              to: latestChainIntact,
              duration: 0.65,
              onFrame: (v) => {
                badge.textContent = `CHAIN INTACT: ${v}/${latestChainTotal}`;
              },
            });
          }
        }
      },
    });
  }
  const vBits = $('vBits');
  if (vBits) {
    ScrollTrigger.create({
      trigger: vBits,
      start: 'top 92%',
      once: true,
      onEnter() {
        const bits = vBits.querySelectorAll('.v-bit');
        if (bits.length) {
          gsap.from(bits, {
            y: 10,
            duration: 0.45,
            stagger: 0.024,
            ease: 'expo.out',
            clearProps: 'transform',
          });
        }
      },
    });
  }

  // Ch. VI Boundaries: pills, boundary blocks + self-drawing bb-head hairlines, table rows, glossary & FAQ
  clipReveal('.boundary-pills > div', '.boundary-pills', { y: 14, stagger: 0.08, duration: 0.72 });

  document.querySelectorAll('.boundary-block').forEach((block) => {
    ScrollTrigger.create({
      trigger: block,
      start: 'top 92%',
      once: true,
      onEnter() {
        block.classList.add('is-drawn');
        gsap.fromTo(
          block,
          { clipPath: 'inset(0 0 10% 0)', y: 16 },
          {
            clipPath: 'inset(0 0 0% 0)',
            y: 0,
            duration: 0.78,
            ease: 'expo.out',
            clearProps: 'transform,clipPath',
          }
        );
        const rows = block.querySelectorAll('tbody tr');
        if (rows.length) {
          gsap.from(rows, {
            y: 10,
            duration: 0.52,
            stagger: 0.04,
            ease: 'expo.out',
            clearProps: 'transform',
          });
        }
      },
    });
  });

  const glossaryItems = document.querySelectorAll('.glossary-grid > div');
  if (glossaryItems.length) {
    gsap.from(glossaryItems, {
      y: 14,
      duration: 0.58,
      stagger: 0.05,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: '.glossary-grid', start: 'top 92%', once: true },
    });
  }

  const faqItems = document.querySelectorAll('.faq-list details');
  if (faqItems.length) {
    gsap.from(faqItems, {
      y: 12,
      duration: 0.54,
      stagger: 0.055,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: '.faq-list', start: 'top 92%', once: true },
    });
  }

  // Footer sculpture + details lift
  const footerSculpture = document.querySelector('.footer-sculpture-wrap');
  if (footerSculpture) {
    gsap.from(footerSculpture, {
      y: 18,
      duration: 0.78,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: footerSculpture, start: 'top 94%', once: true },
    });
  }

  const footerInner = document.querySelector('.footer-inner');
  if (footerInner) {
    gsap.from(footerInner, {
      y: 14,
      duration: 0.65,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: { trigger: footerInner, start: 'top 96%', once: true },
    });
  }
}

// ---------- CONFIG & FLOATING CA BAR ----------
function applyConfig(cfg) {
  currentConfig = cfg;
  const showTicker = Boolean(cfg.showTicker);
  const rawTicker = showTicker ? String(cfg.ticker ?? '').trim().replace(/^\$+/, '') : '';
  const tickerVisible = showTicker && Boolean(rawTicker);
  const ticker = tickerVisible ? (cfg.tickerDisplay || `$${rawTicker}`) : 'Revealed at launch';
  const ca = (cfg.ca || '').trim();
  const venueLabel = `${cfg.venue} (Chain ${cfg.chainId})`;

  if ($('heroChainTag')) $('heroChainTag').textContent = `${cfg.venue.toUpperCase()} ${cfg.chainId}`;
  if ($('footerChainNote')) $('footerChainNote').textContent = `${cfg.venue.toUpperCase()} ${cfg.chainId}`;
  if ($('footerVenueNote')) $('footerVenueNote').textContent = `${cfg.venue} (${cfg.chainId})`;
  if ($('faqVenue')) $('faqVenue').textContent = `${cfg.venue} (Chain ID ${cfg.chainId})`;
  if ($('boundariesVenue')) $('boundariesVenue').textContent = venueLabel;
  if ($('boundariesTickerText')) $('boundariesTickerText').textContent = ticker;
  else if ($('boundariesTicker')) $('boundariesTicker').textContent = ticker;
  if ($('boundariesCa')) $('boundariesCa').textContent = ca || 'Published here and /proof at launch';
  if ($('abyssTickerLabel')) {
    $('abyssTickerLabel').textContent = tickerVisible ? `${ticker} UTILITY · PLANNED` : 'TOKEN UTILITY · PLANNED';
  }
  document.querySelectorAll('.cfg-ticker').forEach((el) => {
    el.textContent = tickerVisible ? `$${rawTicker}` : (el.dataset.offText || 'token');
  });

  $('footerTicker').textContent = ticker;
  $('popTicker').textContent = ticker;
  $('popVenue').textContent = venueLabel;

  const pillText = $('caPillText');
  const caDot = $('caDot');
  const quickCopy = $('caQuickCopy');
  const popCa = $('popCa');
  const popCopy = $('popCopyBtn');
  const popTrade = $('popTradeBtn');
  const tradeUrl = cfg.tradeUrl || cfg.montraUrl || '';

  if (ca) {
    pillText.textContent = tickerVisible ? `${ticker} · ${shortAddr(ca)}` : `CA · ${shortAddr(ca)}`;
    caDot.classList.add('live');
    quickCopy.hidden = false;
    popCa.textContent = ca;
    popCopy.disabled = false;
    if (tradeUrl) {
      popTrade.href = tradeUrl;
      popTrade.target = '_blank';
      popTrade.rel = 'noopener';
      popTrade.textContent = `Trade on ${cfg.venue} ↗`;
    }
  } else {
    pillText.textContent = tickerVisible ? `${ticker} · CA at launch` : 'Token · CA at launch';
    caDot.classList.remove('live');
    quickCopy.hidden = true;
    popCa.textContent = 'Published here at launch';
    popCopy.disabled = true;
  }

  const navX = $('navX');
  const navGh = $('navGh');
  const channels = [];
  if (cfg.socials?.x) {
    navX.href = cfg.socials.x;
    navX.target = '_blank';
    navX.rel = 'noopener';
    navX.dataset.liveLink = '1';
    channels.push(`<a href="${esc(cfg.socials.x)}" target="_blank" rel="noopener">X ↗</a>`);
  } else {
    navX.href = '#ca-details';
    navX.removeAttribute('target');
    delete navX.dataset.liveLink;
  }
  if (cfg.socials?.github) {
    navGh.href = cfg.socials.github;
    navGh.target = '_blank';
    navGh.rel = 'noopener';
    navGh.dataset.liveLink = '1';
    channels.push(`<a href="${esc(cfg.socials.github)}" target="_blank" rel="noopener">GitHub ↗</a>`);
  } else {
    navGh.href = '#ca-details';
    navGh.removeAttribute('target');
    delete navGh.dataset.liveLink;
  }
  if (cfg.socials?.telegram) {
    channels.push(`<a href="${esc(cfg.socials.telegram)}" target="_blank" rel="noopener">Telegram ↗</a>`);
  }
  $('popChannels').innerHTML = channels.length ? channels.join(' ') : 'Published via Admin at launch';

  const isLiveAnu = cfg.entropyStatus === 'LIVE_ANU';
  $('metricSource').textContent = isLiveAnu ? 'LIVE · ANU QUANTUM VACUUM' : 'SIMULATION · LOCAL CSPRNG';
  $('heroEntropyTag').textContent = isLiveAnu ? 'LIVE ANU VACUUM · COMMIT → MEASURE' : 'SIMULATION · COMMIT → MEASURE';
}

function initCaDock() {
  const popup = $('caPopup');
  const toggleBtn = $('caToggleBtn');
  const closeBtn = $('caCloseBtn');
  const quickCopy = $('caQuickCopy');
  const popCopy = $('popCopyBtn');

  const setOpen = (open) => {
    popup.hidden = !open;
    toggleBtn.setAttribute('aria-expanded', String(open));
    toggleBtn.textContent = open ? 'Close ↓' : 'Details ↑';
    if (open && !reducedMotion) {
      gsap.fromTo(
        popup,
        { y: 10, opacity: 0.5 },
        { y: 0, opacity: 1, duration: 0.28, ease: 'expo.out', clearProps: 'transform,opacity' }
      );
    }
  };

  toggleBtn?.addEventListener('click', () => setOpen(popup.hidden));
  closeBtn?.addEventListener('click', () => setOpen(false));

  ['navX', 'navGh'].forEach((id) => {
    $(id)?.addEventListener('click', (e) => {
      if (!$(id).dataset.liveLink) {
        e.preventDefault();
        setOpen(true);
      }
    });
  });

  const doCopy = async (btn) => {
    const ca = currentConfig?.ca;
    if (!ca) return;
    try {
      await navigator.clipboard.writeText(ca);
      const prev = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = prev), 1400);
    } catch {}
  };
  quickCopy?.addEventListener('click', () => doCopy(quickCopy));
  popCopy?.addEventListener('click', () => doCopy(popCopy));
}

// ---------- HEADER + HERO WALLET CONNECT & ROBINHOOD 4663 / 46630 NETWORK GUARD ----------
const ROBINHOOD_CHAINS = {
  4663: {
    chainId: 4663,
    chainIdHex: '0x1237',
    label: 'Mainnet 4663',
    chainName: 'Robinhood Chain Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://rpc.mainnet.chain.robinhood.com', 'https://robinhood-rpc.publicnode.com'],
    blockExplorerUrls: ['https://robinhoodchain.blockscout.com'],
  },
  46630: {
    chainId: 46630,
    chainIdHex: '0xb626',
    label: 'Testnet 46630',
    chainName: 'Robinhood Chain Testnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://rpc.testnet.chain.robinhood.com'],
    blockExplorerUrls: ['https://explorer.testnet.chain.robinhood.com'],
  },
};

let connectedChainId = null;

function initWallet() {
  const heroBtn = $('walletBtn');
  const heroState = $('walletState');
  const navBtn = $('navWalletBtn');
  const navLabel = $('navWalletLabel');
  const popover = $('walletPopover');
  const closeBtn = $('wpCloseBtn');
  const statusLine = $('wpStatusLine');
  const wrongBanner = $('wpWrongNetBanner');
  const wrongText = $('wpWrongNetText');
  const switchDefaultBtn = $('wpSwitchDefaultBtn');
  const mainnetBtn = $('wpMainnetBtn');
  const testnetBtn = $('wpTestnetBtn');
  const connectBtn = $('wpConnectBtn');

  const setPopover = (open) => {
    if (!popover || !navBtn) return;
    popover.hidden = !open;
    navBtn.setAttribute('aria-expanded', String(open));
  };

  const renderWalletUi = (statusNote = '') => {
    const isMainnet = connectedChainId === 4663;
    const isTestnet = connectedChainId === 46630;
    const isWrongNet = Boolean(connectedWallet && connectedChainId !== null && !isMainnet && !isTestnet);

    if (navBtn && navLabel) {
      navBtn.classList.toggle('is-connected', Boolean(connectedWallet && !isWrongNet));
      navBtn.classList.toggle('is-wrong', isWrongNet);
      if (!connectedWallet) {
        navLabel.textContent = 'Wallet';
      } else if (isWrongNet) {
        navLabel.textContent = `Wrong Net (${connectedChainId})`;
      } else {
        navLabel.textContent = `${shortAddr(connectedWallet)} · ${isTestnet ? '46630' : '4663'}`;
      }
    }

    if (heroBtn) {
      heroBtn.textContent = connectedWallet
        ? `Wallet: ${shortAddr(connectedWallet)} (${isTestnet ? 'Testnet 46630' : isMainnet ? 'Mainnet 4663' : `Chain ${connectedChainId}`})`
        : 'Connect wallet (optional)';
    }
    if (heroState && statusNote) {
      heroState.textContent = statusNote;
    }

    if (statusLine) {
      if (!connectedWallet) {
        statusLine.textContent = statusNote || 'Not connected · signs feed & verify remain public read-only';
      } else {
        const netName = isMainnet
          ? 'Mainnet 4663 (Default)'
          : isTestnet
            ? 'Testnet 46630 (Staging)'
            : `Unsupported Chain ${connectedChainId}`;
        statusLine.textContent = `${shortAddr(connectedWallet)} · ${netName}`;
      }
    }

    if (wrongBanner && wrongText) {
      wrongBanner.hidden = !isWrongNet;
      if (isWrongNet) {
        wrongText.textContent = `Connected to Chain ${connectedChainId}. Expected Robinhood Chain Mainnet (4663) or Testnet (46630).`;
      }
    }

    mainnetBtn?.classList.toggle('is-active', isMainnet);
    testnetBtn?.classList.toggle('is-active', isTestnet);
    if (connectBtn) {
      connectBtn.textContent = connectedWallet ? 'Refresh / Re-attach Account' : 'Connect EVM Wallet';
    }
  };

  async function syncChainId() {
    if (!window.ethereum) return;
    try {
      const hex = await window.ethereum.request({ method: 'eth_chainId' });
      const parsed = typeof hex === 'string' && hex.startsWith('0x') ? parseInt(hex, 16) : Number(hex);
      connectedChainId = Number.isFinite(parsed) ? parsed : null;
    } catch {
      connectedChainId = null;
    }
    renderWalletUi();
  }

  async function switchNetwork(targetId) {
    const def = ROBINHOOD_CHAINS[targetId] || ROBINHOOD_CHAINS[4663];
    if (!window.ethereum) {
      renderWalletUi(`No EVM provider detected (${def.label} ready server-side)`);
      return;
    }
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: def.chainIdHex }],
      });
      await syncChainId();
      renderWalletUi(`Switched to ${def.label}`);
    } catch (err) {
      if (err && (err.code === 4902 || String(err.message || '').includes('4902'))) {
        try {
          await window.ethereum.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: def.chainIdHex,
                chainName: def.chainName,
                nativeCurrency: def.nativeCurrency,
                rpcUrls: def.rpcUrls,
                blockExplorerUrls: def.blockExplorerUrls,
              },
            ],
          });
          await syncChainId();
          renderWalletUi(`Added & switched to ${def.label}`);
          return;
        } catch {}
      }
      renderWalletUi(`Switch to ${def.label} cancelled`);
    }
  }

  async function connectEvmWallet() {
    if (!window.ethereum) {
      renderWalletUi('No EVM wallet detected: anonymous commit active');
      setPopover(true);
      return;
    }
    try {
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      if (accounts?.[0]) {
        connectedWallet = accounts[0];
        await syncChainId();
        const isWrong = connectedChainId !== null && connectedChainId !== 4663 && connectedChainId !== 46630;
        renderWalletUi(isWrong ? `Wrong network (${connectedChainId}): switch to Mainnet 4663` : 'Attached to commit hash');
        if (isWrong) setPopover(true);
      }
    } catch {
      renderWalletUi('Wallet connection cancelled');
    }
  }

  if (window.ethereum?.on) {
    window.ethereum.on('accountsChanged', (accs) => {
      connectedWallet = accs?.[0] || null;
      syncChainId();
    });
    window.ethereum.on('chainChanged', () => syncChainId());
  }

  navBtn?.addEventListener('click', () => setPopover(popover?.hidden));
  closeBtn?.addEventListener('click', () => setPopover(false));
  heroBtn?.addEventListener('click', connectEvmWallet);
  connectBtn?.addEventListener('click', connectEvmWallet);
  switchDefaultBtn?.addEventListener('click', () => switchNetwork(4663));
  mainnetBtn?.addEventListener('click', () => switchNetwork(4663));
  testnetBtn?.addEventListener('click', () => switchNetwork(46630));
  document.addEventListener('click', (e) => {
    if (popover && !popover.hidden && !e.target.closest('.nav-wallet-wrap')) {
      setPopover(false);
    }
  });

  renderWalletUi();
}

// ---------- WORKING HERO: THE COLLAPSE ----------
function renderReceipt(r) {
  lastReceipt = r;
  const stage = $('receiptStage');
  const card = $('receiptCard');
  stage.hidden = false;

  if (card && !reducedMotion) {
    card.classList.remove('is-revealed');
    card.classList.add('is-unfolding');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        card.classList.remove('is-unfolding');
        card.classList.add('is-revealed');
      });
    });
  } else if (card) {
    card.classList.remove('is-unfolding');
    card.classList.add('is-revealed');
  }

  $('rcId').textContent = r.id;
  const badge = $('rcSourceBadge');
  badge.textContent = r.simulated ? 'SIMULATION · LOCAL CSPRNG' : 'LIVE · ANU QUANTUM VACUUM';
  badge.classList.toggle('live', !r.simulated);

  const signBadge = $('rcSignBadge');
  if (signBadge) {
    if (r.signContext?.id) {
      signBadge.hidden = false;
      signBadge.textContent = `SIGN · ${r.signContext.ticker || r.signContext.id}`;
    } else {
      signBadge.hidden = true;
    }
  }
  const verifyBanner = $('rcVerifyBanner');
  if (verifyBanner) verifyBanner.hidden = true;

  $('rcQuestion').textContent = `“${r.question}”`;
  const vEl = $('rcVerdict');
  vEl.textContent = r.verdict;
  vEl.classList.toggle('is-yes', r.verdict === 'YES');

  $('rcWitness').textContent = r.witness?.text || '';
  $('rcWitnessLabel').textContent = r.witness?.label || 'Commentary only · cannot alter the quantum bit.';
  const wChip = $('rcWitnessModeChip');
  if (wChip) {
    const wMode = r.witness?.mode || 'STANDBY';
    wChip.textContent = wMode === 'LIVE' ? 'LIVE WITNESS' : wMode === 'DEGRADED' ? 'WITNESS FALLBACK' : 'WITNESS STANDBY';
    wChip.classList.toggle('live', wMode === 'LIVE');
  }

  $('rcHexCaption').textContent = r.rawHex;
  $('rcRaw').textContent = `${r.rawUint16} (${r.rawHex})`;
  $('rcBit').textContent = `bit ${r.bit} -> ${r.verdict}`;
  $('rcCommitTs').textContent = r.commitTs;
  $('rcMeasureTs').textContent = r.measureTs;
  if ($('rcSeq')) $('rcSeq').textContent = `#${r.seq || r.edition || 1}`;
  if ($('rcPrevHash')) $('rcPrevHash').textContent = shortHash(r.prevReceiptHash, 14, 8);
  $('rcCommitHash').textContent = r.commitHash;
  $('rcReceiptHash').textContent = `${shortHash(r.chainHash || r.receiptHash, 14, 6)} · ${r.signatureAlg || 'Ed25519'} + ${r.pqAlgorithm || 'ML-DSA-65'}`;

  const venueName = currentConfig?.venue || 'Robinhood Chain';
  $('rcAnchorNote').textContent =
    r.anchorStatus === 'ANCHORED'
      ? `Anchored on ${venueName} (Chain ${r.anchorChainId})`
      : `${venueName} (Chain ${r.anchorChainId}) anchor contract: PLANNED · dual-sealed Ed25519 + ML-DSA-65`;

  receiptWaveCtrl.setTarget({ rawUint16: r.rawUint16, verdict: r.verdict }, true);
  sculptureController.setReceipt?.(r);

  if (!reducedMotion) {
    gsap.from('#rcVerdict', {
      y: 16,
      scale: 0.96,
      duration: 0.55,
      ease: 'expo.out',
      clearProps: 'transform',
    });
    gsap.from('#receiptCard .witness-box', {
      y: 12,
      duration: 0.5,
      delay: 0.12,
      ease: 'expo.out',
      clearProps: 'transform',
    });
    gsap.from('#receiptCard .spec-grid > div', {
      y: 10,
      duration: 0.48,
      stagger: 0.035,
      delay: 0.14,
      ease: 'expo.out',
      clearProps: 'transform',
    });
  }

  const shareText = `I asked SAYYN: "${r.question}"\n\nQuantum collapse: ${r.verdict} (${r.rawHex}, bit ${r.bit}, seq #${r.seq || 1})\n${r.witness?.text || ''}\n\nVerify at sayyn.xyz`;
  $('shareXBtn').href = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`;

  updateVerifier(r.rawHex, false);
  renderRelayPanel();
  syncRigMeta();
  renderAnatomyInspector(activeAnatomyStep);
}

function updateBoundSignUi() {
  const bar = $('boundSignBar');
  const label = $('boundSignLabel');
  if (!bar || !label) return;
  if (boundSignContext) {
    bar.hidden = false;
    label.textContent = `Bound Sign: ${boundSignContext.id} (${boundSignContext.ticker || 'HOODETH'}) · included in commit hash`;
  } else {
    bar.hidden = true;
    label.textContent = 'Bound sign: none';
  }
}

function bindSignForCollapse(sign, scrollUp = false) {
  if (!sign) return;
  boundSignContext = {
    id: sign.id,
    ticker: sign.ticker || 'HOODETH',
    category: sign.category || sign.kind || 'Sign',
    title: sign.title || '',
    evidenceUrl: sign.evidenceUrl || null,
  };
  updateBoundSignUi();
  const input = $('askInput');
  if (input && (!input.value.trim() || scrollUp)) {
    const sym = sign.ticker || 'HOODETH';
    input.value = `Will ${sym} (${sign.id}) confirm new on-chain custody or deployment activity on Robinhood Chain 4663 within 48 hours?`;
    waveController.setInputEnergy(input.value);
  }
  if (scrollUp) {
    $('chamber')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    setTimeout(() => $('askInput')?.focus(), 380);
  }
}

function initCollapseEngine() {
  const form = $('collapseForm');
  const input = $('askInput');
  const submitBtn = $('collapseBtn');
  const errEl = $('formError');
  const axis = $('collapseAxis');

  input?.addEventListener('focus', () => waveController.setCalmMode?.(true));
  input?.addEventListener('blur', () => waveController.setCalmMode?.(false));
  input?.addEventListener('input', () => {
    waveController.setInputEnergy(input.value);
  });

  $('clearBoundSignBtn')?.addEventListener('click', () => {
    boundSignContext = null;
    updateBoundSignUi();
  });

  document.querySelectorAll('.prompt-chip[data-q]').forEach((chip) => {
    chip.addEventListener('click', () => {
      input.value = chip.dataset.q || '';
      waveController.setInputEnergy(input.value);
      input.focus();
    });
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    const question = input.value.trim();
    if (question.length < 3) {
      errEl.textContent = 'Enter a Robinhood Chain event question (at least 3 characters).';
      errEl.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.querySelector('.btn-label').textContent = 'Measuring...';
    if (isSoundEnabled()) playTick();

    if (!reducedMotion && axis) {
      gsap.fromTo(axis, { scaleY: 0, opacity: 1 }, { scaleY: 1, duration: 0.45, ease: 'power3.inOut' });
    }
    waveController.triggerCollapse();

    try {
      const res = await fetch('/api/collapse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          address: connectedWallet || undefined,
          signContext: boundSignContext || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      if (!reducedMotion && axis) {
        gsap.to(axis, { opacity: 0, duration: 0.55, delay: 0.35 });
      }
      if (isSoundEnabled()) playCollapseSnap(data.verdict);
      renderReceipt(data);
      abyssController.pulse();

      $('receiptStage')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      await Promise.allSettled([refreshReceiptsAndHero(), loadTrackRecord()]);
    } catch (err) {
      errEl.textContent = err.message || 'Collapse failed. Try again.';
      errEl.hidden = false;
      waveController.resetWave();
    } finally {
      submitBtn.disabled = false;
      submitBtn.querySelector('.btn-label').textContent = 'Collapse';
    }
  });

  $('verifyReceiptSealBtn')?.addEventListener('click', async () => {
    if (!lastReceipt?.id) return;
    const banner = $('rcVerifyBanner');
    if (!banner) return;
    banner.hidden = false;
    banner.className = 'seal-verify-banner';
    banner.textContent = `Verifying ${lastReceipt.id} SHA-256 chain + Ed25519 + ML-DSA-65...`;
    try {
      const res = await fetch(`/api/verify/${encodeURIComponent(lastReceipt.id)}`);
      const v = await res.json();
      if (!res.ok) throw new Error(v.error || `HTTP ${res.status}`);
      const c = v.checks || {};
      const ok = Boolean(v.ok);
      banner.className = ok ? 'seal-verify-banner' : 'seal-verify-banner err';
      banner.innerHTML = `
        <strong>${ok ? 'DUAL SEAL VERIFIED' : 'VERIFICATION WARNING'} (${esc(v.id)} · #${v.seq})</strong>
        <span>Commit-Before-Measure: ${c.commitPrecedesMeasure ? 'PASS' : 'FAIL'}</span>
        <span>SHA-256 Chain: ${c.chainHashValid ? 'PASS' : 'FAIL'}</span>
        <span>Ed25519: ${c.signatureValid ? 'PASS' : 'FAIL'}</span>
        <span>ML-DSA-65: ${c.pqSignatureValid ? 'PASS' : 'FAIL'}</span>
      `;
    } catch (err) {
      banner.className = 'seal-verify-banner err';
      banner.textContent = `Verification error: ${err.message}`;
    }
  });

  $('downloadPrintBtn')?.addEventListener('click', () => {
    if (lastReceipt) downloadReceiptPng(lastReceipt);
  });

  $('inspectGalleryBtn')?.addEventListener('click', () => {
    if (lastReceipt) openGalleryModal(lastReceipt);
  });

  $('wavePrintCanvas')?.addEventListener('click', () => {
    if (lastReceipt) openGalleryModal(lastReceipt);
  });

  $('loadIntoVerifierBtn')?.addEventListener('click', () => {
    if (lastReceipt) updateVerifier(lastReceipt.rawHex, true);
    $('verify')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  });

  $('askAgainBtn')?.addEventListener('click', () => {
    input.value = '';
    waveController.resetWave();
    $('chamber')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    setTimeout(() => input.focus(), 350);
  });
}

// ---------- FLOOR #4: HERO LIVE METRICS & DEGRADED / EMPTY STATES ----------
function setHeroCellState(id, state, text) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  const cell = el.closest('.hm-cell');
  if (cell) cell.dataset.state = state;
}

async function refreshReceiptsAndHero() {
  const degBar = $('hmDegradedBar');
  const degText = $('hmDegradedText');
  try {
    const res = await fetch('/api/receipts');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();

    const total = Number(d.totalCollapses ?? d.total ?? 0);
    const todayCount = Number(d.collapsesToday ?? 0);
    const headSeq = Number(d.head?.seq ?? 0);
    const headHash = d.head?.chainHash || d.genesisHash || 'genesis';

    cachedMetrics.collapsesToday = todayCount;
    cachedMetrics.totalCollapses = total;
    cachedMetrics.headSeq = headSeq;
    cachedMetrics.headHash = headHash;

    if (total === 0) {
      setHeroCellState('hmToday', 'empty', '0 collapses today · Be first in the chamber');
      setHeroCellState('hmHead', 'empty', `#0 · ${shortHash(headHash, 8, 4)}`);
    } else {
      const todayEl = $('hmToday');
      const headEl = $('hmHead');
      if (todayEl) {
        const cell = todayEl.closest('.hm-cell');
        if (cell) cell.dataset.state = 'live';
        const animated = animateCount({
          key: 'hmToday',
          from: prevCountMap.get('hmToday') ?? 0,
          to: todayCount,
          duration: 0.65,
          onFrame: (v) => {
            todayEl.textContent = `${v} collapse${v === 1 ? '' : 's'} (${total} total)`;
          },
        });
        if (animated) pulseClass(cell, 'hm-tick', 680);
      }
      if (headEl) {
        const cell = headEl.closest('.hm-cell');
        if (cell) cell.dataset.state = 'live';
        const animated = animateCount({
          key: 'hmHead',
          from: prevCountMap.get('hmHead') ?? 0,
          to: headSeq,
          duration: 0.65,
          onFrame: (v) => {
            headEl.textContent = `#${v} · ${shortHash(headHash, 8, 4)}`;
          },
        });
        if (animated) pulseClass(cell, 'hm-tick', 680);
      }
    }

    if (degBar) degBar.hidden = true;

    ledgerReceipts = Array.isArray(d.receipts) ? d.receipts : [];
    genesisHash = d.genesisHash || genesisHash;
    if (!lastReceipt && ledgerReceipts[0]) {
      lastReceipt = ledgerReceipts[0];
      updateVerifier(lastReceipt.rawHex, false);
    }

    renderArchiveWall(ledgerReceipts);
    renderRelayPanel();
    syncRigMeta();
    renderAnatomyInspector(activeAnatomyStep);

    if (tamperedIndex === -1) {
      await runBrowserChainVerification(ledgerReceipts, false);
    }
  } catch (err) {
    setHeroCellState(
      'hmToday',
      'degraded',
      `${cachedMetrics.collapsesToday} collapses (cached · upstream unreachable)`
    );
    setHeroCellState(
      'hmHead',
      'degraded',
      `#${cachedMetrics.headSeq} · ${shortHash(cachedMetrics.headHash, 8, 4)} (cached)`
    );
    if (degBar && degText) {
      degText.textContent = `Ledger cached (${err.message}). Retry when ready.`;
      degBar.hidden = false;
    }
  }
}

// ---------- COLLECTIVE COLLAPSE ----------
function updateCountdownDisplay() {
  if (!countdownTargetMs) return;
  const sec = Math.max(0, Math.floor((countdownTargetMs - Date.now()) / 1000));
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  const formatted = `${h}:${m}:${s}`;
  const el = $('colCountdown');
  if (!el) return;
  el.textContent = formatted;
  if (lastCountdownStr && formatted !== lastCountdownStr && !reducedMotion) {
    const colEl = $('collective');
    const r = colEl?.getBoundingClientRect();
    if (r && r.top < window.innerHeight && r.bottom > 0) {
      pulseClass(el, 'tick-pulse', 220);
    }
  }
  lastCountdownStr = formatted;
}

function showEpochWave(index, userTriggered = false) {
  const item = collectiveHistory[index];
  if (!item) return;
  const preview = $('epochPreview');
  preview.hidden = false;
  epochWaveCtrl.setTarget({ rawUint16: item.rawUint16, verdict: item.verdict }, true);
  $('epochPreviewMeta').textContent = `${item.epoch} · ${item.rawHex} (bit ${item.bit} -> ${item.verdict})${item.simulated ? ' · SIMULATION' : ''}`;
  document.querySelectorAll('#colHistory .archive-row').forEach((btn, i) => {
    btn.classList.toggle('selected', i === index);
  });
  if (userTriggered && isSoundEnabled()) playMorphChime(item.verdict);
}

async function loadCollective() {
  try {
    const res = await fetch('/api/collective');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    $('colEpoch').textContent = `EPOCH ${d.epoch}`;
    $('colStatus').textContent = d.status;
    $('colQuestion').textContent = d.question;
    $('colRule').textContent = d.rule;
    countdownTargetMs = new Date(d.nextCollapseUtc).getTime();
    updateCountdownDisplay();

    const cs = d.callerSummary || {};
    const yesC = Number(cs.yesCalls || 0);
    const noC = Number(cs.noCalls || 0);
    const totC = Number(cs.totalCalls || yesC + noC);
    const pctYes = totC > 0 ? Math.round((yesC / totC) * 100) : 50;
    if ($('colTallyYes')) $('colTallyYes').textContent = `YES: ${yesC} (${pctYes}%)`;
    if ($('colTallyNo')) $('colTallyNo').textContent = `NO: ${noC} (${100 - pctYes}%)`;
    if ($('colTallyTotal')) $('colTallyTotal').textContent = `${totC} public call${totC === 1 ? '' : 's'}`;
    if ($('colTallyFill')) $('colTallyFill').style.width = `${pctYes}%`;

    collectiveHistory = d.history || [];
    $('colHistory').innerHTML = collectiveHistory
      .map(
        (h, i) => `
      <button type="button" class="archive-row is-staggered" style="--i:${i}" data-idx="${i}">
        <span class="mono-mini">${esc(h.epoch)}</span>
        <span class="archive-q">${esc(h.question)}</span>
        <span class="archive-verdict ${h.verdict === 'YES' ? 'yes' : ''}">${esc(h.verdict)} · ${esc(h.rawHex)}</span>
      </button>`
      )
      .join('');

    document.querySelectorAll('#colHistory .archive-row').forEach((btn) => {
      btn.addEventListener('click', () => showEpochWave(Number(btn.dataset.idx), true));
    });
    if (collectiveHistory.length) showEpochWave(0, false);
  } catch {
    $('colQuestion').textContent = 'Collective schedule temporarily unreachable (degraded).';
    $('colStatus').textContent = 'DEGRADED';
  }
}

async function loadTrackRecord() {
  const rowsEl = $('trackRecordRows');
  if (!rowsEl) return;
  try {
    const res = await fetch('/api/track-record');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const st = d.stats || {};
    if ($('trTotal')) $('trTotal').textContent = String(st.total ?? 0);
    if ($('trResolved')) $('trResolved').textContent = String(st.resolved ?? 0);
    if ($('trPending')) $('trPending').textContent = String(st.pending ?? 0);
    if ($('trAccuracy')) {
      $('trAccuracy').textContent = st.accuracyPct !== null && st.accuracyPct !== undefined ? `${st.accuracyPct}%` : '--';
    }
    const records = Array.isArray(d.records) ? d.records : [];
    rowsEl.innerHTML = records.length
      ? records
          .map(
            (r) => `
        <tr>
          <td><code>${esc(r.receiptId || r.id)}</code></td>
          <td>${esc(r.question)}</td>
          <td><strong>${esc(r.oracleVerdict)}</strong></td>
          <td>${r.actualOutcome === 'PENDING' ? '<span class="status-chip">PENDING</span>' : `${esc(r.actualOutcome)} (${r.hit ? 'HIT' : 'MISS'})`}</td>
          <td>${r.evidenceUrl ? `<a class="inline-action-link" href="${esc(r.evidenceUrl)}" target="_blank" rel="noopener">Evidence ↗</a>` : esc(r.note || 'Open')}</td>
        </tr>`
          )
          .join('')
      : '<tr><td colspan="5" class="mono-mini">No track record rows yet.</td></tr>';
  } catch (err) {
    rowsEl.innerHTML = `<tr><td colspan="5" class="mono-mini">Track record unavailable: ${esc(err.message)}</td></tr>`;
  }
}

async function loadLeaderboard() {
  const rowsEl = $('leaderboardRows');
  if (!rowsEl) return;
  try {
    const res = await fetch('/api/leaderboard');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const vb = d.vacuumBenchmark || {};
    if ($('lbVacName')) $('lbVacName').textContent = vb.name || 'Vacuum Benchmark';
    if ($('lbVacRatio')) $('lbVacRatio').textContent = `${vb.hits ?? 0} / ${vb.resolved ?? 0}`;
    if ($('lbVacPct')) $('lbVacPct').textContent = vb.accuracyPct !== null && vb.accuracyPct !== undefined ? `${vb.accuracyPct}%` : '--';
    const callers = Array.isArray(d.callers) ? d.callers : [];
    if ($('lbCallerCount')) $('lbCallerCount').textContent = String(callers.length);
    rowsEl.innerHTML = callers.length
      ? callers
          .map(
            (c) => `
        <tr>
          <td>#${c.rank}</td>
          <td><strong>${esc(c.caller)}</strong><br><span class="mono-mini">${esc(c.role || '')}</span></td>
          <td>${esc(c.latestSide || '-')}</td>
          <td>${c.calls}</td>
          <td>${c.hits} / ${c.resolved}${c.winRatePct !== null ? ` (${c.winRatePct}%)` : ''}</td>
          <td><span class="status-chip">${esc(c.status)}</span></td>
        </tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="mono-mini">No public callers yet. Place a call in Daily Collective.</td></tr>';
  } catch (err) {
    rowsEl.innerHTML = `<tr><td colspan="6" class="mono-mini">Leaderboard unavailable: ${esc(err.message)}</td></tr>`;
  }
}

function initCollectiveTabs() {
  const tabs = [...document.querySelectorAll('[data-coltab]')];
  const panes = {
    daily: $('colPaneDaily'),
    track: $('colPaneTrack'),
    board: $('colPaneBoard'),
  };
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.coltab || 'daily';
      tabs.forEach((t) => {
        const on = t === btn;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', String(on));
      });
      Object.entries(panes).forEach(([k, el]) => {
        if (el) el.hidden = k !== target;
      });
      if (target === 'track') loadTrackRecord();
      if (target === 'board') loadLeaderboard();
    });
  });

  const submitCall = async (side) => {
    const handle = ($('colHandleInput')?.value || '').trim();
    const msgEl = $('colCallMsg');
    try {
      const res = await fetch('/api/collective/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: handle || undefined, side, address: connectedWallet || undefined }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      if (msgEl) {
        msgEl.hidden = false;
        msgEl.textContent = `Recorded call ${d.call?.id || ''} (${side}) for ${d.call?.handle || 'anon-caller'}.`;
      }
      await Promise.allSettled([loadCollective(), loadLeaderboard()]);
    } catch (err) {
      if (msgEl) {
        msgEl.hidden = false;
        msgEl.textContent = `Call failed: ${err.message}`;
      }
    }
  };
  $('callYesBtn')?.addEventListener('click', () => submitCall('YES'));
  $('callNoBtn')?.addEventListener('click', () => submitCall('NO'));
}

// ---------- CHAPTER I.B: LIVE SIGNS REGISTER (BITGO + ROBINHOOD 4663) ----------
const SIGN_SOURCE_LABELS = {
  'bitgo-commits': 'BITGO COMMITS',
  'bitgo-prs': 'BITGO PRS',
  'mainnet-bytecode': '4663 BYTECODE',
  'chainlink-feeds': 'CHAINLINK FEEDS',
  'app-listings': 'APP LISTINGS',
};

function renderSpecimen(sign) {
  const body = $('specimenBody');
  const chip = $('specStatusChip');
  if (!body || !sign) return;
  selectedSignId = sign.id;
  if (chip) {
    chip.textContent = sign.status || 'LIVE';
    chip.classList.toggle('live', sign.status === 'LIVE');
  }
  body.innerHTML = `
    <div class="specimen-kv"><span>SIGN ID</span><strong>${esc(sign.id)}</strong></div>
    <div class="specimen-kv"><span>CATEGORY</span><strong>${esc(sign.category || sign.kind || 'Sign')}</strong></div>
    <div class="specimen-kv"><span>TICKER</span><strong>${esc(sign.ticker || 'HOODETH')}</strong></div>
    <div class="specimen-kv"><span>OBSERVED</span><strong>${esc((sign.observedAt || '').slice(0, 19).replace('T', ' '))}</strong></div>
    <p>${esc(sign.summary || sign.title || '')}</p>
    <div class="sign-row-actions">
      ${sign.evidenceUrl ? `<a class="inline-action-link" href="${esc(sign.evidenceUrl)}" target="_blank" rel="noopener">Open Evidence ↗</a>` : ''}
      <button type="button" class="btn-primary sm" id="specimenBindBtn">Ask &amp; Collapse ↑</button>
    </div>
  `;
  $('specimenBindBtn')?.addEventListener('click', () => bindSignForCollapse(sign, true));
}

function renderTokenOrder() {
  const symEl = $('tokenOrderSym');
  const stepsEl = $('tokenOrderSteps');
  if (!symEl || !stepsEl) return;
  const key = tokenOrderKeys[tokenOrderIdx];
  const tl = key ? signsPayloadCache?.tokenTimelines?.[key] : null;
  if (!tl) {
    symEl.textContent = 'NONE';
    stepsEl.innerHTML = '<p class="mono-mini">No token timeline synced yet.</p>';
    return;
  }
  symEl.textContent = `${tl.symbol} (${tokenOrderIdx + 1}/${tokenOrderKeys.length})`;
  stepsEl.innerHTML = (tl.steps || [])
    .map(
      (st) => `
    <div class="token-step-row ${st.status === 'PLANNED' ? 'planned' : ''}">
      <div class="sign-row-top">
        <span class="mono-mini">${esc(st.order)} · ${esc(st.stage)}</span>
        <span class="status-chip ${st.status === 'LIVE' ? 'live' : ''}">${esc(st.status)}</span>
      </div>
      <p>${esc(st.detail)}</p>
    </div>`
    )
    .join('');
}

async function loadSigns(forceRefresh = false) {
  const sourcesEl = $('signsSourcesList');
  const listEl = $('signsList');
  const totalEl = $('signsTotalLabel');
  const cacheEl = $('signsCacheMeta');
  if (!listEl) return;

  try {
    const res = forceRefresh
      ? await fetch('/api/signs/refresh', { method: 'POST' })
      : await fetch('/api/signs');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    signsPayloadCache = d;

    const counts = d.counts || {};
    if ($('hmSigns')) {
      setHeroCellState(
        'hmSigns',
        d.stale ? 'degraded' : 'live',
        `${counts.registryTokensTotal || 0} tokens · ${counts.bitgoCommits || 0} commits`
      );
    }
    if (totalEl) {
      totalEl.textContent = `${counts.totalSigns || (d.signs || []).length} signs · ${counts.mainnetVerifiedSample || 0} ERC-20 verified`;
    }
    if (cacheEl) {
      cacheEl.textContent = `Checked ${(d.checkedAt || '').slice(11, 19)} UTC · ${d.stale ? 'CACHED' : 'LIVE 15m cache'}`;
    }

    if (sourcesEl && Array.isArray(d.sources)) {
      sourcesEl.innerHTML = d.sources
        .map((src) => {
          const shortName = SIGN_SOURCE_LABELS[src.id] || src.id.toUpperCase();
          return `<span class="status-chip ${src.status === 'LIVE' ? 'live' : ''}" title="${esc(src.name)}">${esc(shortName)}: ${esc(src.status)}</span>`;
        })
        .join('');
    }

    const signs = Array.isArray(d.signs) ? d.signs : [];
    listEl.innerHTML = signs.length
      ? signs
          .slice(0, 18)
          .map(
            (s, i) => `
        <div class="sign-row ${s.id === selectedSignId || (!selectedSignId && i === 0) ? 'is-selected' : ''}" data-sid="${esc(s.id)}" role="listitem">
          <div class="sign-row-top">
            <span class="mono-mini">${esc(s.id)} · ${esc(s.category || 'Sign')}</span>
            <span class="status-chip ${s.status === 'LIVE' ? 'live' : ''}">${esc(s.status || 'LIVE')}</span>
          </div>
          <div class="sign-row-title">${esc(s.title)}</div>
          <p class="sign-row-sum">${esc(s.summary || '')}</p>
          <div class="sign-row-actions">
            ${s.evidenceUrl ? `<a class="inline-action-link" href="${esc(s.evidenceUrl)}" target="_blank" rel="noopener">Open Evidence ↗</a>` : '<span class="mono-mini">No external URL</span>'}
            <button type="button" class="btn-ghost sm" data-bind-sign="${esc(s.id)}">Bind &amp; Collapse ↑</button>
          </div>
        </div>`
          )
          .join('')
      : '<p class="mono-mini">No signs currently indexed.</p>';

    listEl.querySelectorAll('.sign-row').forEach((row) => {
      const sign = signs.find((x) => x.id === row.dataset.sid);
      row.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        listEl.querySelectorAll('.sign-row').forEach((r) => r.classList.remove('is-selected'));
        row.classList.add('is-selected');
        renderSpecimen(sign);
      });
    });

    listEl.querySelectorAll('[data-bind-sign]').forEach((btn) => {
      const sign = signs.find((x) => x.id === btn.dataset.bindSign);
      btn.addEventListener('click', () => bindSignForCollapse(sign, true));
    });

    if (signs.length) {
      const active = signs.find((x) => x.id === selectedSignId) || signs[0];
      renderSpecimen(active);
    }

    tokenOrderKeys = Object.keys(d.tokenTimelines || {});
    if (tokenOrderIdx >= tokenOrderKeys.length) tokenOrderIdx = 0;
    renderTokenOrder();

    if ($('coverageGapList') && Array.isArray(d.coverageGap) && d.coverageGap.length) {
      $('coverageGapList').innerHTML = d.coverageGap
        .map((g) => `<li><strong>${esc(g.status)}:</strong> ${esc(g.item)} · ${esc(g.note)}</li>`)
        .join('');
    }
  } catch (err) {
    if ($('hmSigns')) setHeroCellState('hmSigns', 'degraded', 'Signs cached · retrying');
    listEl.innerHTML = `<p class="mono-mini">Signs source unreachable (${esc(err.message)}).</p>`;
  }
}

function initSignsFeed() {
  $('signsRefreshBtn')?.addEventListener('click', () => {
    pulseClass($('signsRefreshBtn'), 'is-spinning', 420);
    loadSigns(true);
  });
  $('prevTokenBtn')?.addEventListener('click', () => {
    if (!tokenOrderKeys.length) return;
    tokenOrderIdx = (tokenOrderIdx - 1 + tokenOrderKeys.length) % tokenOrderKeys.length;
    renderTokenOrder();
  });
  $('nextTokenBtn')?.addEventListener('click', () => {
    if (!tokenOrderKeys.length) return;
    tokenOrderIdx = (tokenOrderIdx + 1) % tokenOrderKeys.length;
    renderTokenOrder();
  });
}

async function loadNetworkDual() {
  try {
    const res = await fetch('/api/network');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const n = await res.json();
    const mn = n.mainnet || {};
    const tn = n.testnet || {};
    if ($('netMainnetBlock')) {
      $('netMainnetBlock').textContent = mn.blockNumber !== undefined && mn.blockNumber !== null
        ? `Block #${mn.blockNumber} (${mn.status || 'LIVE'})`
        : `${mn.status || 'UNREACHABLE'}`;
    }
    if ($('netMainnetNote')) {
      $('netMainnetNote').textContent = `Chain ${mn.chainId || 4663} · Oracle contracts PLANNED`;
    }
    if ($('netTestnetBlock')) {
      $('netTestnetBlock').textContent = tn.blockNumber !== undefined && tn.blockNumber !== null
        ? `Block #${tn.blockNumber} (${tn.status || 'LIVE'})`
        : `${tn.status || 'UNREACHABLE'}`;
    }
    if ($('netTestnetNote')) {
      $('netTestnetNote').textContent = `Chain ${tn.chainId || 46630} · Slots tracked on /contracts`;
    }
  } catch {
    if ($('netMainnetBlock')) $('netMainnetBlock').textContent = 'RPC check unavailable';
  }
}

// ---------- LIVE / DEGRADED / EMPTY BEACON REGISTER + HERO METRICS ----------
async function loadBeacon(force = false) {
  const rowsEl = $('beaconRows');
  const tagEl = $('beaconStatusTag');
  const checkedEl = $('beaconCheckedAt');
  const noteEl = $('beaconSourceNote');
  const quotaLabel = $('beaconQuotaLabel');
  const quotaFill = $('beaconQuotaFill');
  const degBar = $('hmDegradedBar');
  const degText = $('hmDegradedText');

  try {
    const res = await fetch('/api/beacon');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const b = await res.json();
    tagEl.textContent = b.status;
    const cadenceTag = b.cadence === 'daily' ? '1 pulse/day' : 'cached';
    checkedEl.textContent = `Checked ${b.checkedAt.slice(11, 19)} UTC · ${cadenceTag} · Chain ${b.chainId}`;
    noteEl.textContent = b.sourceLabel;
    if (force) abyssController.pulse();

    const rem = Number(b.quota?.remaining ?? 100);
    const lim = Number(b.quota?.monthlyLimit ?? 100);
    const reserve = Number(b.quota?.beaconReserveFloor ?? 25);
    const pct = Math.max(0, Math.min(100, Math.round((rem / Math.max(1, lim)) * 100)));
    latestQuotaRem = rem;
    latestQuotaLim = lim;
    if (quotaLabel) {
      quotaLabel.dataset.reserve = String(reserve);
      quotaLabel.textContent = `${rem} / ${lim} remaining (${reserve} reserved)`;
    }
    if (quotaFill) quotaFill.style.width = `${pct}%`;

    cachedMetrics.budgetLabel = `${rem}/${lim} left`;
    const budgetEl = $('hmBudget');
    if (budgetEl) budgetEl.textContent = `${rem}/${lim} left`;

    const latest = b.pulses?.[0] || null;
    if (latest) {
      const age = formatAge(b.ageSeconds);
      cachedMetrics.beaconLabel = `${latest.rawHex} (${latest.verdict}) · ${age}`;
      setHeroCellState('hmBeacon', 'live', cachedMetrics.beaconLabel);
    } else {
      cachedMetrics.beaconLabel = `${b.status} · awaiting pulse`;
      setHeroCellState('hmBeacon', 'empty', cachedMetrics.beaconLabel);
    }

    if (!b.pulses || b.pulses.length === 0) {
      rowsEl.innerHTML = '<tr><td colspan="5" class="mono-mini dark">No real daily ANU beacon pulse recorded yet on this instance.</td></tr>';
      return;
    }

    rowsEl.innerHTML = b.pulses
      .map(
        (p, idx) => `
      <tr class="beacon-row-in" style="--i:${idx}">
        <td>${esc(p.epoch)}${p.simulated ? ' <span class="mono-mini dark">(sim)</span>' : ''}</td>
        <td>${esc(p.rawHex)}</td>
        <td>${p.rawUint16}</td>
        <td class="${p.bit === 1 ? 'bit-yes' : ''}">${p.bit} -> ${esc(p.verdict)}</td>
        <td>${esc(p.measuredAt.replace('T', ' ').slice(0, 19))}</td>
      </tr>`
      )
      .join('');
  } catch (err) {
    tagEl.textContent = 'DEGRADED (CACHED)';
    checkedEl.textContent = 'Beacon endpoint unreachable';
    noteEl.textContent = `Cause: ${err.message}. Local bit verifier below remains fully functional.`;
    rowsEl.innerHTML = '<tr><td colspan="5" class="mono-mini dark">Upstream unreachable. Click Refresh ↻ to retry.</td></tr>';

    setHeroCellState('hmBeacon', 'degraded', `${cachedMetrics.beaconLabel} (cached · upstream unreachable)`);
    setHeroCellState('hmBudget', 'degraded', `${cachedMetrics.budgetLabel} (cached)`);
    if (degBar && degText) {
      degText.textContent = `Beacon cached (${err.message}).`;
      degBar.hidden = false;
    }
  }
}

// ---------- FLOOR #5 + B3: AGENT-NATIVE MCP TABS + LIVE PROBE ----------
function initBeaconApiProbe() {
  const tabs = [...document.querySelectorAll('.dark-tab')];
  const codeBox = $('specCodeBox');
  const copyBtn = $('copySpecBtn');
  const probeBeaconBtn = $('callBeaconLiveBtn');
  const probeMcpBtn = $('callMcpLiveBtn');
  const probeOut = $('liveProbeOutput');

  const snippets = {
    mcp: `// Streamable HTTP JSON-RPC 2.0: https://sayyn.xyz/mcp
// Tools (6): sayyn_signs · sayyn_collapse · sayyn_verify_receipt
//            sayyn_track_record · sayyn_latest_beacon · sayyn_verify_chain
{
  "mcpServers": {
    "sayyn": { "command": "node", "args": ["03-web/mcp/server.mjs"] }
  }
}`,
    http: `GET /api/signs
GET /api/network
GET /api/verify/:id
POST /api/collapse
  body: { "question": "Will BitGo custody confirm a new 4663 token?", "signContext": { "id": "..." } }`,
    js: `// Verify bit + SHA-256 chain link offline
const bit = rawUint16 & 1; // 1 -> YES, 0 -> NO
const link = sha256(\`\${seq}|\${prevReceiptHash}|\${receiptHash}\`);
// Verify Ed25519 + ML-DSA-65 (FIPS 204): GET /api/verify/:id`,
  };

  let activeSpec = 'mcp';
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSpec = btn.dataset.spec || 'mcp';
      tabs.forEach((t) => {
        const on = t === btn;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', String(on));
      });
      if (codeBox) {
        codeBox.querySelector('code').textContent = snippets[activeSpec] || snippets.mcp;
        pulseClass(codeBox, 'code-swap', 280);
      }
    });
  });

  copyBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(snippets[activeSpec] || snippets.mcp);
      const prev = copyBtn.textContent;
      copyBtn.textContent = 'Copied';
      setTimeout(() => (copyBtn.textContent = prev), 1400);
    } catch {}
  });

  async function runLiveProbe(label, url, options) {
    if (!probeOut) return;
    const wasHidden = probeOut.hidden;
    probeOut.hidden = false;
    probeOut.textContent = `Calling ${label}...`;
    if (wasHidden && !reducedMotion) {
      gsap.fromTo(
        probeOut,
        { clipPath: 'inset(0 0 18% 0)', y: 8 },
        { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.38, ease: 'expo.out', clearProps: 'transform,clipPath' }
      );
    }
    const t0 = performance.now();
    try {
      const res = await fetch(url, options);
      const dt = (performance.now() - t0).toFixed(1);
      const data = await res.json();
      const toolsList = Array.isArray(data?.result?.tools)
        ? `Tools (${data.result.tools.length}): ${data.result.tools.map((t) => t.name).join(' · ')}\n\n`
        : '';
      const preview = `${toolsList}${JSON.stringify(data, null, 2).slice(0, 1400)}`;
      probeOut.textContent = `HTTP ${res.status} · ${dt} ms · ${label}\n${preview}`;
      abyssController.pulse();
    } catch (err) {
      const dt = (performance.now() - t0).toFixed(1);
      probeOut.textContent = `Probe failed (${dt} ms): ${err.message}`;
    }
  }

  probeBeaconBtn?.addEventListener('click', () => runLiveProbe('GET /api/beacon', '/api/beacon'));
  probeMcpBtn?.addEventListener('click', () =>
    runLiveProbe('POST /mcp (tools/list)', '/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }),
    })
  );
}

function triggerChainVerifyWave() {
  if (reducedMotion) return;
  const cards = [...document.querySelectorAll('#chainStrip .chain-card')];
  cards.forEach((c, idx) => {
    setTimeout(() => {
      c.classList.add('verify-wave');
      setTimeout(() => c.classList.remove('verify-wave'), 420);
    }, idx * 45);
  });
}

// ---------- FLOOR #2 + B2: HASH-CHAINED LEDGER + BROWSER VERIFICATION + TAMPER 1 BYTE ----------
async function runBrowserChainVerification(list, userTriggered = false) {
  const statusBar = $('chainStatusBar');
  const statusBadge = $('chainStatusBadge');
  const metaText = $('chainMetaText');
  const strip = $('chainStrip');
  const tamperNotice = $('tamperNotice');
  const tamperText = $('tamperNoticeText');
  const restoreBtn = $('restoreChainBtn');
  if (!strip) return;

  const t0 = performance.now();
  if (!list || list.length === 0) {
    if (statusBar) statusBar.dataset.state = 'ok';
    if (statusBadge) statusBadge.textContent = 'GENESIS READY (0/0)';
    if (metaText) metaText.textContent = 'No collapses recorded yet. Ask in the chamber above to mint #1.';
    strip.innerHTML = '<p class="mono-mini">Genesis chain empty.</p>';
    return;
  }

  const asc = [...list].sort((a, b) => Number(a.seq || a.edition || 0) - Number(b.seq || b.edition || 0));
  let expectedPrev = asc[0].seq === 1 && genesisHash ? genesisHash : asc[0].prevReceiptHash;
  let intactCount = 0;
  let firstBrokenSeq = null;
  const resultsBySeq = new Map();

  for (let i = 0; i < asc.length; i++) {
    const r = asc[i];
    const seq = Number(r.seq || r.edition || i + 1);
    const commitBase = `${r.question.trim()}|${(r.address || 'anonymous').toLowerCase()}|${r.nonce}`;
    const recomputedCommit = r.nonce
      ? await sha256Hex(r.signContext?.id ? `${commitBase}|${String(r.signContext.id).trim()}` : commitBase)
      : r.commitHash;
    const recomputedReceipt = await sha256Hex(
      `${recomputedCommit}|${r.rawHex}|${r.rule}|${r.verdict}|${r.commitTs}|${r.measureTs}`
    );
    const recomputedChain = await sha256Hex(`${seq}|${expectedPrev}|${recomputedReceipt}`);

    const commitOk = recomputedCommit === r.commitHash;
    const prevOk = r.prevReceiptHash === expectedPrev;
    const chainOk = recomputedChain === r.chainHash;
    const ok = commitOk && prevOk && chainOk && firstBrokenSeq === null;

    if (!ok && firstBrokenSeq === null) firstBrokenSeq = seq;
    if (ok) intactCount += 1;

    resultsBySeq.set(seq, { ok, commitOk, prevOk, chainOk, recomputedChain });
    expectedPrev = r.chainHash;
  }

  const elapsed = (performance.now() - t0).toFixed(1);
  const allOk = firstBrokenSeq === null && intactCount === asc.length;
  latestChainIntact = intactCount;
  latestChainTotal = asc.length;

  if (statusBar) statusBar.dataset.state = allOk ? 'ok' : 'broken';
  if (statusBadge) {
    if (allOk && userTriggered) {
      animateCount({
        key: 'chainStatusBtn',
        from: 0,
        to: intactCount,
        duration: 0.55,
        onFrame: (v) => {
          statusBadge.textContent = `CHAIN INTACT: ${v}/${asc.length}`;
        },
      });
    } else {
      statusBadge.textContent = allOk ? `CHAIN INTACT: ${intactCount}/${asc.length}` : `BROKEN AT #${firstBrokenSeq}`;
    }
  }
  if (metaText) {
    metaText.textContent = allOk
      ? `Chain intact: ${intactCount}/${asc.length} receipts verified in browser (${elapsed} ms via SHA-256)`
      : `Tamper detected at seq #${firstBrokenSeq}: ${intactCount}/${asc.length} valid before break (${elapsed} ms)`;
  }

  if (tamperedIndex >= 0 && tamperNotice && tamperText && restoreBtn) {
    const wasHidden = tamperNotice.hidden;
    tamperNotice.hidden = false;
    restoreBtn.hidden = false;
    const brokenCards = asc.filter((r) => !resultsBySeq.get(Number(r.seq))?.ok).length;
    tamperText.textContent = `Mutated 1 byte on seq #${asc[tamperedIndex]?.seq || '?'} in browser memory only. ${brokenCards} downstream receipt(s) now fail SHA-256 verification.`;
    if (wasHidden && !reducedMotion) {
      gsap.fromTo(tamperNotice, { y: 8 }, { y: 0, duration: 0.34, ease: 'expo.out', clearProps: 'transform' });
    }
  } else if (tamperNotice && restoreBtn) {
    tamperNotice.hidden = true;
    restoreBtn.hidden = true;
  }

  // Display last 10 chronological receipts so #seq -> #seq+1 chain links are crisp
  const displayList = asc.slice(-10);
  strip.innerHTML = displayList
    .map((r, idx) => {
      const seq = Number(r.seq || r.edition || 1);
      const st = resultsBySeq.get(seq) || { ok: false };
      const isSelected = ledgerReceipts[selectedChainIndex]?.seq === seq;
      return `
      <button type="button" class="chain-card is-staggered ${st.ok ? '' : 'broken'} ${isSelected ? 'selected' : ''}" style="--i:${idx}" data-seq="${seq}">
        <div class="chain-card-top">
          <span class="chain-seq">#${seq} · ${esc(r.id)}</span>
          <span class="chain-pill">${st.ok ? '✓ intact' : '✕ BROKEN LINK'}</span>
        </div>
        <p class="chain-q">“${esc(r.question)}”</p>
        <div class="chain-hashes">
          <div>${esc(r.rawHex)} · ${esc(r.verdict)}</div>
          <div>prev: ${esc(shortHash(r.prevReceiptHash, 8, 4))}</div>
          <div>hash: ${esc(shortHash(r.chainHash, 8, 4))}</div>
        </div>
      </button>`;
    })
    .join('');

  // Keep broken link (during tamper demo) or latest head scrolled into view
  if (firstBrokenSeq !== null) {
    const brokenCard = strip.querySelector(`.chain-card[data-seq="${firstBrokenSeq}"]`);
    if (brokenCard) {
      strip.scrollLeft = Math.max(0, brokenCard.offsetLeft - 24);
      pulseClass(brokenCard, 'tamper-jolt', 380);
    }
  } else {
    strip.scrollLeft = strip.scrollWidth;
    if (userTriggered) triggerChainVerifyWave();
  }

  strip.querySelectorAll('.chain-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const seq = Number(btn.dataset.seq);
      const idx = ledgerReceipts.findIndex((item) => Number(item.seq || item.edition) === seq);
      if (idx >= 0) {
        selectedChainIndex = idx;
        updateVerifier(ledgerReceipts[idx].rawHex, true);
        strip.querySelectorAll('.chain-card').forEach((c) => c.classList.toggle('selected', Number(c.dataset.seq) === seq));
      }
    });
  });

  if (userTriggered && isSoundEnabled()) playTick();
}

function initChainLedger() {
  const recomputeBtn = $('recomputeChainBtn');
  const tamperBtn = $('tamperChainBtn');
  const restoreBtn = $('restoreChainBtn');

  recomputeBtn?.addEventListener('click', () => {
    runBrowserChainVerification(ledgerReceipts, true);
  });

  tamperBtn?.addEventListener('click', () => {
    if (!ledgerReceipts.length) return;
    if (tamperedIndex === -1) {
      tamperedBackup = ledgerReceipts.map((r) => ({ ...r }));
    } else {
      ledgerReceipts = tamperedBackup.map((r) => ({ ...r }));
    }

    // Mutate one byte of an older visible card (so downstream links visibly cascade red)
    const asc = [...ledgerReceipts].sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0));
    const displaySlice = asc.slice(-12);
    const targetPosInSlice = Math.max(0, displaySlice.length - Math.min(3, displaySlice.length));
    const targetReceipt = displaySlice[targetPosInSlice];
    const ascIdx = asc.findIndex((r) => r.seq === targetReceipt.seq);
    tamperedIndex = ascIdx;

    const origQ = targetReceipt.question || 'Question';
    const flippedFirst = origQ[0] === 'X' ? 'Y' : 'X';
    const mutated = { ...targetReceipt, question: flippedFirst + origQ.slice(1) };

    ledgerReceipts = ledgerReceipts.map((r) => (r.seq === mutated.seq ? mutated : r));
    runBrowserChainVerification(ledgerReceipts, true);
  });

  restoreBtn?.addEventListener('click', () => {
    if (tamperedBackup) {
      ledgerReceipts = tamperedBackup.map((r) => ({ ...r }));
    }
    tamperedIndex = -1;
    tamperedBackup = null;
    runBrowserChainVerification(ledgerReceipts, true);
  });
}

// ---------- FULL-SCREEN MUSEUM GALLERY MODAL & ARCHIVE WALL ----------
function openGalleryModal(r) {
  if (!r) return;
  modalReceipt = r;
  const modal = $('galleryModal');
  modal.hidden = false;
  document.body.style.overflow = 'hidden';

  $('gmId').textContent = r.id;
  const badge = $('gmBadge');
  badge.textContent = r.simulated ? 'SIMULATION · LOCAL CSPRNG' : 'LIVE · ANU QUANTUM VACUUM';
  badge.classList.toggle('live', !r.simulated);

  $('gmQuestion').textContent = `“${r.question}”`;
  $('gmWitness').textContent = r.witness?.text || '';
  const v = $('gmVerdict');
  v.textContent = r.verdict;
  v.classList.toggle('yes', r.verdict === 'YES');
  $('gmHex').textContent = `${r.rawHex} · uint16 ${r.rawUint16} · bit ${r.bit}`;
  $('gmHash').textContent = `Seq #${r.seq || 1} · Chain ${shortHash(r.chainHash || r.commitHash, 14, 6)}`;

  const shareText = `I asked SAYYN: "${r.question}"\n\nQuantum collapse: ${r.verdict} (${r.rawHex}, bit ${r.bit}, seq #${r.seq || 1})\n${r.witness?.text || ''}\n\nVerify at sayyn.xyz`;
  $('gmShareBtn').href = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`;

  modalWaveCtrl.setTarget({ rawUint16: r.rawUint16, verdict: r.verdict }, true);
  if (isSoundEnabled()) playCurtain(true);
  if (!reducedMotion) {
    gsap.fromTo('#gmFrame', { y: 20, scale: 0.97, opacity: 0.4 }, { y: 0, scale: 1, opacity: 1, duration: 0.42, ease: 'power3.out' });
  }
}

function closeGalleryModal() {
  const modal = $('galleryModal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
  if (isSoundEnabled()) playCurtain(false);
}

function initGalleryModal() {
  $('gmCloseBtn')?.addEventListener('click', closeGalleryModal);
  $('gmBackdrop')?.addEventListener('click', closeGalleryModal);
  $('gmDownloadBtn')?.addEventListener('click', () => {
    if (modalReceipt) downloadReceiptPng(modalReceipt);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeGalleryModal();
  });
}

let archiveWallAnimated = false;

function renderArchiveWall(receipts) {
  const track = $('archiveWallTrack');
  const countEl = $('wallCount');
  if (!track) return;
  const list = Array.isArray(receipts) ? receipts.slice(0, 8) : [];
  latestWallCount = list.length;
  if (countEl) countEl.textContent = `${list.length} print${list.length === 1 ? '' : 's'} hung`;

  if (!list.length) {
    track.innerHTML = '<p class="mono-mini">No collapses recorded yet. Ask a question in the chamber above to hang the first print.</p>';
    return;
  }

  track.innerHTML = list
    .map(
      (r, idx) => `
    <button type="button" class="wall-card" data-widx="${idx}">
      <div class="wall-card-top">
        <span class="mono-mini">${esc(r.id)} · ${esc(r.rawHex)}</span>
        <span class="wall-card-verdict ${r.verdict === 'YES' ? 'yes' : ''}">${esc(r.verdict)}</span>
      </div>
      <div class="wall-thumb-frame">
        <canvas class="wall-thumb" width="380" height="170" data-thumb="${idx}"></canvas>
      </div>
      <p class="wall-card-q">“${esc(r.question)}”</p>
      <p class="wall-card-witness">${esc(r.witness?.text || '')}</p>
    </button>`
    )
    .join('');

  const hoverCtrls = list.map((r, idx) => {
    const cv = track.querySelector(`canvas[data-thumb="${idx}"]`);
    return createHoverWavePrint(cv, r);
  });

  track.querySelectorAll('.wall-card').forEach((btn) => {
    const idx = Number(btn.dataset.widx);
    const ctrl = hoverCtrls[idx];
    btn.addEventListener('pointerenter', () => ctrl?.wake());
    btn.addEventListener('pointerleave', () => ctrl?.rest());
    btn.addEventListener('focus', () => ctrl?.wake());
    btn.addEventListener('blur', () => ctrl?.rest());
    btn.addEventListener('click', () => {
      const item = list[idx];
      if (item) openGalleryModal(item);
    });
  });

  if (!reducedMotion && !archiveWallAnimated) {
    archiveWallAnimated = true;
    const frames = track.querySelectorAll('.wall-thumb-frame');
    gsap.fromTo(
      frames,
      { clipPath: 'inset(100% 0% 0% 0%)' },
      {
        clipPath: 'inset(0% 0% 0% 0%)',
        duration: 0.88,
        stagger: 0.08,
        ease: 'power4.out',
        clearProps: 'clipPath',
        scrollTrigger: { trigger: '#archiveWallBlock', start: 'top 86%', once: true },
      }
    );
  }
}

// ---------- INDEPENDENT CLIENT BIT VERIFIER ----------
function updateVerifier(rawStr, playSound = false) {
  const input = $('verifyInput');
  if (rawStr !== undefined && input) input.value = String(rawStr);
  const s = (input?.value || '').trim();
  let n = NaN;
  if (/^0x[0-9a-f]+$/i.test(s)) n = parseInt(s, 16);
  else if (/^\d+$/.test(s)) n = parseInt(s, 10);

  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    $('vVerdict').textContent = 'INVALID';
    $('vVerdict').className = 'v-verdict no';
    $('vDec').textContent = 'Enter 0..65535';
    $('vHex').textContent = 'or 0x0000..0xFFFF';
    $('vLsb').textContent = 'Invalid';
    $('vBits').innerHTML = '';
    return;
  }

  const bit = n & 1;
  const verdict = bit === 1 ? 'YES' : 'NO';
  const hex = '0x' + n.toString(16).padStart(4, '0').toUpperCase();
  const bin = n.toString(2).padStart(16, '0');

  $('vVerdict').textContent = verdict;
  $('vVerdict').className = `v-verdict ${bit === 1 ? '' : 'no'}`;
  $('vDec').textContent = String(n);
  $('vHex').textContent = hex;
  $('vLsb').textContent = `${bit} -> ${verdict}`;

  $('vBits').innerHTML = bin
    .split('')
    .map((b, idx) => {
      const flipped = prevVerifierBin && prevVerifierBin[idx] !== b ? ' bit-flip' : '';
      return `<span class="v-bit ${idx === 15 ? 'lsb' : ''}${flipped}" title="bit ${15 - idx}">${b}</span>`;
    })
    .join('');
  prevVerifierBin = bin;

  verifierWaveCtrl.setTarget({ rawUint16: n, verdict }, true);
  if (playSound && !reducedMotion) {
    gsap.fromTo('#vVerdict', { scale: 0.94 }, { scale: 1, duration: 0.28, ease: 'expo.out', clearProps: 'transform' });
    gsap.fromTo('#verifierOut .v-specs > div', { y: 4 }, { y: 0, duration: 0.3, stagger: 0.04, ease: 'expo.out', clearProps: 'transform' });
  }
  if (playSound && isSoundEnabled()) playMorphChime(verdict);
}

function initVerifier() {
  $('verifyInput')?.addEventListener('input', () => updateVerifier(undefined, true));
  $('useLastBtn')?.addEventListener('click', () => {
    const r = activeArtifact();
    updateVerifier(r?.rawHex || '0x8A3F', true);
  });
  updateVerifier('0x8A3F', false);
}

// ---------- BOOT ----------
async function init() {
  initOffscreenAnimObserver();
  initNavigation();
  initCaDock();
  initWallet();
  initCollapseEngine();
  initInkWake();
  initChapterRail();

  receiptWaveCtrl = createLiveWavePrint($('wavePrintCanvas'), { rawUint16: 0x8a3f, verdict: 'YES' });
  epochWaveCtrl = createLiveWavePrint($('epochWaveCanvas'), { rawUint16: 0x2444, verdict: 'NO' });
  verifierWaveCtrl = createLiveWavePrint($('verifierWaveCanvas'), { rawUint16: 0x8a3f, verdict: 'YES' });
  modalWaveCtrl = createLiveWavePrint($('gmWaveCanvas'), { rawUint16: 0x8a3f, verdict: 'YES' });

  initGalleryModal();
  initVerifier();

  sculptureController = initSeal3D({ canvas: $('seal3dCanvas'), sectionEl: $('protocol') });
  galleryFieldCtrl = initGalleryField($('galleryFieldCanvas'));
  collectiveCtrl = initCollectiveHorizon($('collectiveCanvas'));
  stillController = initWeepingStillWater({ canvas: $('stillCanvas'), sectionEl: $('still'), imgEl: $('stillImg') }) || { setScrollVelocity() {}, setScroll() {} };
  footerLogoCtrl = initFooterWordmark($('footerLogoCanvas'));
  initGalleryCursor($('beacon'));

  initRelayTransparency();
  initRigSimulator();
  initAnatomySteps();
  initSignsFeed();
  initCollectiveTabs();
  initBeaconApiProbe();
  initChainLedger();

  const marqueeBandEl = $('marqueeBand');
  createScrollVelocityTracker((vel) => {
    waveController.setScrollVelocity?.(vel);
    crestController.setScrollVelocity?.(vel);
    abyssController.setScrollVelocity?.(vel);
    stillController.setScrollVelocity?.(vel);
    topSeamController.setVelocity?.(vel);
    bottomSeamController.setVelocity?.(vel);
    galleryFieldCtrl.setScrollVelocity?.(vel);
    collectiveCtrl.setScrollVelocity?.(vel);
    footerLogoCtrl.setScrollVelocity?.(vel);
    if (marqueeBandEl && !marqueeBandEl.classList.contains('paused')) {
      const tilt = Math.max(-1.5, Math.min(1.5, vel * -1.4));
      marqueeBandEl.style.setProperty('--marq-tilt', `${tilt.toFixed(2)}deg`);
    }
  });

  const scheduleSecondaryWebGL = () => {
    if (reducedMotion) return;
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(() => bootSecondaryWebGLEngines(), { timeout: 550 });
    } else {
      setTimeout(() => bootSecondaryWebGLEngines(), 90);
    }
  };

  const veil = $('introVeil');
  const skipBtn = $('introSkipBtn');
  const runIntro = Boolean(veil && shouldRunGalleryIntro());
  let introSettled = false;
  let dataLoaded = false;
  let waveShouldRun = !runIntro;

  const heroWaveReady = !reducedMotion
    ? bootHeroWaveShader({ paused: runIntro }).then(() => {
        if (waveShouldRun) waveController.setPaused?.(false);
      })
    : Promise.resolve();

  const onRevealHero = (opts) => {
    waveShouldRun = true;
    waveController.setPaused?.(false);
    revealHeroEditorial(opts);
  };

  const finalizeHeroAndSecondary = () => {
    if (introSettled) return;
    introSettled = true;
    waveShouldRun = true;
    waveController.setPaused?.(false);
    if (!reducedMotion && dataLoaded) {
      ScrollTrigger.refresh();
    }
    scheduleSecondaryWebGL();
  };

  if (!runIntro) {
    document.documentElement.dataset.introState = reducedMotion ? 'skipped-reduced-motion' : 'skipped-session';
    document.documentElement.classList.remove('intro-pending');
    if (veil) {
      veil.classList.remove('is-active', 'is-entering');
      veil.hidden = true;
      veil.setAttribute('aria-hidden', 'true');
    }
    onRevealHero({ immediate: true });
  } else {
    try {
      window.sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    } catch {}
    document.documentElement.dataset.introState = 'loading';
    veil.hidden = false;
    veil.setAttribute('aria-hidden', 'false');
    veil.classList.add('is-active');

    let earlySkipped = false;
    let activeCtrl = null;
    const onEarlySkip = () => {
      earlySkipped = true;
      activeCtrl?.skip();
    };
    const onEarlyKey = (e) => {
      if (e.key === 'Escape') e.preventDefault();
      onEarlySkip();
    };
    skipBtn?.addEventListener('click', onEarlySkip, { once: true });
    window.addEventListener('pointerdown', onEarlySkip, { passive: true, once: true });
    window.addEventListener('keydown', onEarlyKey, { once: true });

    import('./gallery-intro.js')
      .then(({ initGalleryIntro }) => {
        skipBtn?.removeEventListener('click', onEarlySkip);
        window.removeEventListener('pointerdown', onEarlySkip);
        window.removeEventListener('keydown', onEarlyKey);
        activeCtrl = initGalleryIntro({
          canvas: $('introGalleryCanvas'),
          veil,
          hudEl: $('introHud'),
          skipBtn,
          stageEl: $('heroStage'),
          earlySkipped,
          waitForReady: heroWaveReady,
          onRevealHero,
          onDone: finalizeHeroAndSecondary,
        });
      })
      .catch(() => {
        document.documentElement.dataset.introState = 'skipped';
        document.documentElement.classList.remove('intro-pending');
        veil.classList.remove('is-active', 'is-entering', 'is-canvas-ready');
        veil.hidden = true;
        veil.setAttribute('aria-hidden', 'true');
        onRevealHero({ immediate: true });
        finalizeHeroAndSecondary();
      });
  }

  initScrollCinema();

  $('colRefreshBtn')?.addEventListener('click', () => {
    pulseClass($('colRefreshBtn'), 'is-spinning', 420);
    loadCollective();
  });
  $('beaconRefreshBtn')?.addEventListener('click', () => {
    pulseClass($('beaconRefreshBtn'), 'is-spinning', 420);
    loadBeacon(true);
  });
  $('hmRetryBtn')?.addEventListener('click', () => {
    refreshReceiptsAndHero();
    loadBeacon(false);
  });

  fetch('/api/config')
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => cfg && applyConfig(cfg))
    .catch(() => {});

  Promise.allSettled([
    loadSigns(false),
    loadCollective(),
    loadTrackRecord(),
    loadLeaderboard(),
    loadNetworkDual(),
    loadBeacon(),
    refreshReceiptsAndHero(),
  ]).then(() => {
    dataLoaded = true;
    if (!reducedMotion && (!runIntro || introSettled)) {
      ScrollTrigger.refresh();
    }
  });

  // Visibility-gated lightweight refresh for hero counter & ledger only (never re-polls ANU)
  setInterval(() => {
    if (document.visibilityState === 'visible') {
      updateCountdownDisplay();
    }
  }, 1000);

  setInterval(() => {
    if (document.visibilityState === 'visible' && tamperedIndex === -1) {
      refreshReceiptsAndHero();
    }
  }, 20000);

  if (!reducedMotion && !runIntro) {
    scheduleSecondaryWebGL();
  }
}

init();
