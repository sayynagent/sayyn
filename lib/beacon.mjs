import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deriveFromUint16, isAnuConfigured, measureQuantumUint16 } from './quantum.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const BEACON_FILE = path.join(DATA_DIR, 'beacon.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const ANU_BUDGET_CONFIG = {
  monthlyLimit: 100,
  beaconReserveFloor: 25,
  beaconCadenceHours: 24,
  maxHistoryPulses: 30,
  failureRetryCooldownMs: 15 * 60 * 1000,
};

function currentUtcMonth(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

function currentUtcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function defaultStore(now = new Date()) {
  return {
    pulses: [],
    monthlyUsage: {
      month: currentUtcMonth(now),
      totalCalls: 0,
      collapseCalls: 0,
      beaconCalls: 0,
    },
    lastAttemptAt: null,
    lastError: null,
  };
}

function readBeaconStore() {
  const now = new Date();
  const curMonth = currentUtcMonth(now);
  let store = defaultStore(now);
  try {
    if (fs.existsSync(BEACON_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BEACON_FILE, 'utf8'));
      store = {
        ...store,
        ...parsed,
        pulses: Array.isArray(parsed?.pulses)
          ? parsed.pulses.filter((p) => p && p.simulated === false)
          : [],
        monthlyUsage: {
          ...store.monthlyUsage,
          ...(parsed?.monthlyUsage || {}),
        },
      };
    }
  } catch {
    store = defaultStore(now);
  }

  if (store.monthlyUsage.month !== curMonth) {
    store.monthlyUsage = {
      month: curMonth,
      totalCalls: 0,
      collapseCalls: 0,
      beaconCalls: 0,
    };
  }
  return store;
}

function writeBeaconStore(store) {
  const tmp = `${BEACON_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, BEACON_FILE);
}

export function recordAnuCall(kind = 'collapse') {
  try {
    const store = readBeaconStore();
    store.monthlyUsage.totalCalls += 1;
    if (kind === 'beacon') store.monthlyUsage.beaconCalls += 1;
    else store.monthlyUsage.collapseCalls += 1;
    writeBeaconStore(store);
    return store.monthlyUsage;
  } catch {
    return null;
  }
}

export function getQuotaStatus(store = readBeaconStore()) {
  const used = store.monthlyUsage.totalCalls;
  const remaining = Math.max(0, ANU_BUDGET_CONFIG.monthlyLimit - used);
  const beaconPaused = remaining <= ANU_BUDGET_CONFIG.beaconReserveFloor;
  return {
    month: store.monthlyUsage.month,
    monthlyLimit: ANU_BUDGET_CONFIG.monthlyLimit,
    used,
    remaining,
    collapseCalls: store.monthlyUsage.collapseCalls,
    beaconCalls: store.monthlyUsage.beaconCalls,
    beaconReserveFloor: ANU_BUDGET_CONFIG.beaconReserveFloor,
    beaconPaused,
  };
}

export function getBeaconSnapshot() {
  const store = readBeaconStore();
  const latest = store.pulses[0] || null;
  return {
    hasRealPulse: Boolean(latest),
    latest,
    count: store.pulses.length,
    quota: getQuotaStatus(store),
    lastError: store.lastError || null,
  };
}

function formatAgeLabel(ageSeconds) {
  if (ageSeconds < 60) return `${ageSeconds}s ago`;
  const mins = Math.floor(ageSeconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

let inFlightDraw = null;

async function ensureDailyBeaconPulse() {
  if (inFlightDraw) return inFlightDraw;

  inFlightDraw = (async () => {
    const now = new Date();
    const today = currentUtcDay(now);
    const store = readBeaconStore();

    if (!isAnuConfigured()) return store;

    const latest = store.pulses[0] || null;
    if (latest && latest.utcDay === today) return store;

    const quota = getQuotaStatus(store);
    if (quota.beaconPaused) return store;

    if (store.lastAttemptAt) {
      const elapsed = now.getTime() - new Date(store.lastAttemptAt).getTime();
      if (Number.isFinite(elapsed) && elapsed < ANU_BUDGET_CONFIG.failureRetryCooldownMs) {
        return store;
      }
    }

    store.lastAttemptAt = now.toISOString();
    const measured = await measureQuantumUint16();

    if (!measured.simulated && measured.mode === 'LIVE_ANU') {
      const derived = deriveFromUint16(measured.rawUint16);
      const pulse = {
        epoch: `DAY-${today}`,
        utcDay: today,
        rawUint16: derived.rawUint16,
        rawHex: derived.rawHex,
        bit: derived.bit,
        verdict: derived.verdict,
        measuredAt: measured.measuredAt,
        simulated: false,
        kind: 'daily-vacuum-beacon',
      };
      store.pulses = [pulse, ...store.pulses.filter((p) => p.utcDay !== today)].slice(
        0,
        ANU_BUDGET_CONFIG.maxHistoryPulses
      );
      store.monthlyUsage.totalCalls += 1;
      store.monthlyUsage.beaconCalls += 1;
      store.lastError = null;
      writeBeaconStore(store);
      return store;
    }

    store.lastError = measured.sourceNote || 'ANU upstream request failed';
    writeBeaconStore(store);
    return store;
  })().finally(() => {
    inFlightDraw = null;
  });

  return inFlightDraw;
}

export async function getRealBeaconPayload(cfg, totalRecordedCollapses) {
  const store = await ensureDailyBeaconPulse();
  const now = new Date();
  const today = currentUtcDay(now);
  const quota = getQuotaStatus(store);
  const latest = store.pulses[0] || null;

  if (latest) {
    const ageSeconds = Math.max(0, Math.floor((now.getTime() - new Date(latest.measuredAt).getTime()) / 1000));
    const isToday = latest.utcDay === today;
    const stale = !isToday;

    let sourceLabel = `LIVE_ANU · ANU Quantum Numbers v1 (Canberra) · 1 real vacuum pulse/day (latest drawn ${formatAgeLabel(ageSeconds)})`;
    if (stale && quota.beaconPaused) {
      sourceLabel = `LIVE_ANU (CACHED · ${formatAgeLabel(ageSeconds)}) · Daily beacon draw paused to reserve remaining ANU monthly quota for collapses.`;
    } else if (stale && store.lastError) {
      sourceLabel = `LIVE_ANU (CACHED · ${formatAgeLabel(ageSeconds)}) · Serving last real ANU pulse while today's draw retries.`;
    }

    return {
      checkedAt: now.toISOString(),
      chainId: cfg.chainId,
      venue: cfg.venue,
      status: 'LIVE_ANU',
      cadence: 'daily',
      cadenceHours: ANU_BUDGET_CONFIG.beaconCadenceHours,
      cadenceDescription: 'One true ANU quantum vacuum pulse per UTC day (max 1 draw/day)',
      sourceLabel,
      latestMeasuredAt: latest.measuredAt,
      ageSeconds,
      stale,
      quota,
      contractAddress: cfg.contracts?.mainnetBeacon || null,
      totalRecordedCollapses,
      pulses: store.pulses.map(({ utcDay, ...rest }) => rest),
    };
  }

  const reason = !isAnuConfigured()
    ? 'SIMULATION · No real ANU beacon pulse recorded yet (ANU_API_KEY not configured on this instance).'
    : quota.beaconPaused
      ? 'SIMULATION · No real ANU beacon pulse recorded yet (monthly ANU quota reserved for collapses).'
      : `SIMULATION · Waiting for first real ANU vacuum draw (${store.lastError || 'upstream unavailable'}).`;

  return {
    checkedAt: now.toISOString(),
    chainId: cfg.chainId,
    venue: cfg.venue,
    status: 'SIMULATION',
    cadence: 'daily',
    cadenceHours: ANU_BUDGET_CONFIG.beaconCadenceHours,
    cadenceDescription: 'One true ANU quantum vacuum pulse per UTC day (max 1 draw/day)',
    sourceLabel: reason,
    latestMeasuredAt: null,
    ageSeconds: null,
    stale: false,
    quota,
    contractAddress: cfg.contracts?.mainnetBeacon || null,
    totalRecordedCollapses,
    pulses: [],
  };
}
