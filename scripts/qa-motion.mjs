import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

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
const TMP_FRAMES = path.join(SHOTS, 'tmp-frames');
fs.mkdirSync(SHOTS, { recursive: true });
fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
fs.mkdirSync(TMP_FRAMES, { recursive: true });

async function smoothScrollTo(page, targetY, steps = 16, stepDelayMs = 45) {
  const startY = await page.evaluate(() => window.scrollY);
  for (let i = 1; i <= steps; i++) {
    const y = Math.round(startY + ((targetY - startY) * i) / steps);
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(stepDelayMs);
  }
}

async function run() {
  const out = {
    desktop: {},
    beaconMotion: {},
    plateIV: {},
    mobile390: {},
    reducedMotion: {},
    configSafety: {},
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

  try {
    // 1. DESKTOP 1440x900 WITH CDP SCREENCAST RECORDING
    const dCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await dCtx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') out.consoleErrors.push({ ctx: 'desktop', text: m.text() });
    });
    page.on('pageerror', (e) => out.pageErrors.push({ ctx: 'desktop', text: String(e) }));
    page.on('request', (req) => {
      if (!req.url().startsWith(BASE) && !req.url().startsWith('data:')) {
        out.externalRequests.push(req.url());
      }
    });

    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1200);

    // Start real-time 25fps frame capture via CDP Page.screencast / screenshot timer or CDP screencast
    const cdp = await dCtx.newCDPSession(page);
    const frameTimes = [];
    let frameSeq = 0;
    let recording = true;
    cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      if (recording) {
        const idx = frameSeq++;
        const file = path.join(TMP_FRAMES, `f-${String(idx).padStart(5, '0')}.jpg`);
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
        frameTimes.push(metadata.timestamp || Date.now() / 1000);
      }
      await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });

    // Verify config & zero public-surface spill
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

    // Pause briefly on Hero so recording shows Hero living wave
    await page.waitForTimeout(700);

    await smoothScrollTo(page, await getSectionTop('#marqueeBand'), 10, 45);
    await page.waitForTimeout(350);

    await smoothScrollTo(page, await getSectionTop('#collective'), 14, 45);
    await page.waitForTimeout(450);

    await smoothScrollTo(page, await getSectionTop('#crest'), 14, 45);
    await page.waitForTimeout(600);

    await smoothScrollTo(page, await getSectionTop('#proof-core'), 14, 45);
    await page.waitForTimeout(350);
    await page.click('#tabServerView');
    await page.waitForTimeout(250);
    await page.click('.rig-btn[data-rig="swap"]');
    await page.waitForTimeout(450);

    await smoothScrollTo(page, await getSectionTop('#protocol'), 14, 45);
    await page.waitForTimeout(450);

    // Top seam into Vacuum Abyss
    await smoothScrollTo(page, await getSectionTop('#abyssThresholdTop'), 12, 45);
    await page.waitForTimeout(450);

    // BEACON BAND (#beacon) — Test stationary autonomous motion + scroll parallax
    const beaconTop = await getSectionTop('#beacon');
    await smoothScrollTo(page, beaconTop + 40, 14, 45);
    await page.waitForTimeout(450);

    // Compare actual rendered screenshot PNG pixels of the open painting band below the left card
    const shotBuf0 = await page.screenshot({ path: path.join(SHOTS, 'motion-fix-beacon-t0.png') });
    await page.waitForTimeout(1800);
    const shotBuf1 = await page.screenshot({ path: path.join(SHOTS, 'motion-fix-beacon-t1.png') });

    const diffPngCrop = async (bufA, bufB) =>
      page.evaluate(async ([b64A, b64B]) => {
        const loadImg = (b64) =>
          new Promise((res) => {
            const img = new Image();
            img.onload = () => res(img);
            img.src = 'data:image/png;base64,' + b64;
          });
        const [ia, ib] = await Promise.all([loadImg(b64A), loadImg(b64B)]);
        const ca = document.createElement('canvas');
        const cb = document.createElement('canvas');
        // Sample open lower painting strip (y: 660..840, x: 100..820) below the left Beacon card
        const sx = 100, sy = 660, sw = 720, sh = 180;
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
        return {
          sampledPx: sw * sh,
          changedPx,
          changedPct: Number(((changedPx / (sw * sh)) * 100).toFixed(2)),
          totalDelta,
        };
      }, [bufA.toString('base64'), bufB.toString('base64')]);

    const idleDiff = await diffPngCrop(shotBuf0, shotBuf1);

    await smoothScrollTo(page, beaconTop + 260, 14, 55);
    await page.waitForTimeout(450);
    const shotBufScroll = await page.screenshot({ path: path.join(SHOTS, 'motion-fix-beacon-scroll.png') });
    const scrollDiff = await diffPngCrop(shotBuf1, shotBufScroll);

    const canvasInfo = await page.evaluate(() => {
      const c = document.getElementById('abyssShaderCanvas');
      return {
        ready: c?.classList.contains('ready') || false,
        size: c ? `${c.width}x${c.height}` : 'none',
      };
    });

    out.beaconMotion = {
      canvasReady: canvasInfo.ready,
      canvasSize: canvasInfo.size,
      idleCropDiffOver1800ms: idleDiff,
      scrollCropDiff: scrollDiff,
    };

    // Bottom seam into Plate IV
    await smoothScrollTo(page, await getSectionTop('#abyssThresholdBottom'), 10, 45);
    await page.waitForTimeout(350);

    // PLATE IV (#still) — Idle + Upper Drop Click + Lower Wave Click
    const stillTargetY = await page.evaluate(() => {
      const el = document.getElementById('still');
      const r = el.getBoundingClientRect();
      return Math.max(0, Math.round(r.top + window.scrollY - (window.innerHeight - r.height) / 2));
    });
    await smoothScrollTo(page, stillTargetY, 12, 45);
    await page.waitForTimeout(1100);
    await page.screenshot({ path: path.join(SHOTS, 'motion-fix-still-idle.png') });

    const stillMetricsIdle = await page.evaluate(() => {
      const c = document.getElementById('stillCanvas');
      const sec = document.getElementById('still');
      const r = sec.getBoundingClientRect();
      return {
        secRect: { left: r.left, top: r.top, width: r.width, height: r.height },
        dataset: { ...c.dataset },
      };
    });

    const sr = stillMetricsIdle.secRect;
    // Upper region click (x = 34%, y = 26%)
    const upperX = sr.left + sr.width * 0.34;
    const upperY = sr.top + sr.height * 0.26;
    await page.mouse.move(upperX, upperY);
    await page.mouse.click(upperX, upperY);
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(SHOTS, 'motion-fix-still-upper-drop.png') });

    const afterUpper = await page.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    // Second upper click
    await page.waitForTimeout(850);
    await page.mouse.click(sr.left + sr.width * 0.68, sr.top + sr.height * 0.24);
    await page.waitForTimeout(1050);

    // Lower region click (x = 56%, y = 76%)
    const lowerX = sr.left + sr.width * 0.56;
    const lowerY = sr.top + sr.height * 0.76;
    await page.mouse.move(lowerX, lowerY);
    await page.mouse.click(lowerX, lowerY);
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOTS, 'motion-fix-still-lower-wave.png') });

    const afterLower = await page.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    // Second lower click
    await page.waitForTimeout(850);
    await page.mouse.click(sr.left + sr.width * 0.32, sr.top + sr.height * 0.80);
    await page.waitForTimeout(850);

    out.plateIV = {
      idle: stillMetricsIdle.dataset,
      afterUpper,
      afterLower,
      headlineProtectedUpper:
        Number(afterUpper.minRingTopPx) >= Number(afterUpper.waterLinePx) &&
        Number(afterUpper.waterLinePx) > Number(afterUpper.headlineBottomPx),
      headlineProtectedLower:
        Number(afterLower.minRingTopPx) >= Number(afterLower.waterLinePx) &&
        Number(afterLower.waterLinePx) > Number(afterLower.headlineBottomPx),
    };

    // Walk remaining sections: Ch. V, Ch. VI, Footer
    await smoothScrollTo(page, await getSectionTop('#verify'), 14, 45);
    await page.waitForTimeout(450);

    await smoothScrollTo(page, await getSectionTop('#boundaries'), 14, 45);
    await page.waitForTimeout(450);

    await smoothScrollTo(page, await getSectionTop('#glossary'), 14, 45);
    await page.waitForTimeout(450);

    await smoothScrollTo(page, await getSectionTop('footer.site-footer'), 14, 45);
    await page.waitForTimeout(700);

    recording = false;
    await cdp.send('Page.stopScreencast').catch(() => {});

    // Encode recorded frames with ffmpeg (using exact average FPS over total duration)
    if (frameSeq > 5) {
      const dur = Math.max(2, (frameTimes[frameTimes.length - 1] || 0) - (frameTimes[0] || 0));
      const avgFps = Math.max(8, Math.min(30, Number((frameSeq / dur).toFixed(2))));
      const mp4Out = path.join(SHOTS, 'motion-fix-walkthrough.mp4');
      const webmOut = path.join(SHOTS, 'motion-fix-walkthrough.webm');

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

    // Low-opacity dead-air check across full scroll
    out.desktop.lowOpacityCount = await page.evaluate(async () => {
      let count = 0;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      for (let frac = 0; frac <= 1; frac += 0.16) {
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

    await dCtx.close();

    // 2. TRUE-390 MOBILE CHECK (390x844, isMobile, hasTouch, DPR 2)
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const mPage = await mCtx.newPage();
    mPage.on('console', (m) => {
      if (m.type() === 'error') out.consoleErrors.push({ ctx: 'mobile390', text: m.text() });
    });
    mPage.on('pageerror', (e) => out.pageErrors.push({ ctx: 'mobile390', text: String(e) }));

    await mPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await mPage.waitForTimeout(900);

    await mPage.evaluate(() => document.querySelector('#beacon')?.scrollIntoView({ behavior: 'instant' }));
    await mPage.waitForTimeout(600);
    await mPage.screenshot({ path: path.join(SHOTS, 'motion-fix-390-beacon.png') });

    await mPage.evaluate(() => document.querySelector('#still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await mPage.waitForTimeout(700);
    const mStillRect = await mPage.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });

    await mPage.touchscreen.tap(Math.round(mStillRect.left + mStillRect.width * 0.35), Math.round(mStillRect.top + mStillRect.height * 0.25));
    await mPage.waitForTimeout(300);
    await mPage.screenshot({ path: path.join(SHOTS, 'motion-fix-390-still-drop.png') });
    const mUpper = await mPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    await mPage.touchscreen.tap(Math.round(mStillRect.left + mStillRect.width * 0.55), Math.round(mStillRect.top + mStillRect.height * 0.82));
    await mPage.waitForTimeout(320);
    await mPage.screenshot({ path: path.join(SHOTS, 'motion-fix-390-still-wave.png') });
    const mLower = await mPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    await mPage.evaluate(() => document.querySelector('#boundaries')?.scrollIntoView({ behavior: 'instant' }));
    await mPage.waitForTimeout(500);
    await mPage.screenshot({ path: path.join(SHOTS, 'motion-fix-390-boundaries.png') });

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
      stillUpper: mUpper,
      stillLower: mLower,
      headlineProtected:
        Number(mUpper.minRingTopPx) >= Number(mUpper.waterLinePx) &&
        Number(mUpper.waterLinePx) > Number(mUpper.headlineBottomPx),
    };
    await mCtx.close();

    // 3. REDUCED MOTION CHECK (Hero, Beacon, Still Water)
    const rmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const rmPage = await rmCtx.newPage();
    await rmPage.addInitScript(() => {
      window.__raf = 0;
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        window.__raf++;
        return orig(cb);
      };
    });
    await rmPage.goto(BASE, { waitUntil: 'networkidle' });
    await rmPage.waitForTimeout(600);
    const rHero1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(1500);
    const rHero2 = await rmPage.evaluate(() => window.__raf);

    await rmPage.evaluate(() => document.querySelector('#beacon')?.scrollIntoView({ behavior: 'instant' }));
    await rmPage.waitForTimeout(300);
    const rBeacon1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(1500);
    const rBeacon2 = await rmPage.evaluate(() => window.__raf);

    await rmPage.evaluate(() => document.querySelector('#still')?.scrollIntoView({ behavior: 'instant' }));
    await rmPage.waitForTimeout(300);
    const rStill1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(1500);
    const rStill2 = await rmPage.evaluate(() => window.__raf);

    out.reducedMotion = {
      heroRafDelta: rHero2 - rHero1,
      beaconRafDelta: rBeacon2 - rBeacon1,
      stillRafDelta: rStill2 - rStill1,
    };
    await rmCtx.close();
  } finally {
    await browser.close();
    fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
  }

  console.log(JSON.stringify(out, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
