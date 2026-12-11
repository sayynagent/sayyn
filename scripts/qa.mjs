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
    desktop: {},
    collapseE2E: {},
    relayAndRig: {},
    anatomy: {},
    beaconProbe: {},
    chainLedger: {},
    degradedState: {},
    adminTwoStateAndB6: {},
    mobile390: {},
    reducedMotion: {},
    idleCheck: { consoleErrors: [], pageErrors: [], http429: 0 },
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
    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await dCtx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') out.consoleErrors.push({ ctx: 'desktop', text: m.text() }); });
    page.on('pageerror', (e) => out.pageErrors.push({ ctx: 'desktop', text: String(e) }));
    page.on('request', (req) => {
      if (!req.url().startsWith(BASE) && !req.url().startsWith('data:')) {
        out.externalRequests.push(req.url());
      }
    });

    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(SHOTS, '01-desktop-hero.png') });

    out.desktop.fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} (${f.weight})`))];
    });

    await page.mouse.move(720, 420);
    await page.waitForTimeout(150);

    out.desktop.metrics = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      h1Font: getComputedStyle(document.querySelector('h1')).fontFamily,
      heroMetrics: {
        today: document.getElementById('hmToday')?.textContent,
        head: document.getElementById('hmHead')?.textContent,
        beacon: document.getElementById('hmBeacon')?.textContent,
        budget: document.getElementById('hmBudget')?.textContent,
      },
      waveCanvasReady: document.getElementById('waveCanvas')?.classList.contains('ready') || false,
      crestCanvasReady: document.getElementById('crestCanvas')?.classList.contains('ready') || false,
      seamTopReady: document.getElementById('seamCanvasTop')?.classList.contains('ready') || false,
      seamBottomReady: document.getElementById('seamCanvasBottom')?.classList.contains('ready') || false,
      nativeCursorHidden: document.documentElement.classList.contains('has-gallery-cursor'),
    }));

    // End-to-end Hero Collapse test
    await page.fill('#askInput', 'Will patience beat speed on Robinhood Chain tonight?');
    await page.waitForTimeout(250);
    await page.click('#collapseBtn');
    await page.waitForSelector('#receiptStage:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(1400); // allow clip-path reveal to settle
    await page.locator('#receiptStage').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, '02-desktop-receipt.png') });

    const chainVerifyApi = await page.evaluate(async () => (await fetch('/api/chain/verify')).json());
    out.collapseE2E = await page.evaluate((chainRes) => ({
      id: document.getElementById('rcId')?.textContent,
      seq: document.getElementById('rcSeq')?.textContent,
      prevHash: document.getElementById('rcPrevHash')?.textContent,
      receiptAndChainHash: document.getElementById('rcReceiptHash')?.textContent,
      badge: document.getElementById('rcSourceBadge')?.textContent,
      verdict: document.getElementById('rcVerdict')?.textContent,
      witness: document.getElementById('rcWitness')?.textContent,
      heroTodayAfter: document.getElementById('hmToday')?.textContent,
      heroHeadAfter: document.getElementById('hmHead')?.textContent,
      verifierSynced: document.getElementById('vVerdict')?.textContent,
      serverChainVerify: chainRes,
    }), chainVerifyApi);

    // PageDown native scroll test
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(300);
    out.desktop.pageDownMoved = await page.evaluate(() => window.scrollY > 300);

    // Floor #1: Relay View + Rig Simulator
    await page.locator('#proof-core').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.click('#tabServerView');
    await page.waitForTimeout(150);
    const serverBannerVisible = await page.isVisible('#relayBanner');
    const serverBannerText = await page.textContent('#relayBanner');

    const rigResults = [];
    for (const scenario of ['swap', 'reroll', 'flip', 'witness']) {
      await page.click(`.rig-btn[data-rig="${scenario}"]`);
      await page.waitForTimeout(120);
      rigResults.push({
        scenario,
        code: (await page.textContent('#rigCode')).trim(),
        status: await page.getAttribute('#rigVerdictBox', 'data-status'),
      });
    }
    await page.screenshot({ path: path.join(SHOTS, '03-desktop-proof-core.png') });
    await page.click('#rigResetBtn');
    const resetCode = (await page.textContent('#rigCode')).trim();
    out.relayAndRig = { serverBannerVisible, serverBannerText: serverBannerText.trim(), rigResults, resetCode };

    // Floor #3: Anatomy of a Collapse (5 steps)
    await page.locator('#protocol').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.click('.lock-step[data-step="4"]');
    await page.waitForTimeout(350);
    out.anatomy = await page.evaluate(() => ({
      stepBadge: document.getElementById('aiStepBadge')?.textContent,
      artifactId: document.getElementById('aiArtifactId')?.textContent,
      matrixRows: document.querySelectorAll('#aiBody .ai-check').length,
      telemetryTiles: document.querySelectorAll('#aiBody .ai-tile').length,
    }));
    await page.screenshot({ path: path.join(SHOTS, '04-desktop-anatomy.png') });

    // Floor #5 + B3: Vacuum Abyss, MCP tab & Call it now live probe
    await page.locator('#beacon').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await page.click('#callBeaconLiveBtn');
    await page.waitForTimeout(500);
    const beaconProbeOut = await page.textContent('#liveProbeOutput');
    await page.click('#callMcpLiveBtn');
    await page.waitForTimeout(500);
    const mcpProbeOut = await page.textContent('#liveProbeOutput');
    out.beaconProbe = {
      beaconOk: beaconProbeOut.includes('HTTP 200'),
      mcpOk: mcpProbeOut.includes('HTTP 200') && mcpProbeOut.includes('headSeq'),
      sample: mcpProbeOut.slice(0, 220),
    };
    await page.screenshot({ path: path.join(SHOTS, '05-desktop-abyss-mcp.png') });

    // Floor #2 + B2: Hash-Chained Ledger + Tamper 1 Byte
    await page.locator('#verify').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.click('#recomputeChainBtn');
    await page.waitForTimeout(300);
    const cleanMeta = await page.textContent('#chainMetaText');
    await page.click('#tamperChainBtn');
    await page.waitForTimeout(300);
    const tamperedStatus = await page.textContent('#chainStatusBadge');
    const tamperedNoticeVisible = await page.isVisible('#tamperNotice');
    await page.screenshot({ path: path.join(SHOTS, '06-desktop-chain-tampered.png') });
    await page.click('#restoreChainBtn');
    await page.waitForTimeout(300);
    const restoredStatus = await page.textContent('#chainStatusBadge');
    out.chainLedger = { cleanMeta, tamperedStatus, tamperedNoticeVisible, restoredStatus };

    // Chapter VI: Boundaries (Hard Walls, B1, B4, B5, B6)
    await page.locator('#boundaries').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(SHOTS, '07-desktop-boundaries.png') });

    await page.locator('#glossary').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, '08-desktop-glossary-faq.png') });

    await page.locator('footer.site-footer').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, '09-desktop-footer.png') });

    // Low-opacity dead-air check across scroll checkpoints
    out.desktop.lowOpacityCount = await page.evaluate(async () => {
      let count = 0;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      for (let frac = 0; frac <= 1; frac += 0.2) {
        window.scrollTo(0, Math.round(maxY * frac));
        await new Promise((r) => setTimeout(r, 120));
        for (const el of document.querySelectorAll('h1, h2, h3, p, table, .lock-step')) {
          const r = el.getBoundingClientRect();
          if (r.top < window.innerHeight && r.bottom > 0) {
            if (parseFloat(getComputedStyle(el).opacity) < 0.5) count++;
          }
        }
      }
      return count;
    });

    // Public routes /proof & /docs
    await page.goto(`${BASE}/proof`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(SHOTS, '10-desktop-proof.png') });
    await page.goto(`${BASE}/docs`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(SHOTS, '11-desktop-docs.png') });

    // Degraded state test (blocking /api/beacon and /api/receipts)
    const degPage = await dCtx.newPage();
    await degPage.route('**/api/beacon*', (route) => route.abort());
    await degPage.route('**/api/receipts*', (route) => route.abort());
    await degPage.goto(BASE, { waitUntil: 'networkidle' });
    await degPage.waitForTimeout(500);
    out.degradedState = await degPage.evaluate(() => ({
      heroToday: document.getElementById('hmToday')?.textContent,
      heroBeacon: document.getElementById('hmBeacon')?.textContent,
      degradedBarVisible: !document.getElementById('hmDegradedBar')?.hidden,
      beaconTag: document.getElementById('beaconStatusTag')?.textContent,
      beaconNote: document.getElementById('beaconSourceNote')?.textContent,
    }));
    await degPage.close();

    // B6 Admin CA validation & Two-state CA + MAINTENANCE check
    const adminPage = await dCtx.newPage();
    await adminPage.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await adminPage.fill('#passInput', process.env.ADMIN_PASSWORD || 'sayyn-admin-change-me');
    await adminPage.click('#loginForm button[type="submit"]');
    await adminPage.waitForSelector('#panelBox:not([hidden])', { timeout: 5000 });

    const invalidCaRes = await adminPage.evaluate(async () => {
      const r = await fetch('/api/admin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ca: '569LqKFrygdh9cSeK4WxZiPJ69fR4sU77tEuYSdgpump' }),
      });
      return { status: r.status, body: await r.json() };
    });

    const validCaRes = await adminPage.evaluate(async () => {
      const r = await fetch('/api/admin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ca: '0x1111111111111111111111111111111111111111', ticker: 'SAYYN', siteMode: 'LIVE' }),
      });
      return { status: r.status, body: await r.json() };
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const caFilledPill = await page.textContent('#caPillText');
    const caCopyEnabled = !(await page.isDisabled('#popCopyBtn'));

    // Check MAINTENANCE mode 503 gate + restore LIVE empty CA
    await adminPage.evaluate(async () => {
      await fetch('/api/admin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteMode: 'MAINTENANCE' }),
      });
    });
    const maintStatus = await adminPage.evaluate(async () => {
      const r1 = await fetch('/');
      const r2 = await fetch('/api/receipts');
      const r3 = await fetch('/api/health');
      return { home: r1.status, apiReceipts: r2.status, health: r3.status };
    });
    await adminPage.evaluate(async () => {
      await fetch('/api/admin/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ca: '', ticker: 'SAYYN', siteMode: 'LIVE' }),
      });
    });
    await adminPage.close();

    out.adminTwoStateAndB6 = {
      invalidCaRejectedStatus: invalidCaRes.status,
      invalidCaError: invalidCaRes.body?.error,
      validCaAcceptedStatus: validCaRes.status,
      caFilledPill,
      caCopyEnabled,
      maintStatus,
    };

    // 15s idle stability check
    await page.goto(BASE, { waitUntil: 'networkidle' });
    page.on('response', (res) => { if (res.status() === 429) out.idleCheck.http429++; });
    await page.waitForTimeout(15000);

    await dCtx.close();

    // 2. TRUE 390 MOBILE (isMobile, touch, DPR 2)
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const mPage = await mCtx.newPage();
    mPage.on('console', (m) => { if (m.type() === 'error') out.consoleErrors.push({ ctx: 'mobile390', text: m.text() }); });
    await mPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    await mPage.waitForTimeout(900);
    await mPage.screenshot({ path: path.join(SHOTS, '12-mobile-390-hero.png') });

    out.mobile390 = await mPage.evaluate(() => {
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
        totalInteractive: interactives.length,
        smallTapTargetsCount: small.length,
        smallTapTargets: small.slice(0, 12),
      };
    });

    for (const [sel, shot] of [
      ['#proof-core', '13-mobile-390-proof-core.png'],
      ['#protocol', '14-mobile-390-anatomy.png'],
      ['#beacon', '15-mobile-390-abyss.png'],
      ['#verify', '16-mobile-390-ledger.png'],
      ['#boundaries', '17-mobile-390-boundaries.png'],
    ]) {
      await mPage.evaluate((s) => document.querySelector(s)?.scrollIntoView({ behavior: 'instant' }), sel);
      await mPage.waitForTimeout(400);
      await mPage.screenshot({ path: path.join(SHOTS, shot) });
    }
    await mCtx.close();

    // 3. REDUCED MOTION CHECK (2000ms)
    const rmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const rmPage = await rmCtx.newPage();
    await rmPage.addInitScript(() => {
      window.__raf = 0;
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => { window.__raf++; return orig(cb); };
    });
    await rmPage.goto(BASE, { waitUntil: 'networkidle' });
    await rmPage.waitForTimeout(800);
    const r1 = await rmPage.evaluate(() => window.__raf);
    await rmPage.waitForTimeout(2000);
    const r2 = await rmPage.evaluate(() => window.__raf);
    out.reducedMotion = { rafDeltaOver2s: r2 - r1 };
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
