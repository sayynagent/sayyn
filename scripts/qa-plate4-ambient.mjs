import { createRequire } from 'node:module';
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
fs.mkdirSync(SHOTS, { recursive: true });

async function run() {
  const out = {
    configSafety: {},
    ambientDesktop: {},
    artifactCheck: {},
    offscreenPause: {},
    clickDrop: {},
    clickWave: {},
    mobile390: {},
    reducedMotion: {},
    consoleErrors: [],
    pageErrors: [],
    externalRequests: [],
  };

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });

  try {
    // 1. DESKTOP 1440x900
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
    await page.waitForTimeout(400);
    // Dismiss first-load gallery intro via Escape so Plate IV is unobstructed (no canvas click)
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);

    // Guardrail check: config/ticker untouched + zero public-surface spill
    const cfgRes = await page.evaluate(async () => (await fetch('/api/config')).json());
    const domCheck = await page.evaluate(() => {
      const txt = document.body.innerText || '';
      const html = document.documentElement.outerHTML || '';
      const spillTerms = ['openai', 'anthropic', 'claude-3', 'claude-4', 'gpt-4', 'gpt-5', 'gemini', 'vercel', 'cloudflare', 'heroku', 'hetzner', 'vultr', 'digitalocean', 'linode', 'aws', 'ec2'];
      const matchedSpill = spillTerms.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(txt));
      return {
        hasDollarSayyn: txt.includes('$SAYYN') || html.includes('$SAYYN'),
        matchedSpill,
      };
    });
    out.configSafety = {
      showTicker: cfgRes.showTicker,
      ca: cfgRes.ca,
      chainId: cfgRes.chainId,
      hasDollarSayyn: domCheck.hasDollarSayyn,
      matchedSpill: domCheck.matchedSpill,
    };

    // Scroll Plate IV (#still) to center WITHOUT any mouse click or pointer press
    await page.evaluate(() => {
      const el = document.getElementById('still');
      const r = el.getBoundingClientRect();
      window.scrollTo(0, Math.max(0, Math.round(r.top + window.scrollY - (window.innerHeight - r.height) / 2)));
    });
    await page.waitForTimeout(250);

    // Poll until an autonomous ambient drop is clearly mid-flight in the sky (no click involved)
    let midflightState = null;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const st = await page.evaluate(() => {
        const c = document.getElementById('stillCanvas');
        const ds = { ...c.dataset };
        return {
          activeAmbientDrops: Number(ds.activeAmbientDrops || 0),
          ambientDropsSpawned: Number(ds.ambientDropsSpawned || 0),
          ambientDropsImpacted: Number(ds.ambientDropsImpacted || 0),
          lastAmbientDropX: ds.lastAmbientDropX ? Number(ds.lastAmbientDropX) : null,
          lastAmbientDropY: ds.lastAmbientDropY ? Number(ds.lastAmbientDropY) : null,
          waterLinePx: Number(ds.waterLinePx),
          headlineBottomPx: Number(ds.headlineBottomPx),
          textBottomPx: Number(ds.textBottomPx),
          minRingTopPx: Number(ds.minRingTopPx),
          lastClickX: ds.lastClickX,
        };
      });
      if (
        st.activeAmbientDrops >= 1 &&
        st.lastAmbientDropY !== null &&
        st.lastAmbientDropY >= 110 &&
        st.lastAmbientDropY <= st.waterLinePx - 70
      ) {
        midflightState = st;
        break;
      }
      await page.waitForTimeout(20);
    }

    await page.screenshot({ path: path.join(SHOTS, 'plate4-ambient-midflight.png') });

    // Wait 4200ms with ZERO clicks and check ambient cadence + impact + headline protection
    await page.waitForTimeout(4200);
    const afterIdle = await page.evaluate(() => {
      const ds = { ...document.getElementById('stillCanvas').dataset };
      return {
        ambientDropsSpawned: Number(ds.ambientDropsSpawned || 0),
        ambientDropsImpacted: Number(ds.ambientDropsImpacted || 0),
        waterLinePx: Number(ds.waterLinePx),
        headlineBottomPx: Number(ds.headlineBottomPx),
        textBottomPx: Number(ds.textBottomPx),
        minRingTopPx: Number(ds.minRingTopPx),
        lastClickX: ds.lastClickX ?? null,
      };
    });

    out.ambientDesktop = {
      midflightCaptured: Boolean(midflightState),
      midflightState,
      after4200msZeroClicks: afterIdle,
      headlineProtected:
        afterIdle.minRingTopPx >= afterIdle.waterLinePx &&
        afterIdle.waterLinePx > afterIdle.headlineBottomPx,
    };

    // 2. ARTIFACT LINE CHECK: sweep cursor diagonally across Plate IV sky (right-to-left)
    await page.mouse.move(1120, 260);
    await page.waitForTimeout(16);
    await page.mouse.move(940, 240, { steps: 6 });
    await page.waitForTimeout(16);
    await page.mouse.move(760, 210, { steps: 6 });
    await page.waitForTimeout(16);
    await page.mouse.move(610, 200, { steps: 4 });
    await page.waitForTimeout(30);

    const brushAudit = await page.evaluate(() => {
      const bc = document.querySelector('.gc-brush-canvas');
      if (!bc) return { found: false, nonZeroBrushPixels: 0, indigoBrushPixels: 0 };
      const bctx = bc.getContext('2d');
      const d = bctx.getImageData(0, 0, bc.width, bc.height).data;
      let nonZeroBrushPixels = 0;
      let indigoBrushPixels = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 0) {
          nonZeroBrushPixels++;
          if (d[i + 2] > d[i] + 30) indigoBrushPixels++;
        }
      }
      return { found: true, nonZeroBrushPixels, indigoBrushPixels };
    });
    await page.screenshot({ path: path.join(SHOTS, 'plate4-sky-clean-after-cursor.png') });
    out.artifactCheck = brushAudit;

    // 3. OFF-SCREEN PAUSE CHECK
    const spawnedBeforeScrollAway = await page.evaluate(
      () => Number(document.getElementById('stillCanvas').dataset.ambientDropsSpawned || 0)
    );
    await page.evaluate(() => document.querySelector('#boundaries')?.scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(2800);
    const spawnedAfterOffscreen = await page.evaluate(
      () => Number(document.getElementById('stillCanvas').dataset.ambientDropsSpawned || 0)
    );
    out.offscreenPause = {
      spawnedBeforeScrollAway,
      spawnedAfterOffscreen,
      deltaWhileOffscreen: spawnedAfterOffscreen - spawnedBeforeScrollAway,
    };

    // Scroll back to Plate IV for click-drop and click-wave checks
    await page.evaluate(() => {
      const el = document.getElementById('still');
      const r = el.getBoundingClientRect();
      window.scrollTo(0, Math.max(0, Math.round(r.top + window.scrollY - (window.innerHeight - r.height) / 2)));
    });
    await page.waitForTimeout(500);

    const sr = await page.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });

    // 4. CLICK-DROP VERIFICATION (Upper Sky Click)
    const upperX = sr.left + sr.width * 0.34;
    const upperY = sr.top + sr.height * 0.22;
    await page.mouse.move(upperX, upperY);
    await page.mouse.click(upperX, upperY);
    await page.waitForTimeout(140);
    const clickMid = await page.evaluate(() => ({
      ...document.getElementById('stillCanvas').dataset,
      gcDropCount: document.querySelectorAll('.gc-drop').length,
    }));
    await page.screenshot({ path: path.join(SHOTS, 'plate4-click-drop.png') });
    await page.waitForTimeout(650);
    const clickImpact = await page.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));

    out.clickDrop = {
      midFlight: clickMid,
      afterImpact: clickImpact,
      headlineProtected:
        Number(clickImpact.minRingTopPx) >= Number(clickImpact.waterLinePx) &&
        Number(clickImpact.waterLinePx) > Number(clickImpact.headlineBottomPx),
    };

    // 5. WATER-WAVE VERIFICATION (Lower Water Click)
    const lowerX = sr.left + sr.width * 0.56;
    const lowerY = sr.top + sr.height * 0.76;
    await page.mouse.move(lowerX, lowerY);
    await page.mouse.click(lowerX, lowerY);
    await page.waitForTimeout(350);
    const afterWave = await page.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));
    await page.screenshot({ path: path.join(SHOTS, 'plate4-click-wave.png') });

    out.clickWave = {
      afterWave,
      headlineProtected:
        Number(afterWave.minRingTopPx) >= Number(afterWave.waterLinePx) &&
        Number(afterWave.waterLinePx) > Number(afterWave.headlineBottomPx),
    };

    await dCtx.close();

    // 6. TRUE-390 MOBILE CHECK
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
    await mPage.waitForTimeout(700);
    await mPage.evaluate(() => document.querySelector('#still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await mPage.waitForTimeout(2600);

    const mAmbient = await mPage.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
      still: { ...document.getElementById('stillCanvas').dataset },
    }));
    await mPage.screenshot({ path: path.join(SHOTS, 'plate4-390-ambient.png') });

    const mRect = await mPage.evaluate(() => {
      const r = document.getElementById('still').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    await mPage.touchscreen.tap(Math.round(mRect.left + mRect.width * 0.35), Math.round(mRect.top + mRect.height * 0.25));
    await mPage.waitForTimeout(700);
    await mPage.touchscreen.tap(Math.round(mRect.left + mRect.width * 0.55), Math.round(mRect.top + mRect.height * 0.82));
    await mPage.waitForTimeout(320);
    const mAfterTaps = await mPage.evaluate(() => ({ ...document.getElementById('stillCanvas').dataset }));
    await mPage.screenshot({ path: path.join(SHOTS, 'plate4-390-wave.png') });

    out.mobile390 = {
      overflowPx: mAmbient.overflowPx,
      scrollWidth: mAmbient.scrollWidth,
      ambient: mAmbient.still,
      afterTaps: mAfterTaps,
      headlineProtected:
        Number(mAfterTaps.minRingTopPx) >= Number(mAfterTaps.waterLinePx) &&
        Number(mAfterTaps.waterLinePx) > Number(mAfterTaps.headlineBottomPx),
    };
    await mCtx.close();

    // 7. REDUCED-MOTION CHECK
    const rmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const rmPage = await rmCtx.newPage();
    rmPage.on('console', (m) => {
      if (m.type() === 'error') out.consoleErrors.push({ ctx: 'reduced', text: m.text() });
    });
    await rmPage.addInitScript(() => {
      window.__raf = 0;
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        window.__raf++;
        return orig(cb);
      };
    });
    await rmPage.goto(BASE, { waitUntil: 'networkidle' });
    await rmPage.evaluate(() => document.querySelector('#still')?.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await rmPage.waitForTimeout(300);
    const rStill1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(2000);
    const rStill2 = await rmPage.evaluate(() => window.__raf);
    const rmSpawned = await rmPage.evaluate(
      () => Number(document.getElementById('stillCanvas').dataset.ambientDropsSpawned || 0)
    );
    out.reducedMotion = {
      stillRafDelta: rStill2 - rStill1,
      ambientDropsSpawned: rmSpawned,
    };
    await rmCtx.close();
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify(out, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
