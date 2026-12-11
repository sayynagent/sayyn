import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);

function findPlaywrightCore() {
  const candidates = [
    path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'rea-agents', 'node_modules', 'playwright-core'),
  ];
  const npxRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (fs.existsSync(npxRoot)) {
    for (const dir of fs.readdirSync(npxRoot)) {
      candidates.push(path.join(npxRoot, dir, 'node_modules', 'playwright-core'));
    }
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'playwright-core';
}

function findChromeExe() {
  const msRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(msRoot)) {
    const dirs = fs.readdirSync(msRoot).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      const exe = path.join(msRoot, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  return undefined;
}

const { chromium } = require(findPlaywrightCore());
const CHROME_PATH = findChromeExe();

const BASE = 'http://127.0.0.1:3842';
const SHOTS = path.resolve('qa-shots');
const TMP_FRAMES = path.join(SHOTS, 'tmp-maximal-frames');
fs.mkdirSync(SHOTS, { recursive: true });
fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
fs.mkdirSync(TMP_FRAMES, { recursive: true });

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function measureDistBundle() {
  const assetsDir = path.resolve('dist', 'assets');
  const files = fs.readdirSync(assetsDir);
  const pick = (prefix, ext) => {
    const f = files.find((n) => n.startsWith(prefix) && n.endsWith(ext));
    if (!f) return null;
    const buf = fs.readFileSync(path.join(assetsDir, f));
    return {
      file: f,
      bytes: buf.length,
      kb: Number((buf.length / 1024).toFixed(2)),
      gzipBytes: zlib.gzipSync(buf).length,
      gzipKb: Number((zlib.gzipSync(buf).length / 1024).toFixed(2)),
    };
  };
  const htmlBuf = fs.readFileSync(path.resolve('dist', 'index.html'));
  return {
    indexJs: pick('index-', '.js'),
    indexCss: pick('index-', '.css'),
    waveShaderJs: pick('wave-shader-', '.js'),
    crestShaderJs: pick('crest-shader-', '.js'),
    abyssShaderJs: pick('abyss-shader-', '.js'),
    seamShaderJs: pick('seam-shader-', '.js'),
    indexHtml: {
      file: 'index.html',
      bytes: htmlBuf.length,
      kb: Number((htmlBuf.length / 1024).toFixed(2)),
      gzipKb: Number((zlib.gzipSync(htmlBuf).length / 1024).toFixed(2)),
    },
  };
}

async function smoothScrollTo(page, targetY, steps = 16, stepDelayMs = 45) {
  const startY = await page.evaluate(() => window.scrollY);
  for (let i = 1; i <= steps; i++) {
    const y = Math.round(startY + ((targetY - startY) * i) / steps);
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(stepDelayMs);
  }
}

async function run() {
  const cfgPath = path.resolve('data', 'config.json');
  const rcPath = path.resolve('data', 'receipts.json');
  const beforeHashes = {
    config: sha256File(cfgPath),
    receipts: sha256File(rcPath),
  };

  const out = {
    bundle: measureDistBundle(),
    intro: {},
    desktop: {},
    galleryFieldMotion: {},
    beaconMotion: {},
    plateIV: {},
    interactions: {},
    mobile390: {},
    reducedMotion: {},
    configSafety: {},
    dataIntegrity: {},
    consoleErrors: [],
    pageErrors: [],
    externalRequests: [],
    video: {},
  };

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });

  const wireErrors = (page, ctxName) => {
    page.on('console', (m) => {
      if (m.type() === 'error') out.consoleErrors.push({ ctx: ctxName, text: m.text() });
    });
    page.on('pageerror', (e) => out.pageErrors.push({ ctx: ctxName, text: String(e) }));
    page.on('request', (req) => {
      if (!req.url().startsWith(BASE) && !req.url().startsWith('data:')) {
        out.externalRequests.push({ ctx: ctxName, url: req.url() });
      }
    });
  };

  try {
    // 1. DESKTOP 1440x900 COLD LOAD + FULL-PAGE COMPOSED SCROLL RECORDING
    const dCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await dCtx.newPage();
    wireErrors(page, 'desktop');

    const cdp = await dCtx.newCDPSession(page);
    const frameTimes = [];
    let frameSeq = 0;
    let recording = true;
    cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      if (recording) {
        const idx = frameSeq++;
        fs.writeFileSync(path.join(TMP_FRAMES, `f-${String(idx).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
        frameTimes.push(metadata.timestamp || Date.now() / 1000);
      }
      await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 86, everyNthFrame: 1 });

    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2350);

    out.intro.coldLoad = await page.evaluate(() => ({
      introState: document.documentElement.dataset.introState || null,
      introDurationMs: Number(document.documentElement.dataset.introDurationMs || 0),
      sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));

    // Ensure network idle data has settled
    await page.waitForTimeout(450);

    const cfgRes = await page.evaluate(async () => (await fetch('/api/config')).json());
    const domCheck = await page.evaluate(() => {
      const txt = document.body.innerText || '';
      const html = document.documentElement.outerHTML || '';
      const spillTerms = ['openai', 'anthropic', 'claude-3', 'claude-4', 'gpt-4', 'gpt-5', 'gemini', 'vercel', 'cloudflare', 'heroku', 'hetzner', 'vultr', 'digitalocean', 'linode', 'aws', 'ec2'];
      const matchedSpill = spillTerms.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(txt));
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowPx: document.documentElement.scrollWidth - window.innerWidth,
        scrollHeight: document.documentElement.scrollHeight,
        hasDollarSayyn: txt.includes('$SAYYN') || html.includes('$SAYYN'),
        matchedSpill,
        waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
        crestReady: document.getElementById('crestCanvas')?.classList.contains('ready') || false,
        abyssReady: document.getElementById('abyssShaderCanvas')?.classList.contains('ready') || false,
        seamTopReady: document.getElementById('seamCanvasTop')?.classList.contains('ready') || false,
        seamBottomReady: document.getElementById('seamCanvasBottom')?.classList.contains('ready') || false,
      };
    });
    out.configSafety = {
      showTicker: cfgRes.showTicker,
      ca: cfgRes.ca,
      chainId: cfgRes.chainId,
      hasDollarSayyn: domCheck.hasDollarSayyn,
      matchedSpill: domCheck.matchedSpill,
    };
    out.desktop = {
      innerWidth: domCheck.innerWidth,
      scrollWidth: domCheck.scrollWidth,
      overflowPx: domCheck.overflowPx,
      scrollHeight: domCheck.scrollHeight,
      canvasesReady: {
        wave: domCheck.waveReady,
        crest: domCheck.crestReady,
        abyss: domCheck.abyssReady,
        seamTop: domCheck.seamTopReady,
        seamBottom: domCheck.seamBottomReady,
      },
    };

    const getSectionTop = async (sel) =>
      page.evaluate((s) => {
        const el = document.querySelector(s);
        if (!el) return window.scrollY;
        return Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - 30));
      }, sel);

    // Hero beat
    await page.waitForTimeout(550);

    // Marquee
    await smoothScrollTo(page, await getSectionTop('#marqueeBand'), 10, 45);
    await page.waitForTimeout(350);

    // Collective + Past Epoch + Archive Wall hover
    await smoothScrollTo(page, await getSectionTop('#collective'), 14, 45);
    await page.waitForTimeout(350);
    const epochBtn = page.locator('#colHistory .archive-row').nth(1);
    if (await epochBtn.count()) {
      await epochBtn.click();
      await page.waitForTimeout(300);
    }
    const firstWallCard = page.locator('.wall-card').first();
    if (await firstWallCard.count()) {
      await firstWallCard.hover();
      await page.waitForTimeout(300);
    }

    // Plate II Split Crest
    await smoothScrollTo(page, await getSectionTop('#crest'), 14, 45);
    await page.waitForTimeout(550);

    // Ch. III Zero-Trust Proof Core + gallery field stationary idle proof
    await smoothScrollTo(page, await getSectionTop('#proof-core'), 14, 45);
    await page.waitForTimeout(450);

    const gfCanvasT0 = await page.screenshot({ path: path.join(SHOTS, 'maximal-gallery-field.png') });
    const gfImg0 = await page.evaluate(() => document.getElementById('galleryFieldCanvas')?.toDataURL() || '');
    await page.waitForTimeout(1800);
    const gfImg1 = await page.evaluate(() => document.getElementById('galleryFieldCanvas')?.toDataURL() || '');

    out.galleryFieldMotion = await page.evaluate(async ([u0, u1]) => {
      if (!u0 || !u1) return { changedPx: 0, error: 'missing canvas' };
      const load = (u) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = u; });
      const [i0, i1] = await Promise.all([load(u0), load(u1)]);
      const c0 = document.createElement('canvas');
      const c1 = document.createElement('canvas');
      c0.width = c1.width = i0.width;
      c0.height = c1.height = i0.height;
      const x0 = c0.getContext('2d');
      const x1 = c1.getContext('2d');
      x0.drawImage(i0, 0, 0);
      x1.drawImage(i1, 0, 0);
      const d0 = x0.getImageData(0, 0, c0.width, c0.height).data;
      const d1 = x1.getImageData(0, 0, c1.width, c1.height).data;
      let changedPx = 0;
      let totalDelta = 0;
      for (let i = 0; i < d0.length; i += 4) {
        const d = Math.abs(d0[i] - d1[i]) + Math.abs(d0[i + 1] - d1[i + 1]) + Math.abs(d0[i + 2] - d1[i + 2]) + Math.abs(d0[i + 3] - d1[i + 3]);
        if (d > 0) changedPx++;
        totalDelta += d;
      }
      return { width: c0.width, height: c0.height, changedPx, totalDelta };
    }, [gfImg0, gfImg1]);

    await page.click('#tabServerView');
    await page.waitForTimeout(260);
    await page.click('.rig-btn[data-rig="swap"]');
    await page.waitForTimeout(300);
    await page.click('#rigResetBtn');
    await page.waitForTimeout(280);

    // Ch. III.B Anatomy steps 1..5
    const protoTop = await getSectionTop('#protocol');
    await smoothScrollTo(page, protoTop, 14, 45);
    await page.waitForTimeout(300);
    await smoothScrollTo(page, protoTop + 640, 18, 45);
    await page.waitForTimeout(300);

    // Top Abyss Seam
    await smoothScrollTo(page, await getSectionTop('#abyssThresholdTop'), 12, 45);
    await page.waitForTimeout(380);

    // Ch. IV Vacuum Abyss (#beacon) — dark nav polarity + stationary idle diff + HTTP API tab + live probe
    const beaconTop = await getSectionTop('#beacon');
    await smoothScrollTo(page, beaconTop + 120, 14, 45);
    await page.waitForTimeout(450);

    const navOverDark = await page.evaluate(() => ({
      navDark: document.getElementById('siteNav')?.classList.contains('over-dark') || false,
      dockDark: document.getElementById('caDock')?.classList.contains('over-dark') || false,
    }));
    await page.screenshot({ path: path.join(SHOTS, 'maximal-nav-abyss.png') });

    const bShot0 = await page.screenshot();
    await page.waitForTimeout(1800);
    const bShot1 = await page.screenshot();
    out.beaconMotion.idleCropDiffOver1800ms = await page.evaluate(async ([b64A, b64B]) => {
      const loadImg = (b64) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = 'data:image/png;base64,' + b64; });
      const [ia, ib] = await Promise.all([loadImg(b64A), loadImg(b64B)]);
      const sx = 100, sy = 640, sw = 720, sh = 180;
      const ca = document.createElement('canvas');
      const cb = document.createElement('canvas');
      ca.width = cb.width = sw;
      ca.height = cb.height = sh;
      const ctxA = ca.getContext('2d');
      const ctxB = cb.getContext('2d');
      ctxA.drawImage(ia, sx, sy, sw, sh, 0, 0, sw, sh);
      ctxB.drawImage(ib, sx, sy, sw, sh, 0, 0, sw, sh);
      const da = ctxA.getImageData(0, 0, sw, sh).data;
      const db = ctxB.getImageData(0, 0, sw, sh).data;
      let changedPx = 0;
      let totalDelta = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
        if (d > 4) changedPx++;
        totalDelta += d;
      }
      return { sampledPx: sw * sh, changedPx, changedPct: Number(((changedPx / (sw * sh)) * 100).toFixed(2)), totalDelta };
    }, [bShot0.toString('base64'), bShot1.toString('base64')]);

    await page.click('.dark-tab[data-spec="http"]');
    await page.waitForTimeout(240);
    await page.click('#callBeaconLiveBtn');
    await page.waitForTimeout(450);
    out.interactions.beaconNavDark = navOverDark;
    out.interactions.liveProbeVisible = await page.evaluate(() => !document.getElementById('liveProbeOutput')?.hidden);

    // Bottom Abyss Seam
    await smoothScrollTo(page, await getSectionTop('#abyssThresholdBottom'), 12, 45);
    await page.waitForTimeout(350);

    // Plate IV Still Water
    const stillTargetY = await page.evaluate(() => {
      const el = document.getElementById('still');
      const r = el.getBoundingClientRect();
      return Math.max(0, Math.round(r.top + window.scrollY - (window.innerHeight - r.height) / 2));
    });
    await smoothScrollTo(page, stillTargetY, 12, 45);
    await page.waitForTimeout(750);
    const sr = await page.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    await page.mouse.click(sr.left + sr.width * 0.34, sr.top + sr.height * 0.25);
    await page.waitForTimeout(350);
    const afterUpper = await page.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));
    await page.mouse.click(sr.left + sr.width * 0.56, sr.top + sr.height * 0.78);
    await page.waitForTimeout(450);
    const afterLower = await page.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));
    out.plateIV = {
      afterUpper,
      afterLower,
      headlineProtected:
        Number(afterUpper.minRingTopPx) >= Number(afterUpper.waterLinePx) &&
        Number(afterUpper.waterLinePx) > Number(afterUpper.headlineBottomPx) &&
        Number(afterLower.minRingTopPx) >= Number(afterLower.waterLinePx),
    };

    // Ch. V Ledger & Verifier
    await smoothScrollTo(page, await getSectionTop('#verify'), 14, 45);
    await page.waitForTimeout(450);
    await page.click('#recomputeChainBtn');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(SHOTS, 'maximal-verify-chain.png') });
    await page.click('#tamperChainBtn');
    await page.waitForTimeout(400);
    const tamperVisible = await page.evaluate(() => !document.getElementById('tamperNotice')?.hidden);
    await page.click('#restoreChainBtn');
    await page.waitForTimeout(350);
    await page.fill('#verifyInput', '0x2444');
    await page.waitForTimeout(350);
    out.interactions.tamperDemoOk = tamperVisible;
    out.interactions.verifierVerdict = await page.evaluate(() => document.getElementById('vVerdict')?.textContent || '');

    // Ch. VI Boundaries
    await smoothScrollTo(page, await getSectionTop('#boundaries'), 14, 45);
    await page.waitForTimeout(450);
    out.interactions.boundariesTickerDotAlive = await page.evaluate(() => Boolean(document.querySelector('#boundariesTicker .live-dot-mini')));
    await smoothScrollTo(page, await getSectionTop('#glossary'), 12, 45);
    await page.waitForTimeout(400);
    const secondFaq = page.locator('.faq-list details summary').nth(1);
    if (await secondFaq.count()) {
      await secondFaq.click();
      await page.waitForTimeout(300);
    }

    // Footer wordmark sweep + shockwave click
    await smoothScrollTo(page, await getSectionTop('footer.site-footer'), 14, 45);
    await page.waitForTimeout(450);
    const fBox = await page.locator('#footerLogoCanvas').boundingBox();
    if (fBox) {
      await page.mouse.move(fBox.x + fBox.width * 0.25, fBox.y + fBox.height * 0.5);
      await page.mouse.move(fBox.x + fBox.width * 0.65, fBox.y + fBox.height * 0.5, { steps: 10 });
      await page.mouse.click(fBox.x + fBox.width * 0.5, fBox.y + fBox.height * 0.5);
      await page.waitForTimeout(650);
    }

    recording = false;
    await cdp.send('Page.stopScreencast').catch(() => {});

    if (frameSeq > 5) {
      const dur = Math.max(2, (frameTimes[frameTimes.length - 1] || 0) - (frameTimes[0] || 0));
      const avgFps = Math.max(8, Math.min(30, Number((frameSeq / dur).toFixed(2))));
      const mp4Out = path.join(SHOTS, 'maximal-walkthrough.mp4');
      const webmOut = path.join(SHOTS, 'maximal-walkthrough.webm');

      const ffMp4 = spawnSync(
        'ffmpeg',
        ['-y', '-framerate', String(avgFps), '-i', path.join(TMP_FRAMES, 'f-%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', mp4Out],
        { encoding: 'utf8' }
      );
      const ffWebm = spawnSync(
        'ffmpeg',
        ['-y', '-framerate', String(avgFps), '-i', path.join(TMP_FRAMES, 'f-%05d.jpg'), '-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-deadline', 'realtime', webmOut],
        { encoding: 'utf8' }
      );
      out.video = {
        frames: frameSeq,
        durationSec: Number(dur.toFixed(2)),
        fps: avgFps,
        mp4Ok: ffMp4.status === 0 && fs.existsSync(mp4Out),
        mp4Bytes: fs.existsSync(mp4Out) ? fs.statSync(mp4Out).size : 0,
        webmOk: ffWebm.status === 0 && fs.existsSync(webmOut),
        webmBytes: fs.existsSync(webmOut) ? fs.statSync(webmOut).size : 0,
      };
    }

    // Low-opacity trap audit across full scroll
    out.desktop.lowOpacityCount = await page.evaluate(async () => {
      let count = 0;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      for (let frac = 0; frac <= 1; frac += 0.14) {
        window.scrollTo(0, Math.round(maxY * frac));
        await new Promise((r) => setTimeout(r, 150));
        for (const el of document.querySelectorAll('h1, h2, h3, p, table, .lock-step, .boundary-block, .glossary-grid > div')) {
          const r = el.getBoundingClientRect();
          if (r.top < window.innerHeight && r.bottom > 0) {
            if (parseFloat(getComputedStyle(el).opacity) < 0.5) count++;
          }
        }
      }
      return count;
    });

    // Intro second-load regression check (same sessionStorage context)
    await page.addInitScript(() => {
      window.__introEverVisible = false;
      const probe = () => {
        const veil = document.getElementById('introVeil');
        if (veil && getComputedStyle(veil).display !== 'none') window.__introEverVisible = true;
        if (document.documentElement.classList.contains('intro-pending')) window.__introEverVisible = true;
      };
      document.addEventListener('DOMContentLoaded', probe);
      requestAnimationFrame(probe);
    });
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    out.intro.secondLoad = await page.evaluate(() => ({
      introState: document.documentElement.dataset.introState || null,
      introEverVisibleOnSecondLoad: Boolean(window.__introEverVisible),
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    await dCtx.close();

    // 2. INTRO SKIP REGRESSION (Escape key + skip button)
    const skCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const skPage = await skCtx.newPage();
    wireErrors(skPage, 'intro-skip');
    await skPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await skPage.waitForTimeout(260);
    await skPage.keyboard.press('Escape');
    await skPage.waitForTimeout(120);
    out.intro.escapeSkip = await skPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    await skCtx.close();

    // 3. TRUE-390 MOBILE CHECK (390x844, isMobile, hasTouch, DPR 2)
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const mPage = await mCtx.newPage();
    wireErrors(mPage, 'mobile390');
    await mPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await mPage.waitForTimeout(2100);

    await mPage.evaluate(() => document.querySelector('#collective')?.scrollIntoView({ behavior: 'instant' }));
    await mPage.waitForTimeout(600);
    await mPage.screenshot({ path: path.join(SHOTS, 'maximal-390-collective.png') });

    await mPage.evaluate(() => document.querySelector('#still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await mPage.waitForTimeout(650);
    const mStillRect = await mPage.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    await mPage.touchscreen.tap(Math.round(mStillRect.left + mStillRect.width * 0.35), Math.round(mStillRect.top + mStillRect.height * 0.25));
    await mPage.waitForTimeout(300);
    const mUpper = await mPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    await mPage.evaluate(() => document.querySelector('#boundaries')?.scrollIntoView({ behavior: 'instant' }));
    await mPage.waitForTimeout(550);
    await mPage.screenshot({ path: path.join(SHOTS, 'maximal-390-boundaries.png') });

    const mAudit = await mPage.evaluate(() => {
      const html = document.documentElement;
      const interactives = [...document.querySelectorAll('a, button, input, select, summary')].filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && !el.closest('[hidden]');
      });
      const small = interactives
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName,
            text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 32),
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        })
        .filter((t) => t.w < 44 || t.h < 44);
      return {
        innerWidth: window.innerWidth,
        scrollWidth: html.scrollWidth,
        overflowPx: html.scrollWidth - window.innerWidth,
        scrollHeight: html.scrollHeight,
        smallTapTargetsCount: small.length,
        smallTapTargets: small.slice(0, 8),
      };
    });

    out.mobile390 = {
      ...mAudit,
      headlineProtected:
        Number(mUpper.minRingTopPx) >= Number(mUpper.waterLinePx) &&
        Number(mUpper.waterLinePx) > Number(mUpper.headlineBottomPx),
    };
    await mCtx.close();

    // 4. REDUCED MOTION AUDIT (Hero, Collective, Beacon, Still Water, Boundaries, Footer)
    const rmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const rmPage = await rmCtx.newPage();
    wireErrors(rmPage, 'reduced-motion');
    await rmPage.addInitScript(() => {
      window.__raf = 0;
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        window.__raf++;
        return orig(cb);
      };
    });
    await rmPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await rmPage.waitForTimeout(500);
    const introRm = await rmPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));

    const checkRafBand = async (sel) => {
      await rmPage.evaluate((s) => document.querySelector(s)?.scrollIntoView({ behavior: 'instant' }), sel);
      await rmPage.waitForTimeout(260);
      const r1 = await rmPage.evaluate(() => window.__raf);
      await rmPage.waitForTimeout(1200);
      const r2 = await rmPage.evaluate(() => window.__raf);
      return r2 - r1;
    };

    out.reducedMotion = {
      ...introRm,
      heroRafDelta: await checkRafBand('#chamber'),
      collectiveRafDelta: await checkRafBand('#collective'),
      beaconRafDelta: await checkRafBand('#beacon'),
      stillRafDelta: await checkRafBand('#still'),
      boundariesRafDelta: await checkRafBand('#boundaries'),
      footerRafDelta: await checkRafBand('footer.site-footer'),
    };
    await rmCtx.close();
  } finally {
    await browser.close();
    fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
  }

  const afterHashes = {
    config: sha256File(cfgPath),
    receipts: sha256File(rcPath),
  };
  out.dataIntegrity = {
    configUntouched: beforeHashes.config === afterHashes.config,
    receiptsUntouched: beforeHashes.receipts === afterHashes.receipts,
  };

  console.log(JSON.stringify(out, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
