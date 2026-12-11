import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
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
const TMP_FRAMES = path.join(SHOTS, 'tmp-intro-v2-frames');
fs.mkdirSync(SHOTS, { recursive: true });

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function resetTmpFrames() {
  fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
  fs.mkdirSync(TMP_FRAMES, { recursive: true });
}

function encodeFrames(frameCount, frameTimes, outBaseName, makeWebm = false) {
  if (frameCount <= 3) return { frames: frameCount, mp4Ok: false, webmOk: false };
  const dur = Math.max(1.2, (frameTimes[frameTimes.length - 1] || 0) - (frameTimes[0] || 0));
  const avgFps = Math.max(8, Math.min(30, Number((frameCount / dur).toFixed(2))));
  const mp4Out = path.join(SHOTS, `${outBaseName}.mp4`);
  const ffMp4 = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-framerate',
      String(avgFps),
      '-i',
      path.join(TMP_FRAMES, 'f-%05d.jpg'),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '20',
      '-movflags',
      '+faststart',
      mp4Out,
    ],
    { encoding: 'utf8' }
  );
  let webmOk = false;
  let webmBytes = 0;
  if (makeWebm) {
    const webmOut = path.join(SHOTS, `${outBaseName}.webm`);
    const ffWebm = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        String(avgFps),
        '-i',
        path.join(TMP_FRAMES, 'f-%05d.jpg'),
        '-c:v',
        'libvpx-vp9',
        '-crf',
        '30',
        '-b:v',
        '0',
        '-deadline',
        'realtime',
        webmOut,
      ],
      { encoding: 'utf8' }
    );
    webmOk = ffWebm.status === 0 && fs.existsSync(webmOut);
    webmBytes = fs.existsSync(webmOut) ? fs.statSync(webmOut).size : 0;
  }
  return {
    frames: frameCount,
    durationSec: Number(dur.toFixed(2)),
    fps: avgFps,
    mp4Ok: ffMp4.status === 0 && fs.existsSync(mp4Out),
    mp4Bytes: fs.existsSync(mp4Out) ? fs.statSync(mp4Out).size : 0,
    ...(makeWebm ? { webmOk, webmBytes } : {}),
  };
}

async function run() {
  const cfgPath = path.resolve('data', 'config.json');
  const rcPath = path.resolve('data', 'receipts.json');
  const beforeHashes = {
    config: sha256File(cfgPath),
    receipts: sha256File(rcPath),
  };

  const out = {
    coldLoad: {},
    secondLoad: {},
    milestones: {},
    skipTests: {},
    mobile390: {},
    reducedMotion: {},
    plateIV: {},
    fullPageAudit: {},
    configSafety: {},
    dataIntegrity: {},
    consoleErrors: [],
    pageErrors: [],
    externalRequests: [],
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
    // 1. COLD-LOAD DESKTOP 1440x900 RECORDING + 2. SECOND-LOAD SAME-SESSION SKIP RECORDING
    const dCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await dCtx.newPage();
    wireErrors(page, 'desktop-cold');

    resetTmpFrames();
    const cdp = await dCtx.newCDPSession(page);
    let frameSeq = 0;
    let frameTimes = [];
    let recording = true;

    cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      if (recording) {
        const idx = frameSeq++;
        fs.writeFileSync(path.join(TMP_FRAMES, `f-${String(idx).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
        frameTimes.push(metadata.timestamp || Date.now() / 1000);
      }
      await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });

    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(4300);
    recording = false;
    await cdp.send('Page.stopScreencast').catch(() => {});

    out.coldLoad = {
      video: encodeFrames(frameSeq, frameTimes, 'intro-v2-cold-load', true),
      ...(await page.evaluate(() => ({
        introState: document.documentElement.dataset.introState || null,
        introDurationMs: Number(document.documentElement.dataset.introDurationMs || 0),
        sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
        waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
        veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      }))),
    };

    // Second load in SAME session context: must skip intro completely
    await page.addInitScript(() => {
      window.__introEverVisible = false;
      const probe = () => {
        const veil = document.getElementById('introVeil');
        if (veil && getComputedStyle(veil).display !== 'none') {
          window.__introEverVisible = true;
        }
        if (document.documentElement.classList.contains('intro-pending')) {
          window.__introEverVisible = true;
        }
      };
      document.addEventListener('DOMContentLoaded', probe);
      requestAnimationFrame(probe);
    });

    resetTmpFrames();
    frameSeq = 0;
    frameTimes = [];
    recording = true;
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(950);
    recording = false;
    await cdp.send('Page.stopScreencast').catch(() => {});
    await page.screenshot({ path: path.join(SHOTS, 'intro-v2-second-load-skipped.png') });

    out.secondLoad = {
      video: encodeFrames(frameSeq, frameTimes, 'intro-v2-second-load', false),
      ...(await page.evaluate(() => ({
        introState: document.documentElement.dataset.introState || null,
        introEverVisibleOnSecondLoad: Boolean(window.__introEverVisible),
        sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
        veilHidden: document.getElementById('introVeil')?.hidden ?? null,
        waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
      }))),
    };
    await dCtx.close();

    // 3. DESKTOP MILESTONE STILLS (room -> mid-push -> crossing -> landing)
    const mCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const mPage = await mCtx.newPage();
    wireErrors(mPage, 'desktop-milestones');

    await mPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await mPage.waitForFunction(() => document.documentElement.dataset.introState === 'room', { timeout: 10000 });
    await mPage.waitForTimeout(320);
    await mPage.screenshot({ path: path.join(SHOTS, 'intro-v2-room.png') });
    out.milestones.room = await mPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilDisplay: getComputedStyle(document.getElementById('introVeil')).display,
      canvasOpacity: getComputedStyle(document.getElementById('introGalleryCanvas')).opacity,
    }));

    await mPage.waitForFunction(() => document.documentElement.dataset.introState === 'push', { timeout: 10000 });
    await mPage.waitForTimeout(680);
    await mPage.screenshot({ path: path.join(SHOTS, 'intro-v2-mid-push.png') });
    out.milestones.midPush = await mPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      canvasOpacity: getComputedStyle(document.getElementById('introGalleryCanvas')).opacity,
    }));

    await mPage.waitForFunction(() => document.documentElement.dataset.introState === 'crossing', { timeout: 10000 });
    await mPage.waitForTimeout(160);
    await mPage.screenshot({ path: path.join(SHOTS, 'intro-v2-crossing.png') });
    out.milestones.crossing = await mPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      canvasOpacity: getComputedStyle(document.getElementById('introGalleryCanvas')).opacity,
    }));

    await mPage.waitForFunction(() => document.documentElement.dataset.introState === 'complete', { timeout: 10000 });
    await mPage.waitForTimeout(250);
    await mPage.screenshot({ path: path.join(SHOTS, 'intro-v2-landing.png') });
    out.milestones.landing = await mPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      introDurationMs: Number(document.documentElement.dataset.introDurationMs || 0),
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
    }));
    await mCtx.close();

    // 4. SKIP-ON-CLICK, PASS-THROUGH INTERACTION (NEVER A GATE), & ESCAPE KEY PROOFS
    const skBtnCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const skBtnPage = await skBtnCtx.newPage();
    wireErrors(skBtnPage, 'skip-btn');
    await skBtnPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await skBtnPage.waitForFunction(() => document.documentElement.dataset.introState === 'room', { timeout: 10000 });
    await skBtnPage.waitForTimeout(260);
    await skBtnPage.screenshot({ path: path.join(SHOTS, 'intro-v2-skip-before.png') });
    const beforeSkipState = await skBtnPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    await skBtnPage.click('#introSkipBtn');
    await skBtnPage.waitForTimeout(160);
    await skBtnPage.screenshot({ path: path.join(SHOTS, 'intro-v2-skip-after.png') });
    const afterSkipState = await skBtnPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
    }));
    out.skipTests.skipButton = { before: beforeSkipState, after: afterSkipState };
    await skBtnCtx.close();

    // Pass-through click directly onto #askInput
    const gateCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const gatePage = await gateCtx.newPage();
    wireErrors(gatePage, 'skip-passthrough');
    await gatePage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await gatePage.waitForFunction(() => document.documentElement.dataset.introState === 'room', { timeout: 10000 });
    await gatePage.waitForTimeout(260);
    const inputBox = await gatePage.locator('#askInput').boundingBox();
    await gatePage.mouse.click(inputBox.x + 60, inputBox.y + inputBox.height / 2);
    await gatePage.waitForTimeout(140);
    out.skipTests.clickPassThroughToInput = await gatePage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      activeElementId: document.activeElement?.id || null,
    }));
    await gateCtx.close();

    // Keydown Escape skip
    const keyCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const keyPage = await keyCtx.newPage();
    wireErrors(keyPage, 'skip-key');
    await keyPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await keyPage.waitForFunction(() => document.documentElement.dataset.introState === 'room', { timeout: 10000 });
    await keyPage.waitForTimeout(260);
    await keyPage.keyboard.press('Escape');
    await keyPage.waitForTimeout(140);
    out.skipTests.keyEscape = await keyPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    await keyCtx.close();

    // 5. TRUE-390 MOBILE STILLS + SAME-SESSION RELOAD + PLATE IV MOBILE CHECK
    const mobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const mobPage = await mobCtx.newPage();
    wireErrors(mobPage, 'mobile-390');
    await mobPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await mobPage.waitForFunction(() => document.documentElement.dataset.introState === 'room', { timeout: 10000 });
    await mobPage.waitForTimeout(320);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-v2-390-room.png') });
    const mobRoom = await mobPage.evaluate(() => {
      const btn = document.getElementById('introSkipBtn')?.getBoundingClientRect();
      return {
        introState: document.documentElement.dataset.introState,
        overflowPx: document.documentElement.scrollWidth - window.innerWidth,
        skipBtnW: btn ? Math.round(btn.width) : 0,
        skipBtnH: btn ? Math.round(btn.height) : 0,
      };
    });

    await mobPage.waitForFunction(() => document.documentElement.dataset.introState === 'push', { timeout: 10000 });
    await mobPage.waitForTimeout(680);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-v2-390-mid-push.png') });
    const mobPush = await mobPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    }));

    await mobPage.waitForFunction(() => document.documentElement.dataset.introState === 'crossing', { timeout: 10000 });
    await mobPage.waitForTimeout(160);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-v2-390-crossing.png') });
    const mobCrossing = await mobPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    }));

    await mobPage.waitForFunction(() => document.documentElement.dataset.introState === 'complete', { timeout: 10000 });
    await mobPage.waitForTimeout(250);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-v2-390-landing.png') });
    const mobLanding = await mobPage.evaluate(() => {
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
        introState: document.documentElement.dataset.introState,
        introDurationMs: Number(document.documentElement.dataset.introDurationMs || 0),
        waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
        overflowPx: html.scrollWidth - window.innerWidth,
        scrollHeight: html.scrollHeight,
        smallTapTargetsCount: small.length,
        smallTapTargets: small.slice(0, 8),
      };
    });

    // Test Plate IV tap on 390px mobile
    await mobPage.evaluate(() => document.getElementById('still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await mobPage.waitForTimeout(550);
    const mStillRect = await mobPage.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    await mobPage.touchscreen.tap(Math.round(mStillRect.left + mStillRect.width * 0.35), Math.round(mStillRect.top + mStillRect.height * 0.22));
    await mobPage.waitForTimeout(140);
    const mUpperDrop = await mobPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));
    await mobPage.waitForTimeout(420);
    const mUpperImpact = await mobPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    await mobPage.reload({ waitUntil: 'networkidle', timeout: 30000 });
    const mobReload = await mobPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    }));

    out.mobile390 = {
      room: mobRoom,
      midPush: mobPush,
      crossing: mobCrossing,
      landing: mobLanding,
      plateIVSkyTapMidflight: mUpperDrop,
      plateIVSkyTapImpact: mUpperImpact,
      secondLoad: mobReload,
    };
    await mobCtx.close();

    // 6. REDUCED MOTION AUDIT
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
    await rmPage.waitForTimeout(600);
    const rmInit = await rmPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilDisplay: getComputedStyle(document.getElementById('introVeil')).display,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    const rH1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(1500);
    const rH2 = await rmPage.evaluate(() => window.__raf);

    await rmPage.evaluate(() => document.querySelector('#beacon')?.scrollIntoView({ behavior: 'instant' }));
    await rmPage.waitForTimeout(300);
    const rB1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(1500);
    const rB2 = await rmPage.evaluate(() => window.__raf);

    await rmPage.evaluate(() => document.querySelector('#still')?.scrollIntoView({ behavior: 'instant' }));
    await rmPage.waitForTimeout(300);
    const rS1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(1500);
    const rS2 = await rmPage.evaluate(() => window.__raf);

    out.reducedMotion = {
      ...rmInit,
      heroRafDelta: rH2 - rH1,
      beaconRafDelta: rB2 - rB1,
      stillRafDelta: rS2 - rS1,
    };
    await rmCtx.close();

    // 7. PLATE IV SKY-DROP & WATER-WAVE PROOF + FULL-PAGE AUDIT (1440x900)
    const aCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const aPage = await aCtx.newPage();
    wireErrors(aPage, 'plate4-and-audit');
    await aPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await aPage.waitForFunction(() => document.documentElement.dataset.introState === 'complete', { timeout: 10000 });
    await aPage.waitForTimeout(450);

    const cfgRes = await aPage.evaluate(async () => (await fetch('/api/config')).json());
    const domMeta = await aPage.evaluate(() => {
      const txt = document.body.innerText || '';
      const html = document.documentElement.outerHTML || '';
      const spillTerms = ['openai', 'anthropic', 'claude-3', 'claude-4', 'gpt-4', 'gpt-5', 'gemini', 'vercel', 'cloudflare', 'heroku', 'hetzner', 'vultr', 'digitalocean', 'linode', 'aws', 'ec2'];
      const matchedSpill = spillTerms.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(txt));
      return {
        overflowPx: document.documentElement.scrollWidth - window.innerWidth,
        scrollHeight: document.documentElement.scrollHeight,
        hasDollarSayyn: txt.includes('$SAYYN') || html.includes('$SAYYN'),
        matchedSpill,
        canvasesReady: {
          wave: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
          crest: document.getElementById('crestCanvas')?.classList.contains('ready') || false,
          abyss: document.getElementById('abyssShaderCanvas')?.classList.contains('ready') || false,
          seamTop: document.getElementById('seamCanvasTop')?.classList.contains('ready') || false,
          seamBottom: document.getElementById('seamCanvasBottom')?.classList.contains('ready') || false,
        },
      };
    });

    const lowOpacityCount = await aPage.evaluate(async () => {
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

    // Scroll to Plate IV and record sky drop + impact rings + water wave swell
    await aPage.evaluate(() => document.getElementById('still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await aPage.waitForTimeout(550);

    const sr = await aPage.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });

    resetTmpFrames();
    const aCdp = await aCtx.newCDPSession(aPage);
    let pSeq = 0;
    let pTimes = [];
    let pRec = true;
    aCdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      if (pRec) {
        const idx = pSeq++;
        fs.writeFileSync(path.join(TMP_FRAMES, `f-${String(idx).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
        pTimes.push(metadata.timestamp || Date.now() / 1000);
      }
      await aCdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await aCdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });

    // Sky click -> DROP cursor, midflight drop, then impact ring on water line
    const skyX = sr.left + sr.width * 0.34;
    const skyY = sr.top + sr.height * 0.22;
    await aPage.mouse.move(skyX, skyY);
    await aPage.waitForTimeout(120);
    const skyCursorLabel = await aPage.evaluate(() => document.querySelector('.gc-label')?.textContent || '');
    await aPage.mouse.click(skyX, skyY);
    await aPage.waitForTimeout(140);
    await aPage.screenshot({ path: path.join(SHOTS, 'plate4-sky-drop-midflight.png') });
    const skyMidflight = await aPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    await aPage.waitForTimeout(450);
    await aPage.screenshot({ path: path.join(SHOTS, 'plate4-sky-ring-impact.png') });
    const skyImpact = await aPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    // Water click -> WAVE cursor, horizontal ink wave swell
    const waterX = sr.left + sr.width * 0.58;
    const waterY = sr.top + sr.height * 0.78;
    await aPage.mouse.move(waterX, waterY);
    await aPage.waitForTimeout(120);
    const waterCursorLabel = await aPage.evaluate(() => document.querySelector('.gc-label')?.textContent || '');
    await aPage.mouse.click(waterX, waterY);
    await aPage.waitForTimeout(320);
    await aPage.screenshot({ path: path.join(SHOTS, 'plate4-water-wave-response.png') });
    const waterWave = await aPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    await aPage.waitForTimeout(600);
    pRec = false;
    await aCdp.send('Page.stopScreencast').catch(() => {});
    const plate4Video = encodeFrames(pSeq, pTimes, 'plate4-drop-and-wave', true);

    out.plateIV = {
      video: plate4Video,
      skyCursorLabel,
      skyMidflight,
      skyImpact,
      waterCursorLabel,
      waterWave,
      dropFellMidflight:
        skyMidflight.lastZone === 'upper' &&
        skyMidflight.lastDropState === 'falling' &&
        Number(skyMidflight.activeDrops) >= 1 &&
        Number(skyMidflight.lastDropY) < Number(skyMidflight.waterLinePx),
      impactedAndHeadlineProtected:
        skyImpact.lastDropState === 'impacted' &&
        Number(skyImpact.minRingTopPx) >= Number(skyImpact.waterLinePx) &&
        Number(skyImpact.waterLinePx) > Number(skyImpact.headlineBottomPx),
      waterWaveFired:
        waterWave.lastZone === 'lower' &&
        waterWave.lastResponse === 'wave-swell' &&
        Number(waterWave.minRingTopPx) >= Number(waterWave.waterLinePx),
    };

    out.configSafety = {
      showTicker: cfgRes.showTicker,
      ca: cfgRes.ca,
      chainId: cfgRes.chainId,
      hasDollarSayyn: domMeta.hasDollarSayyn,
      matchedSpill: domMeta.matchedSpill,
    };
    out.fullPageAudit = {
      overflowPx: domMeta.overflowPx,
      scrollHeight: domMeta.scrollHeight,
      canvasesReady: domMeta.canvasesReady,
      lowOpacityCount,
    };
    await aCtx.close();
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
