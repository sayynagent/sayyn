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
const TMP_FRAMES = path.join(SHOTS, 'tmp-intro-frames');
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
    await page.waitForTimeout(3400);
    recording = false;
    await cdp.send('Page.stopScreencast').catch(() => {});

    out.coldLoad = {
      video: encodeFrames(frameSeq, frameTimes, 'intro-cold-load', true),
      ...(await page.evaluate(() => ({
        introState: document.documentElement.dataset.introState || null,
        introDurationMs: Number(document.documentElement.dataset.introDurationMs || 0),
        sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
        waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
        veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      }))),
    };

    // Second load in the SAME session context: must skip intro completely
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
    await page.screenshot({ path: path.join(SHOTS, 'intro-second-load-skipped.png') });

    out.secondLoad = {
      video: encodeFrames(frameSeq, frameTimes, 'intro-second-load', false),
      ...(await page.evaluate(() => ({
        introState: document.documentElement.dataset.introState || null,
        introEverVisibleOnSecondLoad: Boolean(window.__introEverVisible),
        sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
        veilHidden: document.getElementById('introVeil')?.hidden ?? null,
        waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
      }))),
    };
    await dCtx.close();

    // 3. DESKTOP MILESTONE STILLS (hold -> parting -> hero)
    const mStoneCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const mStonePage = await mStoneCtx.newPage();
    wireErrors(mStonePage, 'desktop-milestones');

    const tNav = Date.now();
    await mStonePage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const waitTo = async (ms) => {
      const rem = ms - (Date.now() - tNav);
      if (rem > 0) await mStonePage.waitForTimeout(rem);
    };

    await waitTo(420);
    await mStonePage.screenshot({ path: path.join(SHOTS, 'intro-desktop-hold.png') });
    out.milestones.hold = await mStonePage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilDisplay: getComputedStyle(document.getElementById('introVeil')).display,
      shaderLive: document.getElementById('introVeil')?.classList.contains('shader-live') || false,
      leftTransform: getComputedStyle(document.getElementById('introHalfLeft')).transform,
    }));

    await waitTo(960);
    await mStonePage.screenshot({ path: path.join(SHOTS, 'intro-desktop-parting.png') });
    out.milestones.parting = await mStonePage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      isParting: document.getElementById('introVeil')?.classList.contains('is-parting') || false,
      leftTransform: getComputedStyle(document.getElementById('introHalfLeft')).transform,
      rightTransform: getComputedStyle(document.getElementById('introHalfRight')).transform,
    }));

    await waitTo(2350);
    await mStonePage.screenshot({ path: path.join(SHOTS, 'intro-desktop-hero.png') });
    out.milestones.hero = await mStonePage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      introDurationMs: Number(document.documentElement.dataset.introDurationMs || 0),
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      waveReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
    }));
    await mStoneCtx.close();

    // 4. SKIP-ON-CLICK, VIEWPORT-CLICK (NEVER A GATE), & SKIP-ON-KEY PROOFS
    // 4a. Skip button click
    const skBtnCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const skBtnPage = await skBtnCtx.newPage();
    wireErrors(skBtnPage, 'skip-btn');
    await skBtnPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await skBtnPage.waitForTimeout(280);
    await skBtnPage.screenshot({ path: path.join(SHOTS, 'intro-skip-before.png') });
    const beforeSkipState = await skBtnPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    await skBtnPage.click('#introSkipBtn');
    await skBtnPage.waitForTimeout(140);
    await skBtnPage.screenshot({ path: path.join(SHOTS, 'intro-skip-after.png') });
    const afterSkipState = await skBtnPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      sessionSeen: window.sessionStorage.getItem('sayyn_intro_seen'),
    }));
    out.skipTests.skipButton = { before: beforeSkipState, after: afterSkipState };
    await skBtnCtx.close();

    // 4b. Click directly through overlay onto #askInput (never a gate!)
    const gateCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const gatePage = await gateCtx.newPage();
    wireErrors(gatePage, 'skip-passthrough');
    await gatePage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await gatePage.waitForTimeout(280);
    const inputBox = await gatePage.locator('#askInput').boundingBox();
    await gatePage.mouse.click(inputBox.x + 60, inputBox.y + inputBox.height / 2);
    await gatePage.waitForTimeout(120);
    out.skipTests.clickPassThroughToInput = await gatePage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      activeElementId: document.activeElement?.id || null,
    }));
    await gateCtx.close();

    // 4c. Keydown Escape skip
    const keyCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const keyPage = await keyCtx.newPage();
    wireErrors(keyPage, 'skip-key');
    await keyPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await keyPage.waitForTimeout(280);
    await keyPage.keyboard.press('Escape');
    await keyPage.waitForTimeout(120);
    out.skipTests.keyEscape = await keyPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
    }));
    await keyCtx.close();

    // 5. TRUE-390 MOBILE STILLS + SAME-SESSION RELOAD + TAP TARGET / OVERFLOW AUDIT
    const mobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const mobPage = await mobCtx.newPage();
    wireErrors(mobPage, 'mobile-390');
    const tMob = Date.now();
    await mobPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const waitMobTo = async (ms) => {
      const rem = ms - (Date.now() - tMob);
      if (rem > 0) await mobPage.waitForTimeout(rem);
    };

    await waitMobTo(420);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-390-hold.png') });
    const mobHold = await mobPage.evaluate(() => {
      const btn = document.getElementById('introSkipBtn')?.getBoundingClientRect();
      return {
        introState: document.documentElement.dataset.introState,
        overflowPx: document.documentElement.scrollWidth - window.innerWidth,
        skipBtnW: btn ? Math.round(btn.width) : 0,
        skipBtnH: btn ? Math.round(btn.height) : 0,
      };
    });

    await waitMobTo(940);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-390-parting.png') });
    const mobParting = await mobPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
      leftTransform: getComputedStyle(document.getElementById('introHalfLeft')).transform,
    }));

    await waitMobTo(2400);
    await mobPage.screenshot({ path: path.join(SHOTS, 'intro-390-hero.png') });
    const mobHero = await mobPage.evaluate(() => {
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

    await mobPage.reload({ waitUntil: 'networkidle', timeout: 30000 });
    const mobReload = await mobPage.evaluate(() => ({
      introState: document.documentElement.dataset.introState,
      veilHidden: document.getElementById('introVeil')?.hidden ?? null,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    }));

    out.mobile390 = { hold: mobHold, parting: mobParting, hero: mobHero, secondLoad: mobReload };
    await mobCtx.close();

    // 6. REDUCED MOTION AUDIT (intro disabled + 0 rAF across Hero, Beacon, Still Water)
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

    // 7. FULL-PAGE MOTION, CONFIG & PUBLIC-SURFACE SPILL AUDIT
    const aCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const aPage = await aCtx.newPage();
    wireErrors(aPage, 'full-audit');
    await aPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await aPage.waitForTimeout(2300);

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

    // Check lowOpacityCount across full scroll + Plate IV headline protection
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

    await aPage.evaluate(() => document.getElementById('still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await aPage.waitForTimeout(450);
    const sr = await aPage.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    await aPage.mouse.click(sr.left + sr.width * 0.34, sr.top + sr.height * 0.25);
    await aPage.waitForTimeout(280);
    const stillUpper = await aPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));
    await aPage.mouse.click(sr.left + sr.width * 0.56, sr.top + sr.height * 0.78);
    await aPage.waitForTimeout(280);
    const stillLower = await aPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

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
      stillHeadlineProtected:
        Number(stillUpper.minRingTopPx) >= Number(stillUpper.waterLinePx) &&
        Number(stillUpper.waterLinePx) > Number(stillUpper.headlineBottomPx) &&
        Number(stillLower.minRingTopPx) >= Number(stillLower.waterLinePx),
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
