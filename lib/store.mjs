import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GENESIS_CHAIN_HASH, computeChainHash } from './quantum.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const RECEIPTS_FILE = path.join(DATA_DIR, 'receipts.json');
const COLLECTIVE_FILE = path.join(DATA_DIR, 'collective.json');
const TRACK_RECORD_FILE = path.join(DATA_DIR, 'track-record.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

export function normalizeTicker(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/^\$+/, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 20);
}

export const DEFAULT_CONFIG = {
  ticker: 'SAYYN',
  showTicker: false,
  ca: '',
  venue: 'Robinhood Chain',
  chainId: 4663,
  testnetChainId: 46630,
  gasToken: 'ETH',
  explorerBase: 'https://robinhoodchain.blockscout.com',
  testnetExplorerBase: 'https://explorer.testnet.chain.robinhood.com',
  testnetFaucetUrl: 'https://faucet.testnet.chain.robinhood.com/',
  tradeUrl: '',
  socials: {
    x: '',
    github: '',
    telegram: '',
  },
  siteMode: 'LIVE', // LIVE | MAINTENANCE | DEVELOPMENT
  siteMessage: 'The gallery chamber is calibrating. Public collapse opens shortly.',
  contracts: {
    mainnetAnchor: '',
    mainnetBeacon: '',
  },
  testnetContracts: {
    collapseAnchor: '',
    collectiveVault: '',
    leaderboardRegistry: '',
  },
  updatedAt: new Date().toISOString(),
  changelog: [
    {
      date: '2026-12-11',
      change: 'SAYYN Museum Edition · Signs Feed, ML-DSA-65 Seal, Public Track Record, Mainnet 4663 + Testnet 46630',
      reason: 'Launch baseline',
    },
  ],
};

function readJson(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch {}
  return structuredClone(fallback);
}

function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function loadConfig() {
  const cfg = readJson(CONFIG_FILE, DEFAULT_CONFIG);
  const hasTickerField = Object.prototype.hasOwnProperty.call(cfg, 'ticker');
  return {
    ...DEFAULT_CONFIG,
    ...cfg,
    ticker: hasTickerField ? normalizeTicker(cfg.ticker) : DEFAULT_CONFIG.ticker,
    showTicker: Boolean(cfg.showTicker),
    tradeUrl: cfg.tradeUrl ?? '',
    socials: { ...DEFAULT_CONFIG.socials, ...(cfg.socials || {}) },
    contracts: { ...DEFAULT_CONFIG.contracts, ...(cfg.contracts || {}) },
    testnetContracts: { ...DEFAULT_CONFIG.testnetContracts, ...(cfg.testnetContracts || {}) },
    changelog: Array.isArray(cfg.changelog) ? cfg.changelog : DEFAULT_CONFIG.changelog,
  };
}

export function saveConfig(nextCfg) {
  writeJson(CONFIG_FILE, nextCfg);
  return nextCfg;
}

export function loadReceipts() {
  const list = readJson(RECEIPTS_FILE, []);
  if (!Array.isArray(list) || list.length === 0) return [];

  const needsBackfill = list.some(
    (r) => !Number.isInteger(r?.seq) || !r?.prevReceiptHash || !r?.chainHash
  );
  if (!needsBackfill) return list;

  const asc = [...list].sort((a, b) => Number(a.seq || a.edition || 0) - Number(b.seq || b.edition || 0));
  let prevHash = GENESIS_CHAIN_HASH;
  const chainedAsc = asc.map((r, idx) => {
    const seq = Number.isInteger(r.seq) ? r.seq : Number(r.edition) || idx + 1;
    const prevReceiptHash = prevHash;
    const chainHash = computeChainHash({ seq, prevReceiptHash, receiptHash: r.receiptHash });
    prevHash = chainHash;
    return { ...r, seq, prevReceiptHash, chainHash };
  });

  const newestFirst = chainedAsc.reverse();
  writeJson(RECEIPTS_FILE, newestFirst);
  return newestFirst;
}

export function appendReceipt(receipt) {
  const list = loadReceipts();
  list.unshift(receipt);
  const trimmed = list.slice(0, 120);
  writeJson(RECEIPTS_FILE, trimmed);
  return receipt;
}

export function getLedgerSummary(list = loadReceipts()) {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const latest = list[0] || null;
  const collapsesToday = list.filter((r) => String(r.commitTs || '').startsWith(todayUtc)).length;
  const yesCount = list.filter((r) => r.verdict === 'YES').length;
  const noCount = list.filter((r) => r.verdict === 'NO').length;
  return {
    totalCollapses: list.length,
    collapsesToday,
    yesCount,
    noCount,
    genesisHash: GENESIS_CHAIN_HASH,
    head: latest
      ? {
          seq: latest.seq,
          id: latest.id,
          chainHash: latest.chainHash,
          receiptHash: latest.receiptHash,
          commitTs: latest.commitTs,
        }
      : {
          seq: 0,
          id: 'GENESIS',
          chainHash: GENESIS_CHAIN_HASH,
          receiptHash: GENESIS_CHAIN_HASH,
          commitTs: null,
        },
  };
}

const DAILY_MARKET_QUESTIONS = [
  'Will a new token commit land in BitGo hoodethTokens.ts before 00:00 UTC?',
  'Will Robinhood Chain Mainnet 4663 process a new verified token deployment today?',
  'Will an open hoodeth Pull Request merge into BitGoJS within the next 24 hours?',
  'Will a Chainlink price feed announcement for Robinhood Chain publish before tomorrow?',
  'Will daily custody activity on hoodethTokens.ts stay unchanged over the next epoch?',
];

export function getCollectiveState(isAnuLive) {
  const now = new Date();
  const utcDay = now.toISOString().slice(0, 10);
  const nextUtcMidnight = new Date(`${utcDay}T00:00:00.000Z`);
  nextUtcMidnight.setUTCDate(nextUtcMidnight.getUTCDate() + 1);

  const dayNum = Math.floor(now.getTime() / 86400000);
  const todayQuestion = DAILY_MARKET_QUESTIONS[dayNum % DAILY_MARKET_QUESTIONS.length];

  const store = readJson(COLLECTIVE_FILE, { epoch: utcDay, calls: [], history: [] });

  if (store.epoch !== utcDay) {
    store.epoch = utcDay;
    store.calls = [];
    writeJson(COLLECTIVE_FILE, store);
  }

  if (!Array.isArray(store.history) || store.history.length === 0) {
    const history = [];
    for (let i = 1; i <= 4; i++) {
      const d = new Date(now.getTime() - i * 86400000);
      const dayStr = d.toISOString().slice(0, 10);
      const q = DAILY_MARKET_QUESTIONS[(dayNum - i) % DAILY_MARKET_QUESTIONS.length];
      const seedHash = crypto.createHash('sha256').update(`sayyn-v3-collective-sim-${dayStr}`).digest();
      const rawUint16 = seedHash.readUInt16BE(0);
      const bit = rawUint16 & 1;
      history.push({
        epoch: dayStr,
        question: q,
        verdict: bit === 1 ? 'YES' : 'NO',
        rawUint16,
        rawHex: '0x' + rawUint16.toString(16).padStart(4, '0').toUpperCase(),
        bit,
        commitHash: '0x' + crypto.createHash('sha256').update(`${q}|${dayStr}|0`).digest('hex'),
        measuredAt: `${dayStr}T00:00:04.210Z`,
        simulated: true,
      });
    }
    store.history = history;
    writeJson(COLLECTIVE_FILE, store);
  }

  const calls = Array.isArray(store.calls) ? store.calls : [];
  const yesCalls = calls.filter((c) => c.side === 'YES').length;
  const noCalls = calls.filter((c) => c.side === 'NO').length;

  return {
    epoch: utcDay,
    question: todayQuestion,
    nextCollapseUtc: nextUtcMidnight.toISOString(),
    secondsRemaining: Math.max(0, Math.floor((nextUtcMidnight.getTime() - now.getTime()) / 1000)),
    rule: 'rawUint16 & 1 === 1 ? "YES" : "NO"',
    status: isAnuLive ? 'SCHEDULED' : 'SIMULATION',
    callerSummary: {
      totalCalls: calls.length,
      yesCalls,
      noCalls,
      recentCalls: calls.slice(0, 12),
    },
    history: store.history,
  };
}

export function submitCollectiveCall({ handle, side, address }) {
  const cleanSide = String(side || '').toUpperCase() === 'NO' ? 'NO' : 'YES';
  const cleanHandle = String(handle || '').trim().replace(/\s+/g, ' ').slice(0, 32) || 'anon-caller';
  const cleanAddr = /^0x[a-fA-F0-9]{40}$/.test(String(address || '').trim()) ? address.trim() : null;

  const now = new Date();
  const utcDay = now.toISOString().slice(0, 10);
  const store = readJson(COLLECTIVE_FILE, { epoch: utcDay, calls: [], history: [] });
  if (store.epoch !== utcDay) {
    store.epoch = utcDay;
    store.calls = [];
  }

  const entry = {
    id: `CALL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    epoch: utcDay,
    handle: cleanHandle,
    address: cleanAddr,
    side: cleanSide,
    calledAt: now.toISOString(),
  };

  store.calls = [entry, ...(Array.isArray(store.calls) ? store.calls : [])].slice(0, 120);
  writeJson(COLLECTIVE_FILE, store);
  return entry;
}

const SEED_TRACK_RECORDS = [
  {
    id: 'TR-HIST-001',
    receiptId: 'SYN-HIST-001',
    question: 'Did BitGo commit c53a53ae (CECHO-2732) deploy valid ERC-20 bytecode on Robinhood Chain 4663?',
    ticker: 'CECHO-2732',
    signId: 'BG-COMMIT-c53a53ae',
    evidenceUrl: 'https://github.com/BitGo/BitGoJS/commit/c53a53ae38b64afcfc438559aeb94bb5b959d551',
    oracleVerdict: 'YES',
    actualOutcome: 'YES',
    hit: true,
    resolvedAt: '2026-11-12T12:00:00.000Z',
    simulated: true,
    note: 'SIMULATION · BACKTEST against public BitGo commit history',
  },
  {
    id: 'TR-HIST-002',
    receiptId: 'SYN-HIST-002',
    question: 'Did BitGo commit 6a7f49b9 (CECHO-2426) receive a Chainlink feed within 48 hours of commit?',
    ticker: 'CECHO-2426',
    signId: 'BG-COMMIT-6a7f49b9',
    evidenceUrl: 'https://github.com/BitGo/BitGoJS/commit/6a7f49b9',
    oracleVerdict: 'NO',
    actualOutcome: 'NO',
    hit: true,
    resolvedAt: '2026-10-10T09:00:00.000Z',
    simulated: true,
    note: 'SIMULATION · BACKTEST against public BitGo commit history',
  },
  {
    id: 'TR-HIST-003',
    receiptId: 'SYN-HIST-003',
    question: 'Did PR #9844 (append Robinhood token names) add new ERC-20 custody contracts in the same diff?',
    ticker: 'PR-9844',
    signId: 'BG-COMMIT-9b7b5eaa',
    evidenceUrl: 'https://github.com/BitGo/BitGoJS/commit/9b7b5eaa',
    oracleVerdict: 'YES',
    actualOutcome: 'NO',
    hit: false,
    resolvedAt: '2026-09-30T10:00:00.000Z',
    simulated: true,
    note: 'SIMULATION · BACKTEST (PR #9844 renamed existing entries)',
  },
];

export function loadTrackRecords() {
  const list = readJson(TRACK_RECORD_FILE, null);
  if (Array.isArray(list) && list.length > 0) return list;
  writeJson(TRACK_RECORD_FILE, SEED_TRACK_RECORDS);
  return structuredClone(SEED_TRACK_RECORDS);
}

export function appendTrackRecordFromReceipt(receipt) {
  const list = loadTrackRecords();
  const entry = {
    id: `TR-${receipt.id}`,
    receiptId: receipt.id,
    question: receipt.question,
    ticker: receipt.signContext?.ticker || 'EVENT',
    signId: receipt.signContext?.id || null,
    evidenceUrl: receipt.signContext?.evidenceUrl || null,
    oracleVerdict: receipt.verdict,
    actualOutcome: 'PENDING',
    hit: null,
    resolvedAt: null,
    createdAt: receipt.commitTs,
    simulated: Boolean(receipt.simulated),
    note: receipt.simulated ? 'OPEN · SIMULATION RECEIPT' : 'OPEN · LIVE ANU RECEIPT',
  };
  list.unshift(entry);
  writeJson(TRACK_RECORD_FILE, list.slice(0, 120));
  return entry;
}

export function resolveTrackRecord({ id, actualOutcome, evidenceUrl }) {
  const list = loadTrackRecords();
  const idx = list.findIndex((x) => x.id === id || x.receiptId === id);
  if (idx === -1) return null;
  const cleanOutcome = String(actualOutcome || '').toUpperCase() === 'NO' ? 'NO' : 'YES';
  list[idx].actualOutcome = cleanOutcome;
  list[idx].hit = list[idx].oracleVerdict === cleanOutcome;
  list[idx].resolvedAt = new Date().toISOString();
  if (evidenceUrl) list[idx].evidenceUrl = String(evidenceUrl).trim().slice(0, 300);
  list[idx].note = 'RESOLVED · ADMIN VERIFIED';
  writeJson(TRACK_RECORD_FILE, list);
  return list[idx];
}

export function getTrackRecordSummary() {
  const records = loadTrackRecords();
  const resolved = records.filter((r) => r.actualOutcome === 'YES' || r.actualOutcome === 'NO');
  const hits = resolved.filter((r) => r.hit === true).length;
  const misses = resolved.filter((r) => r.hit === false).length;
  const pending = records.filter((r) => r.actualOutcome === 'PENDING').length;
  const accuracyPct = resolved.length > 0 ? Math.round((hits / resolved.length) * 100) : null;

  return {
    checkedAt: new Date().toISOString(),
    stats: {
      total: records.length,
      resolved: resolved.length,
      pending,
      hits,
      misses,
      accuracyPct,
    },
    records: records.slice(0, 24),
  };
}

export function getLeaderboardPayload(isAnuLive) {
  const track = getTrackRecordSummary();
  const collective = getCollectiveState(isAnuLive);
  const store = readJson(COLLECTIVE_FILE, { epoch: collective.epoch, calls: [] });
  const liveCalls = Array.isArray(store.calls) ? store.calls : collective.callerSummary.recentCalls || [];

  const byHandle = new Map();
  for (const c of liveCalls) {
    const key = c.handle;
    if (!byHandle.has(key)) {
      byHandle.set(key, {
        rank: 0,
        caller: key,
        role: c.address ? `${c.address.slice(0, 6)}...${c.address.slice(-4)}` : 'Public caller',
        latestSide: c.side,
        calls: 0,
        hits: 0,
        resolved: 0,
        winRatePct: null,
        status: 'PUBLIC CALLER · RECORDED',
      });
    }
    byHandle.get(key).calls += 1;
  }

  const simulatedCallers = [
    {
      rank: 0,
      caller: '0x7a1c...9e02',
      role: 'SIMULATION · Sample caller',
      latestSide: 'YES',
      calls: 4,
      hits: 3,
      resolved: 4,
      winRatePct: 75,
      status: 'SIMULATION',
    },
    {
      rank: 0,
      caller: '0x3b90...44d1',
      role: 'SIMULATION · Sample caller',
      latestSide: 'NO',
      calls: 4,
      hits: 2,
      resolved: 4,
      winRatePct: 50,
      status: 'SIMULATION',
    },
    {
      rank: 0,
      caller: '0x91f4...12aa',
      role: 'SIMULATION · Sample caller',
      latestSide: 'NO',
      calls: 3,
      hits: 1,
      resolved: 3,
      winRatePct: 33,
      status: 'SIMULATION',
    },
  ];

  const rows = [...byHandle.values(), ...simulatedCallers].map((r, i) => ({
    ...r,
    rank: i + 1,
  }));

  return {
    checkedAt: new Date().toISOString(),
    vacuumBenchmark: {
      name: isAnuLive ? 'ANU Quantum Vacuum' : 'Vacuum Benchmark (SIMULATION)',
      hits: track.stats.hits,
      resolved: track.stats.resolved,
      accuracyPct: track.stats.accuracyPct,
    },
    callers: rows,
  };
}
