import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ANU_BUDGET_CONFIG,
  getBeaconSnapshot,
  getRealBeaconPayload,
  recordAnuCall,
} from './lib/beacon.mjs';
import { batchGetCode, getNetworkSnapshot } from './lib/network.mjs';
import {
  DERIVATION_RULE,
  GENESIS_CHAIN_HASH,
  computeChainHash,
  computeCommitHash,
  computeReceiptHash,
  deriveFromUint16,
  getSignerKeys,
  isAnuConfigured,
  measureQuantumUint16,
  signReceiptHash,
  verifyReceiptChain,
  verifyReceiptObject,
} from './lib/quantum.mjs';
import { getSignsPayload } from './lib/signs.mjs';
import {
  appendReceipt,
  appendTrackRecordFromReceipt,
  getCollectiveState,
  getLeaderboardPayload,
  getLedgerSummary,
  getTrackRecordSummary,
  loadConfig,
  loadReceipts,
  normalizeTicker,
  resolveTrackRecord,
  saveConfig,
  submitCollectiveCall,
} from './lib/store.mjs';
import { generateWitnessNote, isWitnessConfigured } from './lib/witness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (k && !(k in process.env)) process.env[k] = v;
  }
}

const PORT = Number(process.env.PORT || 3847);
const HOST = process.env.HOST || '127.0.0.1';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'sayyn-admin-change-me';
const DIST_DIR = path.join(__dirname, 'dist');
const PUBLIC_DIR = path.join(__dirname, 'public');
const EVM_CA_REGEX = /^0x[a-fA-F0-9]{40}$/;

const sessions = new Map();
const collapseRate = new Map();
const refreshRate = new Map();

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'local';
}

function isRateLimited(map, ip, maxReq = 20, windowMs = 60_000) {
  const now = Date.now();
  const list = (map.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= maxReq) return true;
  list.push(now);
  map.set(ip, list);
  return false;
}

function parseCookies(req) {
  const out = {};
  const hdr = req.headers.cookie || '';
  for (const part of hdr.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function isAuthed(req) {
  const sid = parseCookies(req).sayyn_sid;
  if (!sid) return false;
  const exp = sessions.get(sid);
  if (!exp || exp < Date.now()) {
    sessions.delete(sid);
    return false;
  }
  return true;
}

function readBody(req, maxBytes = 32_768) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let len = 0;
    req.on('data', (c) => {
      len += c.length;
      if (len > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(res, status, html, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(html);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

function serveStaticFile(res, filePath, noCache = false) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  const cache = noCache
    ? 'no-store, must-revalidate'
    : ext === '.html'
      ? 'no-cache'
      : 'public, max-age=31536000, immutable';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function isTickerVisible(cfg) {
  const clean = normalizeTicker(cfg?.ticker);
  return Boolean(cfg?.showTicker) && Boolean(clean);
}

function displayTicker(cfgOrRaw, showTicker = true) {
  if (cfgOrRaw && typeof cfgOrRaw === 'object') {
    const clean = normalizeTicker(cfgOrRaw.ticker);
    return cfgOrRaw.showTicker && clean ? `$${clean}` : 'Revealed at launch';
  }
  const clean = normalizeTicker(cfgOrRaw);
  return showTicker && clean ? `$${clean}` : 'Revealed at launch';
}

function buildPublicConfig(cfg) {
  const visible = isTickerVisible(cfg);
  const rawTicker = normalizeTicker(cfg.ticker);
  const keys = getSignerKeys();
  return {
    showTicker: Boolean(cfg.showTicker),
    ticker: visible ? rawTicker : '',
    tickerDisplay: displayTicker(cfg),
    ca: cfg.ca,
    caLive: Boolean(cfg.ca && cfg.ca.trim()),
    venue: cfg.venue,
    chainId: cfg.chainId,
    testnetChainId: cfg.testnetChainId || 46630,
    gasToken: cfg.gasToken,
    explorerBase: cfg.explorerBase,
    testnetExplorerBase: cfg.testnetExplorerBase,
    testnetFaucetUrl: cfg.testnetFaucetUrl,
    tradeUrl: cfg.tradeUrl || '',
    socials: cfg.socials,
    siteMode: cfg.siteMode,
    siteMessage: cfg.siteMessage,
    contracts: cfg.contracts,
    testnetContracts: cfg.testnetContracts,
    derivationRule: DERIVATION_RULE,
    genesisHash: GENESIS_CHAIN_HASH,
    entropyStatus: isAnuConfigured() ? 'LIVE_ANU' : 'SIMULATION',
    witnessStatus: isWitnessConfigured() ? 'LIVE' : 'STANDBY',
    envReadiness: {
      anuConfigured: isAnuConfigured(),
      witnessConfigured: isWitnessConfigured(),
      strictAnu: String(process.env.STRICT_ANU || '').toLowerCase() === 'true',
      strictWitness: String(process.env.STRICT_WITNESS || '').toLowerCase() === 'true',
      customSigningSecret: Boolean(process.env.RECEIPT_SIGNING_SECRET && !String(process.env.RECEIPT_SIGNING_SECRET).includes('change-me')),
      customAdminPassword: Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD !== 'sayyn-admin-change-me'),
    },
    signerPublicKey: keys.publicKeyHex,
    pqAlgorithm: 'ML-DSA-65 (FIPS 204)',
    pqPublicKeyPrefix: keys.pqPublicKeyHex.slice(0, 34),
    pqPubKeyBytes: keys.pqPubKeyBytes,
    updatedAt: cfg.updatedAt,
    changelog: cfg.changelog,
  };
}

function sanitizeSignContext(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim().slice(0, 48);
  const title = String(raw.title || '').trim().slice(0, 180);
  const ticker = String(raw.ticker || '').trim().slice(0, 24);
  const kindLabel = String(raw.kindLabel || '').trim().slice(0, 48);
  const evidenceUrl = /^https:\/\//i.test(String(raw.evidenceUrl || '').trim())
    ? String(raw.evidenceUrl).trim().slice(0, 260)
    : '';
  if (!id && !title) return null;
  return { id, title, ticker, kindLabel, evidenceUrl };
}

async function executeCollapse({ question, address, signContext = null, cfg }) {
  const walletAddress =
    typeof address === 'string' && EVM_CA_REGEX.test(address.trim())
      ? address.trim()
      : '0x0000000000000000000000000000000000000000';
  const cleanSign = sanitizeSignContext(signContext);

  const nonce = crypto.randomBytes(8).toString('hex');
  const commitTs = new Date().toISOString();
  const commitHash = computeCommitHash({
    question,
    address: walletAddress,
    nonce,
    signId: cleanSign?.id || '',
  });

  const measured = await measureQuantumUint16();
  if (!measured.simulated && measured.mode === 'LIVE_ANU') {
    recordAnuCall('collapse');
  }

  const derived = deriveFromUint16(measured.rawUint16);

  const receiptHash = computeReceiptHash({
    commitHash,
    rawHex: derived.rawHex,
    verdict: derived.verdict,
    commitTs,
    measureTs: measured.measuredAt,
  });
  const sig = signReceiptHash(receiptHash);

  const existing = loadReceipts();
  const prev = existing[0] || null;
  const seq = prev ? Number(prev.seq || prev.edition || existing.length) + 1 : 1;
  const prevReceiptHash = prev?.chainHash || GENESIS_CHAIN_HASH;
  const chainHash = computeChainHash({ seq, prevReceiptHash, receiptHash });

  const witness = await generateWitnessNote({
    question,
    verdict: derived.verdict,
    rawHex: derived.rawHex,
    bit: derived.bit,
    signContext: cleanSign,
  });

  const receipt = {
    id: `SYN-${String(seq).padStart(4, '0')}`,
    seq,
    edition: seq,
    question,
    address: walletAddress,
    walletConnected: walletAddress !== '0x0000000000000000000000000000000000000000',
    signContext: cleanSign,
    nonce,
    commitHash,
    commitTs,
    requestedAt: measured.requestedAt,
    measureTs: measured.measuredAt,
    rawUint16: derived.rawUint16,
    rawHex: derived.rawHex,
    binary: derived.binary,
    bit: derived.bit,
    verdict: derived.verdict,
    rule: derived.rule,
    mode: measured.mode,
    simulated: measured.simulated,
    degradedReason: measured.degradedReason || null,
    sourceName: measured.sourceName,
    sourceNote: measured.sourceNote,
    receiptHash,
    prevReceiptHash,
    chainHash,
    genesisHash: GENESIS_CHAIN_HASH,
    signature: sig.signature,
    signerPublicKey: sig.signerPublicKey,
    signatureAlg: sig.algorithm,
    pqSignature: sig.pqSignature,
    pqFingerprint: sig.pqFingerprint,
    pqPublicKey: sig.pqPublicKey,
    pqAlgorithm: sig.pqAlgorithm,
    pqSigBytes: sig.pqSigBytes,
    pqPubKeyBytes: sig.pqPubKeyBytes,
    anchorStatus: cfg.testnetContracts?.collapseAnchor ? 'TESTNET_ANCHORED' : 'PENDING_DEPLOY',
    anchorChainId: cfg.chainId,
    testnetAnchorChainId: cfg.testnetChainId || 46630,
    witness,
  };

  appendReceipt(receipt);
  if (cleanSign || /(bitgo|chainlink|robinhood|listing|hoodeth|token|deploy|feed)/i.test(question)) {
    appendTrackRecordFromReceipt(receipt);
  }
  return receipt;
}

async function getBeaconPayload(cfg) {
  const receipts = loadReceipts();
  return getRealBeaconPayload(cfg, receipts.length);
}

const MCP_TOOLS = [
  {
    name: 'sayyn_collapse',
    description:
      'Execute a commit-before-measure quantum YES/NO collapse for Robinhood Chain event questions or agent tie-breaks. Returns verdict, rawUint16, hash-chained receipt, Ed25519 signature, and ML-DSA-65 post-quantum seal.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', minLength: 3, maxLength: 220, description: 'Yes/no question to commit and collapse.' },
        agentId: { type: 'string', description: 'Optional caller identifier or EVM address.' },
        signId: { type: 'string', description: 'Optional Robinhood Chain sign ID to bind into commitHash.' },
      },
      required: ['question'],
    },
  },
  {
    name: 'sayyn_verify_receipt',
    description:
      'Independently verify commitHash, LSB bit derivation, SHA-256 chain link, Ed25519 signature, and ML-DSA-65 post-quantum signature for a SAYYN Collapse Receipt.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Receipt ID to look up (e.g. SYN-0001).' },
        receipt: { type: 'object', description: 'Full Collapse Receipt JSON object to verify.' },
      },
    },
  },
  {
    name: 'sayyn_latest_beacon',
    description: 'Read the latest daily ANU quantum vacuum beacon pulse and remaining monthly ANU quota.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sayyn_verify_chain',
    description: 'Verify the full SHA-256 hash-chained Collapse Receipt ledger from genesis to head.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sayyn_signs',
    description:
      'Read cached live public records from Robinhood Chain (BitGo hoodethTokens.ts commits, PRs, and Mainnet 4663 eth_getCode verification). Public records only, never predictions.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sayyn_track_record',
    description: 'Read the public open-book resolution track record for event collapses.',
    inputSchema: { type: 'object', properties: {} },
  },
];

async function handleMcpJsonRpc(rpc, { cfg, ip }) {
  const id = rpc?.id ?? null;
  const method = String(rpc?.method || '');

  if (method === 'notifications/initialized') return { status: 202, body: null };

  if (method === 'initialize') {
    return {
      status: 200,
      body: {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'sayyn-oracle-mcp', version: '3.1.0' },
        },
      },
    };
  }

  if (method === 'ping') return { status: 200, body: { jsonrpc: '2.0', id, result: {} } };
  if (method === 'tools/list') return { status: 200, body: { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } } };

  if (method === 'tools/call') {
    const name = String(rpc?.params?.name || '');
    const args = rpc?.params?.arguments && typeof rpc.params.arguments === 'object' ? rpc.params.arguments : {};

    if (name === 'sayyn_collapse') {
      if (isRateLimited(collapseRate, ip, 20)) {
        return {
          status: 429,
          body: { jsonrpc: '2.0', id, error: { code: -32005, message: 'Rate limit exceeded (20 collapses per minute per IP).' } },
        };
      }
      const q = String(args.question || '').trim().replace(/\s+/g, ' ');
      if (q.length < 3 || q.length > 220) {
        return {
          status: 200,
          body: { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'Question must be between 3 and 220 characters.' }] } },
        };
      }
      const addr = typeof args.agentId === 'string' && EVM_CA_REGEX.test(args.agentId.trim()) ? args.agentId.trim() : undefined;
      const signCtx = args.signId ? { id: String(args.signId) } : null;
      const r = await executeCollapse({ question: q, address: addr, signContext: signCtx, cfg });
      const payload = {
        id: r.id,
        seq: r.seq,
        question: r.question,
        verdict: r.verdict,
        rawUint16: r.rawUint16,
        rawHex: r.rawHex,
        bit: r.bit,
        commitHash: r.commitHash,
        commitTs: r.commitTs,
        measureTs: r.measureTs,
        prevReceiptHash: r.prevReceiptHash,
        chainHash: r.chainHash,
        receiptHash: r.receiptHash,
        signature: r.signature,
        signerPublicKey: r.signerPublicKey,
        pqAlgorithm: r.pqAlgorithm,
        pqFingerprint: r.pqFingerprint,
        simulated: r.simulated,
        mode: r.mode,
        witness: r.witness,
      };
      return {
        status: 200,
        body: { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], structuredContent: payload } },
      };
    }

    if (name === 'sayyn_verify_receipt') {
      let target = args.receipt || null;
      if (!target && args.id) {
        const receipts = loadReceipts();
        target = receipts.find((x) => String(x.id).toUpperCase() === String(args.id).trim().toUpperCase()) || null;
      }
      if (!target) {
        return {
          status: 200,
          body: { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'Receipt not found. Provide a valid receipt id or full receipt object.' }] } },
        };
      }
      const verification = verifyReceiptObject(target);
      const payload = { id: target.id || null, seq: target.seq || null, ...verification };
      return {
        status: 200,
        body: { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], structuredContent: payload } },
      };
    }

    if (name === 'sayyn_latest_beacon') {
      const beacon = await getBeaconPayload(cfg);
      return {
        status: 200,
        body: { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(beacon, null, 2) }], structuredContent: beacon } },
      };
    }

    if (name === 'sayyn_verify_chain') {
      const chain = verifyReceiptChain(loadReceipts());
      return {
        status: 200,
        body: { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(chain, null, 2) }], structuredContent: chain } },
      };
    }

    if (name === 'sayyn_signs') {
      const signs = await getSignsPayload();
      const compact = {
        checkedAt: signs.checkedAt,
        status: signs.status,
        framing: signs.framing,
        counts: signs.counts,
        sources: signs.sources,
        signs: signs.signs.slice(0, 8),
      };
      return {
        status: 200,
        body: { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(compact, null, 2) }], structuredContent: compact } },
      };
    }

    if (name === 'sayyn_track_record') {
      const track = getTrackRecordSummary();
      return {
        status: 200,
        body: { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(track, null, 2) }], structuredContent: track } },
      };
    }

    return { status: 200, body: { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown MCP tool: ${name}` } } };
  }

  return { status: 200, body: { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } } };
}

async function buildProofPayload(cfg) {
  const receipts = loadReceipts();
  const chainCheck = verifyReceiptChain(receipts);
  const anuLive = isAnuConfigured();
  const beaconSnap = getBeaconSnapshot();
  const netSnap = await getNetworkSnapshot();
  const signsSnap = await getSignsPayload();
  const caLive = Boolean(cfg.ca);
  const testnetLive = Boolean(
    cfg.testnetContracts?.collapseAnchor ||
      cfg.testnetContracts?.collectiveVault ||
      cfg.testnetContracts?.leaderboardRegistry
  );
  const keys = getSignerKeys();

  const claims = [
    {
      claim: 'Commit -> Measure -> Derive -> Dual-Seal Collapse Engine',
      status: 'LIVE',
      evidence: `POST /api/collapse · ${receipts.length} collapse(s) recorded locally · rule: ${DERIVATION_RULE}`,
      limit: 'When ANU key is unset, runs local CSPRNG explicitly labeled SIMULATION on every receipt.',
    },
    {
      claim: 'Post-Quantum Cryptographic Seal (ML-DSA-65 FIPS 204 + Ed25519)',
      status: 'LIVE',
      evidence: `Every receipt carries both Ed25519 (${keys.publicKeyHex.slice(0, 16)}...) and ML-DSA-65 (${keys.pqPubKeyBytes}B pubkey, 3309B signature).`,
      limit: 'Server-held signing key until on-chain contract verification is deployed.',
    },
    {
      claim: 'Robinhood Chain Signs Feed (BitGo hoodethTokens.ts + Mainnet 4663 eth_getCode)',
      status: signsSnap.status === 'LIVE' ? 'LIVE' : 'CACHED',
      evidence: `${signsSnap.counts?.totalSigns || 0} signs cached (15m cadence) · ${signsSnap.counts?.registryTokensTotal || 0} tokens parsed · Mainnet 4663 RPC ${netSnap.mainnet?.status || 'UNKNOWN'} (block ${netSnap.mainnet?.blockNumber ?? 'pending'})`,
      limit: 'A sign is a public record, not a prediction. Chainlink feed and app listing watchers are PLANNED.',
    },
    {
      claim: 'ANU Quantum Numbers (Vacuum Fluctuation QRNG)',
      status: anuLive ? 'LIVE' : 'SIMULATION',
      evidence: anuLive
        ? 'Connected to api.quantumnumbers.anu.edu.au (commercial v1 endpoint).'
        : 'ANU_API_KEY not configured on this instance; receipts carry explicit SIMULATION label.',
      limit: 'Depends on ANU Canberra hardware API availability; degrades transparently if unreachable.',
    },
    {
      claim: 'Hash-Chained Collapse Ledger (SHA-256 Genesis Chain)',
      status: 'LIVE',
      evidence: `Head #${chainCheck.headSeq} (${chainCheck.checkedCount}/${chainCheck.totalCount} links verified)`,
      limit: 'Server attestation live today; permanent on-chain anchoring is staged for Testnet 46630 first.',
    },
    {
      claim: 'Agent-Native MCP Endpoint (POST /mcp)',
      status: 'LIVE',
      evidence: 'Streamable HTTP JSON-RPC 2.0 at /mcp plus standalone stdio runner exposing 6 tools.',
      limit: 'Shares the 20 req/min rate limit and monthly ANU quota with web collapses.',
    },
    {
      claim: 'The Witness (Post-Collapse Commentary)',
      status: isWitnessConfigured() ? 'LIVE' : 'STANDBY',
      evidence: isWitnessConfigured()
        ? 'Private interpreter connected server-side.'
        : 'Deterministic standby inscription active until private interpreter endpoint is attached.',
      limit: 'Commentary only. Cannot read before measurement and cannot alter the quantum YES/NO verdict.',
    },
    {
      claim: `Robinhood Chain Testnet (Chain ID ${cfg.testnetChainId || 46630}) Staging Contracts`,
      status: testnetLive ? 'LIVE' : 'PLANNED',
      evidence: testnetLive
        ? `Testnet contracts registered on Chain ${cfg.testnetChainId || 46630}.`
        : 'Collapse Anchor, Daily Collective Vault, and Leaderboard Registry stage on Testnet 46630 first before Mainnet 4663 migration.',
      limit: 'Testnet RPC availability depends on upstream testnet nodes; audited mainnet deploy follows testnet verification.',
    },
    {
      claim: 'Public Daily Quantum Entropy Beacon (GET /api/beacon)',
      status: beaconSnap.hasRealPulse ? 'LIVE' : anuLive ? 'SCHEDULED' : 'SIMULATION',
      evidence: beaconSnap.hasRealPulse
        ? `GET /api/beacon serves real daily ANU vacuum pulse(s) cached in data/beacon.json (latest: ${beaconSnap.latest.epoch}, ${beaconSnap.latest.rawHex}).`
        : 'Waiting for first real daily ANU vacuum draw (max 1 pulse per UTC day); zero fabricated pulses served.',
      limit: `Max 1 true ANU pulse per UTC day (sharing the ${ANU_BUDGET_CONFIG.monthlyLimit} req/month ANU budget with collapses).`,
    },
    {
      claim: isTickerVisible(cfg) ? `${displayTicker(cfg)} Token Launch (${cfg.venue} 4663)` : `Token Launch (${cfg.venue} 4663)`,
      status: caLive ? 'LIVE' : 'PLANNED',
      evidence: caLive
        ? `Official CA ${cfg.ca} · ${cfg.venue} Mainnet 4663`
        : 'CA empty pre-launch. Official address is published only on this site, /contracts, and /proof.',
      limit: 'Token utility is PLANNED and never alters quantum collapse outcomes.',
    },
  ];

  const liveCount = claims.filter((c) => c.status === 'LIVE').length;
  return {
    site: 'https://sayyn.xyz',
    checkedAt: new Date().toISOString(),
    chainId: cfg.chainId,
    testnetChainId: cfg.testnetChainId || 46630,
    venue: cfg.venue,
    gasToken: cfg.gasToken,
    showTicker: Boolean(cfg.showTicker),
    ticker: displayTicker(cfg),
    ca: cfg.ca || null,
    genesisHash: GENESIS_CHAIN_HASH,
    chainHeadSeq: chainCheck.headSeq,
    chainIntact: chainCheck.ok,
    liveCount,
    totalCount: claims.length,
    derivationRule: DERIVATION_RULE,
    signerPublicKey: keys.publicKeyHex,
    pqAlgorithm: 'ML-DSA-65 (FIPS 204)',
    pqPubKeyBytes: keys.pqPubKeyBytes,
    claims,
    changelog: cfg.changelog,
  };
}

// Unified Daylight White-Cube Gallery Subpage CSS (#F4F2EC / #FAF8F3 / #12110F / #9E772E)
const SHARED_SUBPAGE_CSS = `
  :root{--bg:#F4F2EC;--panel:#FAF8F3;--subtle:#ECE8DD;--ink:#12110F;--muted:#585247;--line:rgba(18,17,15,.13);--line-strong:rgba(18,17,15,.26);--gold:#9E772E;--bronze:#7C5C2A;--ok:#1E6143;--err:#A8382B;}
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:var(--bg);color:var(--ink);font:400 15.5px/1.65 system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
  main{max-width:1040px;margin:0 auto;padding:28px 24px 88px}
  header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;padding-bottom:18px;border-bottom:1px solid var(--line);margin-bottom:44px}
  .brand-link{display:inline-flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font:600 13px/1 ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase;min-height:44px}
  .brand-link img{display:block;border-radius:50%}
  header nav{display:flex;flex-wrap:wrap;gap:20px}
  header nav a{color:var(--muted);text-decoration:none;font:500 12px/1 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;min-height:44px;display:inline-flex;align-items:center;border-bottom:1px solid transparent}
  header nav a:hover,header nav a.active{color:var(--gold);border-bottom-color:var(--gold)}
  .kicker{font:500 11px/1 ui-monospace,monospace;letter-spacing:.16em;text-transform:uppercase;color:var(--gold)}
  h1{margin-top:12px;font:500 clamp(32px,5vw,56px)/1.02 Georgia,"Times New Roman",serif;letter-spacing:-.02em}
  h2{font:500 24px/1.2 Georgia,"Times New Roman",serif;letter-spacing:-.01em;margin-bottom:14px;color:var(--ink)}
  .sub,.lede{margin-top:14px;color:var(--muted);max-width:700px}
  .meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1px;background:var(--line);border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin:30px 0 40px}
  .meta div{background:var(--bg);padding:16px 18px}
  .meta span{display:block;font:500 10.5px/1.2 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
  .meta b{display:block;margin-top:6px;font:500 13px/1.4 ui-monospace,monospace;color:var(--ink);overflow-wrap:anywhere}
  table{width:100%;border-collapse:collapse;border-top:1px solid var(--line)}
  th,td{padding:16px 10px;border-bottom:1px solid var(--line);vertical-align:top;text-align:left}
  th{font:600 10.5px/1.2 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
  .ev{margin-top:6px;font:400 12.5px/1.5 ui-monospace,monospace;color:var(--ink);overflow-wrap:anywhere}
  .lim{margin-top:6px;font-size:13px;color:var(--muted)}
  .st{display:inline-block;padding:4px 9px;font:600 10.5px/1 ui-monospace,monospace;letter-spacing:.08em;border:1px solid var(--line)}
  .st-live{color:var(--ok);border-color:rgba(30,97,67,.42);background:rgba(30,97,67,.07)}
  .st-simulation,.st-standby,.st-scheduled,.st-cached{color:var(--bronze);border-color:rgba(158,119,46,.45);background:rgba(158,119,46,.08)}
  .st-planned,.st-unreachable{color:var(--muted);border-color:var(--line)}
  .anti{margin-top:36px;padding:20px 22px;border-left:2px solid var(--gold);background:var(--panel);font-size:14px;color:var(--muted)}
  .anti b{display:block;margin-bottom:6px;font:600 11px/1.2 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--gold)}
  .copy-btn{min-height:44px;padding:0 16px;border:1px solid var(--line-strong);background:var(--panel);color:var(--ink);font:500 11.5px/1 ui-monospace,monospace;cursor:pointer}
  .copy-btn:hover:not(:disabled){border-color:var(--gold);color:var(--gold)}
  .copy-btn:disabled{opacity:.45;cursor:not-allowed}
  section{padding:34px 0;border-bottom:1px solid var(--line)}
  pre{margin-top:14px;padding:16px 18px;background:var(--subtle);color:var(--ink);font:400 12.5px/1.65 ui-monospace,monospace;overflow-x:auto;border:1px solid var(--line)}
  code{font-family:ui-monospace,monospace;font-size:.9em;color:var(--bronze)}
  .toc{display:flex;flex-wrap:wrap;gap:10px;margin:28px 0 36px;padding:16px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .toc a{font:500 12px/1 ui-monospace,monospace;color:var(--ink);text-decoration:none;padding:12px 14px;min-height:44px;display:inline-flex;align-items:center;border:1px solid var(--line);background:var(--panel)}
  .toc a:hover{border-color:var(--gold);color:var(--gold)}
  a{color:var(--bronze)}
  @media(max-width:600px){main{padding:20px 16px 64px}td,th{padding:12px 6px}}
`;

function renderSubHeader(active) {
  return `
  <header>
    <a class="brand-link" href="/">
      <img src="/brand/sayyn-logo-28.png" alt="SAYYN" width="28" height="28">
      <span>SAYYN</span>
    </a>
    <nav aria-label="Protocol routes">
      <a href="/contracts"${active === 'contracts' ? ' class="active"' : ''}>Contracts</a>
      <a href="/proof"${active === 'proof' ? ' class="active"' : ''}>Proof</a>
      <a href="/docs"${active === 'docs' ? ' class="active"' : ''}>Docs</a>
      <a href="/proof.json">proof.json</a>
      <a href="/mcp">MCP</a>
    </nav>
  </header>`;
}

function renderProofHtml(proof) {
  const rows = proof.claims
    .map(
      (c) => `
      <tr>
        <td>
          <strong>${escHtml(c.claim)}</strong>
          <div class="ev">${escHtml(c.evidence)}</div>
          <div class="lim">Limit: ${escHtml(c.limit)}</div>
        </td>
        <td style="text-align:right;white-space:nowrap"><span class="st st-${c.status.toLowerCase()}">${escHtml(c.status)}</span></td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Proof · SAYYN</title>
<style>${SHARED_SUBPAGE_CSS}</style>
</head>
<body>
<main>
  ${renderSubHeader('proof')}
  <span class="kicker">STRUCTURAL HONESTY LEDGER</span>
  <h1>Proof &amp; Status Ledger</h1>
  <p class="sub">${proof.liveCount} of ${proof.totalCount} capabilities are live right now. Checked ${escHtml(proof.checkedAt)} UTC. Live, simulation, or planned: never blurred.</p>
  <div class="meta">
    <div><span>Mainnet Venue</span><b>${escHtml(proof.venue)} (${proof.chainId})</b></div>
    <div><span>Testnet Staging</span><b>Chain ${proof.testnetChainId} (Roadmap Proof)</b></div>
    <div><span>Official Ticker</span><b>${escHtml(proof.ticker)}</b></div>
    <div><span>Post-Quantum Seal</span><b>${escHtml(proof.pqAlgorithm)}</b></div>
  </div>
  <table>${rows}</table>
  <div class="anti">
    <b>Anti-Clone Verification Statement</b>
    Official token: ${escHtml(proof.ticker)} on ${escHtml(proof.venue)} (Chain ID ${proof.chainId}). If a contract address is not published on <a href="/contracts">/contracts</a> or sayyn.xyz, it is not us.
  </div>
</main>
</body>
</html>`;
}

async function renderContractsHtml(cfg) {
  const net = await getNetworkSnapshot();
  const mainnetRpc = net.mainnet?.rpcActive;
  const testnetRpc = net.testnet?.rpcActive;

  const mainnetAddrs = [cfg.ca, cfg.contracts?.mainnetAnchor, cfg.contracts?.mainnetBeacon].filter((a) =>
    EVM_CA_REGEX.test(String(a || ''))
  );
  const testnetAddrs = [
    cfg.testnetContracts?.collapseAnchor,
    cfg.testnetContracts?.collectiveVault,
    cfg.testnetContracts?.leaderboardRegistry,
  ].filter((a) => EVM_CA_REGEX.test(String(a || '')));

  const [mCode, tCode] = await Promise.all([
    mainnetRpc && mainnetAddrs.length ? batchGetCode(mainnetRpc, mainnetAddrs) : Promise.resolve({}),
    testnetRpc && testnetAddrs.length ? batchGetCode(testnetRpc, testnetAddrs) : Promise.resolve({}),
  ]);

  const rows = [
    {
      name: `Official Token (${displayTicker(cfg)})`,
      network: `Robinhood Chain Mainnet (${cfg.chainId})`,
      addr: cfg.ca || '',
      codeMap: mCode,
      explorer: cfg.explorerBase,
      purpose: 'Protocol token on Mainnet 4663. Never alters quantum collapse physics.',
      plannedNote: 'Published here at launch',
    },
    {
      name: 'Mainnet Collapse Anchor',
      network: `Robinhood Chain Mainnet (${cfg.chainId})`,
      addr: cfg.contracts?.mainnetAnchor || '',
      codeMap: mCode,
      explorer: cfg.explorerBase,
      purpose: 'Permanent mainnet root anchor after Testnet 46630 proof period.',
      plannedNote: 'Planned after testnet verification',
    },
    {
      name: 'Testnet Collapse & Receipt Anchor',
      network: `Robinhood Chain Testnet (${cfg.testnetChainId || 46630})`,
      addr: cfg.testnetContracts?.collapseAnchor || '',
      codeMap: tCode,
      explorer: cfg.testnetExplorerBase,
      purpose: 'On-chain commitHash + ML-DSA-65 / Ed25519 receipt root staging contract.',
      plannedNote: 'Testnet deploy queued (public roadmap proof)',
    },
    {
      name: 'Testnet Daily Collective Vault',
      network: `Robinhood Chain Testnet (${cfg.testnetChainId || 46630})`,
      addr: cfg.testnetContracts?.collectiveVault || '',
      codeMap: tCode,
      explorer: cfg.testnetExplorerBase,
      purpose: 'Collects daily YES/NO calls before 00:00 UTC vacuum collapse.',
      plannedNote: 'Testnet deploy queued (public roadmap proof)',
    },
    {
      name: 'Testnet Leaderboard Registry',
      network: `Robinhood Chain Testnet (${cfg.testnetChainId || 46630})`,
      addr: cfg.testnetContracts?.leaderboardRegistry || '',
      codeMap: tCode,
      explorer: cfg.testnetExplorerBase,
      purpose: 'Stores resolved Callers vs Vacuum accuracy epochs.',
      plannedNote: 'Testnet deploy queued (public roadmap proof)',
    },
  ];

  const rowsHtml = rows
    .map((r) => {
      const hasAddr = EVM_CA_REGEX.test(r.addr);
      const info = hasAddr ? r.codeMap[r.addr.toLowerCase()] : null;
      const status = hasAddr ? (r.network.includes('Testnet') ? 'TESTNET LIVE' : 'LIVE') : 'PLANNED';
      const statusCls = hasAddr ? 'live' : 'planned';
      const codeStr = hasAddr
        ? info && info.bytecodeBytes > 0
          ? `eth_getCode verified: ${info.bytecodeBytes} bytes`
          : 'Address configured (RPC bytecode pending)'
        : r.plannedNote;
      return `
      <tr>
        <td>
          <strong>${escHtml(r.name)}</strong>
          <div class="lim">${escHtml(r.purpose)}</div>
          <div class="ev">${hasAddr ? `<code>${escHtml(r.addr)}</code>` : escHtml(codeStr)}</div>
          ${hasAddr ? `<div class="lim">${escHtml(codeStr)} · <a target="_blank" rel="noopener" href="${escHtml(r.explorer)}/address/${escHtml(r.addr)}">Explorer</a></div>` : ''}
        </td>
        <td>${escHtml(r.network)}</td>
        <td><span class="st st-${statusCls}">${status}</span></td>
        <td style="text-align:right">
          <button type="button" class="copy-btn" ${hasAddr ? `data-copy="${escHtml(r.addr)}"` : 'disabled'}>${hasAddr ? 'Copy' : 'Pending'}</button>
        </td>
      </tr>`;
    })
    .join('');

  const changelogHtml = (cfg.changelog || [])
    .slice(0, 8)
    .map((c) => `<tr><td><code>${escHtml(c.date)}</code></td><td>${escHtml(c.change)}</td><td>${escHtml(c.reason)}</td></tr>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Contracts &amp; Networks · SAYYN</title>
<style>${SHARED_SUBPAGE_CSS}</style>
</head>
<body>
<main>
  ${renderSubHeader('contracts')}
  <span class="kicker">ANTI-CLONE REGISTRY · DUAL-NETWORK ROADMAP</span>
  <h1>Contracts &amp; Networks</h1>
  <p class="sub">Mainnet (Chain ${cfg.chainId}) serves live public signs, receipts, and the official token. New on-chain contracts stage on Robinhood Chain Testnet (Chain ${cfg.testnetChainId || 46630}) first as verifiable public roadmap proof.</p>

  <div class="meta">
    <div><span>Mainnet (${cfg.chainId}) RPC</span><b>${net.mainnet?.status === 'LIVE' ? `LIVE · Block #${net.mainnet.blockNumber}` : 'UNREACHABLE'}</b></div>
    <div><span>Testnet (${cfg.testnetChainId || 46630}) RPC</span><b>${net.testnet?.status === 'LIVE' ? `LIVE · Block #${net.testnet.blockNumber}` : 'UNREACHABLE (upstream)'}</b></div>
    <div><span>Official Ticker</span><b>${escHtml(displayTicker(cfg))}</b></div>
    <div><span>Testnet Faucet</span><b><a target="_blank" rel="noopener" href="${escHtml(cfg.testnetFaucetUrl || 'https://faucet.testnet.chain.robinhood.com/')}">faucet.testnet.chain.robinhood.com</a></b></div>
  </div>

  <section>
    <h2>Official Contract Registry</h2>
    <table>
      <thead><tr><th>Contract / Token</th><th>Network</th><th>Status</th><th style="text-align:right">Address</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </section>

  <div class="anti">
    <b>Anti-Clone Verification Statement</b>
    Official ticker: ${escHtml(displayTicker(cfg))} on ${escHtml(cfg.venue)} (Chain ID ${cfg.chainId}). If a contract address is not listed on this page or in the main chamber plinth on sayyn.xyz, it is not us. All third-party custody tokens in the Signs feed are verified by contract address and <code>eth_getCode</code> bytecode, never by token name alone.
  </div>

  <section>
    <h2>Public Configuration Changelog</h2>
    <table>
      <thead><tr><th>Date</th><th>Change</th><th>Reason</th></tr></thead>
      <tbody>${changelogHtml}</tbody>
    </table>
  </section>
</main>
<script>
  document.querySelectorAll('.copy-btn[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.getAttribute('data-copy'));
        const orig = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = orig; }, 1400);
      } catch {}
    });
  });
</script>
</body>
</html>`;
}

function renderDocsHtml(cfg) {
  const keys = getSignerKeys();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Docs · SAYYN Protocol Reference</title>
<style>${SHARED_SUBPAGE_CSS}</style>
</head>
<body>
<main>
  ${renderSubHeader('docs')}
  <span class="kicker">PROTOCOL SPECIFICATION · ${escHtml(cfg.venue.toUpperCase())} 4663 / 46630</span>
  <h1>SAYYN Documentation</h1>
  <p class="lede">Exact mechanics of THE COLLAPSE, live Robinhood Chain Signs polling, Dual Ed25519 + ML-DSA-65 cryptographic sealing, offline verification, Agent-Native MCP tools, and written limits.</p>

  <div class="toc">
    <a href="#protocol">01 · Commit-Measure-Seal</a>
    <a href="#signs">02 · Signs Feed</a>
    <a href="#verify">03 · Independent Verification</a>
    <a href="#api">04 · Public HTTP API</a>
    <a href="#mcp">05 · Agent-Native MCP</a>
    <a href="#limits">06 · Limits &amp; Networks</a>
  </div>

  <section id="protocol">
    <h2>01 · Commit, Measure, Derive, Chain &amp; Post-Quantum Seal</h2>
    <p><strong>1. Commit:</strong> Before requesting any quantum entropy, the chamber computes <code>commitHash = sha256(question + "|" + address + "|" + nonce [+ "|" + signId])</code> and records <code>commitTs</code>.</p>
    <p><strong>2. Measure:</strong> One fresh <code>uint16</code> measurement is ordered from ANU Quantum Numbers (Canberra homodyne vacuum-fluctuation detector, commercial v1 endpoint).</p>
    <p><strong>3. Derive:</strong> Deterministic rule <code>(rawUint16 &amp; 1) === 1 ? "YES" : "NO"</code>.</p>
    <p><strong>4. Hash-Chain &amp; Dual Seal:</strong> Links into SHA-256 chain from genesis <code>${escHtml(GENESIS_CHAIN_HASH.slice(0, 18))}...</code>, then seals <code>receiptHash</code> with both <strong>Ed25519</strong> and <strong>ML-DSA-65 (FIPS 204)</strong> (<code>${keys.pqPubKeyBytes}</code>B public key, <code>3309</code>B signature).</p>
    <div class="lim">Limit: When <code>ANU_API_KEY</code> is not configured on a local preview instance, receipts run local CSPRNG and explicitly carry the <strong>SIMULATION</strong> label on every surface.</div>
  </section>

  <section id="signs">
    <h2>02 · Robinhood Chain Signs Feed</h2>
    <p>Reads public commits and pull requests targeting BitGo's <code>hoodethTokens.ts</code> registry plus batched <code>eth_getCode</code> checks against Robinhood Chain Mainnet (4663) on a 15-minute server cache.</p>
    <div class="lim">Honest Framing: A sign is a public record, not a prediction. Public records only, never a buy or sell call.</div>
  </section>

  <section id="verify">
    <h2>03 · Re-Verify Any Receipt &amp; Chain Yourself</h2>
    <pre><code>// JavaScript (Node or Browser Console)
const rawUint16 = 0x8A3F;
const bit = rawUint16 &amp; 1;
const verdict = bit === 1 ? "YES" : "NO";
console.log({ rawUint16, bit, verdict });</code></pre>
    <pre><code># Python 3
raw_uint16 = 0x8A3F
bit = raw_uint16 &amp; 1
print("YES" if bit == 1 else "NO")</code></pre>
  </section>

  <section id="api">
    <h2>04 · Public HTTP Endpoints</h2>
    <table>
      <thead><tr><th>Endpoint</th><th>Method</th><th>Purpose</th></tr></thead>
      <tbody>
        <tr><td><code>/api/signs</code></td><td>GET</td><td>15m-cached live BitGo commits, PRs, parsed custody tokens, and coverage gap.</td></tr>
        <tr><td><code>/api/network</code></td><td>GET</td><td>Server-side Mainnet (4663) &amp; Testnet (46630) block &amp; health proxy (30s cache).</td></tr>
        <tr><td><code>/api/collapse</code></td><td>POST</td><td>Commit, measure, derive, chain, and dual-seal (Ed25519 + ML-DSA-65).</td></tr>
        <tr><td><code>/api/collective</code></td><td>GET</td><td>Today's 00:00 UTC event question, countdown, caller consensus, and archive.</td></tr>
        <tr><td><code>/api/collective/call</code></td><td>POST</td><td>Submit a public YES/NO call before the 00:00 UTC vacuum collapse.</td></tr>
        <tr><td><code>/api/track-record</code></td><td>GET</td><td>Open-book resolution ledger for event collapses.</td></tr>
        <tr><td><code>/api/leaderboard</code></td><td>GET</td><td>Callers vs Quantum Vacuum accuracy leaderboard.</td></tr>
        <tr><td><code>/api/beacon</code></td><td>GET</td><td>Daily ANU vacuum pulse (max 1/UTC day) and remaining ANU quota.</td></tr>
        <tr><td><code>/mcp</code></td><td>GET / POST</td><td>Streamable HTTP MCP server exposing 6 oracle &amp; signs tools.</td></tr>
      </tbody>
    </table>
  </section>

  <section id="mcp">
    <h2>05 · Agent-Native MCP (6 Tools)</h2>
    <pre><code>claude mcp add --transport http sayyn https://sayyn.xyz/mcp</code></pre>
    <table>
      <thead><tr><th>Tool</th><th>Arguments</th><th>Returns</th></tr></thead>
      <tbody>
        <tr><td><code>sayyn_collapse</code></td><td><code>question</code>, <code>agentId</code>, <code>signId</code></td><td>Verdict, rawUint16, commitHash, chainHash, Ed25519 + ML-DSA-65 seal.</td></tr>
        <tr><td><code>sayyn_verify_receipt</code></td><td><code>id</code> or <code>receipt</code></td><td>Boolean matrix across commit order, bit rule, hashes, Ed25519, ML-DSA-65.</td></tr>
        <tr><td><code>sayyn_signs</code></td><td>none</td><td>Cached BitGo custody commits, PRs, and Mainnet 4663 verified tokens.</td></tr>
        <tr><td><code>sayyn_track_record</code></td><td>none</td><td>Open-book event collapse resolution records and hit rate.</td></tr>
        <tr><td><code>sayyn_latest_beacon</code></td><td>none</td><td>Latest daily ANU vacuum pulse and remaining monthly ANU quota.</td></tr>
        <tr><td><code>sayyn_verify_chain</code></td><td>none</td><td>Full SHA-256 ledger integrity summary from genesis to head.</td></tr>
      </tbody>
    </table>
  </section>

  <section id="limits">
    <h2>06 · Written Limits &amp; Dual-Network Status</h2>
    <p><strong>Mainnet (4663):</strong> Live public RPC telemetry, BitGo custody registry verification, Collapse receipts, and official token (${escHtml(displayTicker(cfg))}).</p>
    <p><strong>Testnet (${cfg.testnetChainId || 46630}):</strong> New anchor, collective vault, and leaderboard contracts stage on Testnet first before mainnet migration. See <a href="/contracts">/contracts</a> for full anti-clone verification.</p>
  </section>
</main>
</body>
</html>`;
}

function renderMaintenanceHtml(cfg) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SAYYN · Maintenance</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{min-height:100vh;display:grid;place-items:center;background:#0B0A08;color:#F4EEE2;font:400 16px/1.6 system-ui,-apple-system,sans-serif;padding:24px}
  .card{max-width:520px;width:100%;border-top:1px solid #D4AF5A;padding-top:26px}
  .brand{display:flex;align-items:center;gap:10px;margin-bottom:20px}
  .k{font:500 11px/1 ui-monospace,monospace;letter-spacing:.16em;text-transform:uppercase;color:#D4AF5A}
  h1{margin-top:14px;font:500 38px/1.08 Georgia,"Times New Roman",serif;letter-spacing:-.02em}
  p{margin-top:14px;color:#B3A993}
  .foot{margin-top:28px;font:500 11px/1.4 ui-monospace,monospace;color:#B3A993;letter-spacing:.08em;text-transform:uppercase}
</style>
</head>
<body>
  <div class="card">
    <div class="brand">
      <img src="/brand/sayyn-logo-28.png" alt="SAYYN" width="28" height="28">
      <div class="k">SAYYN · ${escHtml(cfg.siteMode)}</div>
    </div>
    <h1>The chamber is sealed.</h1>
    <p>${escHtml(cfg.siteMessage || 'Calibrating measurement instruments. Public access opens shortly.')}</p>
    <div class="foot">sayyn.xyz · ${escHtml(cfg.venue)} (Chain ${cfg.chainId})</div>
  </div>
</body>
</html>`;
}

function renderAdminHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Admin v2.1 · SAYYN</title>
<style>
  :root{--bg:#0B0A08;--panel:#14120F;--subtle:#1A1713;--ink:#F4EEE2;--muted:#B3A993;--line:rgba(244,238,226,.14);--gold:#D4AF5A}
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:var(--bg);color:var(--ink);font:400 14.5px/1.5 system-ui,-apple-system,sans-serif;padding:32px 20px}
  main{max-width:640px;margin:0 auto}
  header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:28px}
  .brand{display:flex;align-items:center;gap:10px}
  h1{font:600 18px/1.2 ui-monospace,monospace;letter-spacing:.04em}
  fieldset{border:1px solid var(--line);padding:20px;margin-bottom:20px;background:var(--panel)}
  legend{padding:0 8px;font:600 11px/1 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--gold)}
  label{display:block;margin-bottom:14px;font-size:13px;color:var(--muted)}
  label:last-child{margin-bottom:0}
  input,select,textarea{width:100%;margin-top:6px;padding:11px 12px;border:1px solid var(--line);background:var(--subtle);color:var(--ink);font:400 14px/1.4 ui-monospace,monospace}
  textarea{min-height:76px;resize:vertical;font-family:inherit}
  .hint{display:block;margin-top:4px;font:400 11px/1.4 ui-monospace,monospace;color:var(--muted)}
  .toggle-row{display:flex;align-items:center;gap:10px;margin:10px 0 14px;padding:10px 12px;border:1px solid var(--line);background:var(--subtle);color:var(--ink);font-size:13.5px;font-weight:500;cursor:pointer}
  .toggle-row input[type="checkbox"]{width:18px;height:18px;margin:0;padding:0;accent-color:var(--gold);cursor:pointer;flex:0 0 auto}
  .row{display:flex;gap:12px;align-items:center;margin-top:16px}
  button{height:44px;padding:0 20px;border:1px solid var(--gold);background:var(--gold);color:#0B0A08;font:600 13px/1 system-ui,sans-serif;cursor:pointer}
  button.sec{background:transparent;color:var(--ink);border-color:var(--line)}
  .msg{font-size:13px;min-height:20px;margin-top:12px}
  .meta{font:400 11.5px/1.4 ui-monospace,monospace;color:var(--muted);margin-top:8px}
</style>
</head>
<body>
<main>
  <header>
    <div class="brand">
      <img src="/brand/sayyn-logo-28.png" alt="SAYYN" width="28" height="28">
      <h1>SAYYN · Admin v2.1</h1>
    </div>
    <a href="/" style="color:#D4AF5A;font:500 12px ui-monospace,monospace;text-decoration:none">View site</a>
  </header>

  <section id="loginBox">
    <form id="loginForm">
      <fieldset>
        <legend>Authentication</legend>
        <label>Admin Password
          <input id="passInput" type="password" required autocomplete="current-password">
        </label>
        <button type="submit">Unlock panel</button>
        <div id="loginMsg" class="msg"></div>
      </fieldset>
    </form>
  </section>

  <section id="panelBox" hidden>
    <form id="saveForm">
      <fieldset>
        <legend>1 · Socials</legend>
        <label>X URL (e.g. https://x.com/sayyn)<input id="fX" type="url" placeholder="https://x.com/..."></label>
        <label>GitHub URL<input id="fGitHub" type="url" placeholder="https://github.com/..."></label>
        <label>Telegram URL<input id="fTelegram" type="url" placeholder="https://t.me/..."></label>
      </fieldset>

      <fieldset>
        <legend>2 · Token &amp; Contracts (Mainnet 4663 + Testnet 46630)</legend>
        <label>Ticker (without $ · stays stored in config even when hidden)<input id="fTicker" type="text" placeholder="SAYYN"></label>
        <label class="toggle-row" for="fShowTicker">
          <input id="fShowTicker" type="checkbox">
          <span>Show ticker on site</span>
        </label>
        <span class="hint" style="margin:-8px 0 14px">Default OFF: hides the ticker on every public surface ("Revealed at launch") while keeping the ticker value saved above.</span>
        <label>Official Token CA (Mainnet 4663 · empty pre-launch)
          <input id="fCa" type="text" placeholder="0x... (42-char Robinhood Chain EVM address)">
          <span class="hint">Validated as 42-char EVM hex (^0x[a-fA-F0-9]{40}$) when non-empty. Non-EVM addresses are rejected.</span>
        </label>
        <label>Trade URL (optional)<input id="fTradeUrl" type="url" placeholder="https://..."></label>
        <label>Testnet 46630 Collapse Anchor (optional)<input id="fTestAnchor" type="text" placeholder="0x..."></label>
        <label>Testnet 46630 Collective Vault (optional)<input id="fTestVault" type="text" placeholder="0x..."></label>
        <label>Testnet 46630 Leaderboard Registry (optional)<input id="fTestBoard" type="text" placeholder="0x..."></label>
      </fieldset>

      <fieldset>
        <legend>3 · Site Mode</legend>
        <label>Mode
          <select id="fMode">
            <option value="LIVE">LIVE</option>
            <option value="MAINTENANCE">MAINTENANCE</option>
            <option value="DEVELOPMENT">DEVELOPMENT</option>
          </select>
        </label>
        <label>Status / Maintenance Message<textarea id="fMessage"></textarea></label>
      </fieldset>

      <div class="row">
        <button type="submit">Save configuration</button>
        <button type="button" class="sec" id="logoutBtn">Log out</button>
      </div>
      <div id="saveMsg" class="msg"></div>
      <div id="fUpdated" class="meta"></div>
    </form>
  </section>
</main>
<script src="/admin.js?v=3.1.0"></script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const cfg = loadConfig();

    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        service: 'sayyn-v3-fresh',
        siteMode: cfg.siteMode,
        venue: cfg.venue,
        chainId: cfg.chainId,
        testnetChainId: cfg.testnetChainId || 46630,
        entropy: isAnuConfigured() ? 'LIVE_ANU' : 'SIMULATION',
        pqSeal: 'ML-DSA-65 (FIPS 204)',
        witness: isWitnessConfigured() ? 'LIVE' : 'STANDBY',
        time: new Date().toISOString(),
      });
    }

    if (pathname === '/admin' && req.method === 'GET') return sendHtml(res, 200, renderAdminHtml());

    if (pathname === '/admin.js' && req.method === 'GET') {
      const p = path.join(PUBLIC_DIR, 'admin.js');
      if (serveStaticFile(res, p, true)) return;
      return sendJson(res, 404, { error: 'Not found' });
    }

    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const pass = String(body.password || '');
      const a = Buffer.from(pass);
      const b = Buffer.from(ADMIN_PASSWORD);
      const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!ok) return sendJson(res, 401, { error: 'Invalid password' });
      const sid = crypto.randomBytes(24).toString('hex');
      sessions.set(sid, Date.now() + 12 * 3600 * 1000);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': `sayyn_sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200` });
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      const sid = parseCookies(req).sayyn_sid;
      if (sid) sessions.delete(sid);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'sayyn_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }

    if (pathname === '/api/admin/session' && req.method === 'GET') {
      const authed = isAuthed(req);
      return sendJson(res, 200, { authenticated: authed, config: authed ? cfg : null });
    }

    if (pathname === '/api/admin/state' && req.method === 'GET') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: 'Unauthorized' });
      return sendJson(res, 200, { config: cfg });
    }

    if (pathname === '/api/admin/config' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = JSON.parse((await readBody(req)) || '{}');
      const allowedModes = ['LIVE', 'MAINTENANCE', 'DEVELOPMENT'];
      const nextMode = allowedModes.includes(body.siteMode) ? body.siteMode : cfg.siteMode;
      const nextTicker = body.ticker !== undefined ? normalizeTicker(body.ticker) : cfg.ticker;
      const nextShowTicker = body.showTicker !== undefined ? Boolean(body.showTicker) : Boolean(cfg.showTicker);
      const nextCa = body.ca !== undefined ? String(body.ca).trim() : String(cfg.ca || '').trim();
      const nextTestAnchor =
        body.testnetContracts?.collapseAnchor !== undefined
          ? String(body.testnetContracts.collapseAnchor).trim()
          : String(cfg.testnetContracts?.collapseAnchor || '').trim();
      const nextTestVault =
        body.testnetContracts?.collectiveVault !== undefined
          ? String(body.testnetContracts.collectiveVault).trim()
          : String(cfg.testnetContracts?.collectiveVault || '').trim();
      const nextTestBoard =
        body.testnetContracts?.leaderboardRegistry !== undefined
          ? String(body.testnetContracts.leaderboardRegistry).trim()
          : String(cfg.testnetContracts?.leaderboardRegistry || '').trim();

      for (const [label, addr] of [
        ['CA', nextCa],
        ['Testnet Collapse Anchor', nextTestAnchor],
        ['Testnet Collective Vault', nextTestVault],
        ['Testnet Leaderboard Registry', nextTestBoard],
      ]) {
        if (addr !== '' && !EVM_CA_REGEX.test(addr)) {
          return sendJson(res, 400, {
            error: `Invalid ${label} format for Robinhood Chain (EVM). Provide a valid 42-character 0x address or leave empty.`,
          });
        }
      }

      const changes = [];
      if (nextCa !== String(cfg.ca || '').trim()) changes.push('CA updated');
      if (nextTicker !== cfg.ticker) changes.push('Ticker updated');
      if (nextShowTicker !== Boolean(cfg.showTicker)) changes.push(`Show ticker ${nextShowTicker ? 'ON' : 'OFF'}`);
      if (nextMode !== cfg.siteMode) changes.push(`Site mode ${cfg.siteMode} -> ${nextMode}`);
      if (
        nextTestAnchor !== String(cfg.testnetContracts?.collapseAnchor || '') ||
        nextTestVault !== String(cfg.testnetContracts?.collectiveVault || '') ||
        nextTestBoard !== String(cfg.testnetContracts?.leaderboardRegistry || '')
      ) {
        changes.push('Testnet 46630 contracts updated');
      }

      const nextCfg = {
        ...cfg,
        ticker: nextTicker,
        showTicker: nextShowTicker,
        ca: nextCa,
        tradeUrl: String(body.tradeUrl ?? cfg.tradeUrl ?? '').trim().slice(0, 200),
        socials: {
          x: String(body.socials?.x ?? cfg.socials.x).trim().slice(0, 200),
          github: String(body.socials?.github ?? cfg.socials.github).trim().slice(0, 200),
          telegram: String(body.socials?.telegram ?? cfg.socials.telegram).trim().slice(0, 200),
        },
        testnetContracts: {
          collapseAnchor: nextTestAnchor,
          collectiveVault: nextTestVault,
          leaderboardRegistry: nextTestBoard,
        },
        siteMode: nextMode,
        siteMessage: String(body.siteMessage ?? cfg.siteMessage).slice(0, 280),
        updatedAt: new Date().toISOString(),
        changelog: changes.length
          ? [
              { date: new Date().toISOString().slice(0, 10), change: changes.join(' · '), reason: 'Admin update' },
              ...cfg.changelog.slice(0, 19),
            ]
          : cfg.changelog,
      };
      saveConfig(nextCfg);
      return sendJson(res, 200, { ok: true, config: nextCfg });
    }

    if (pathname === '/api/admin/resolve' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = JSON.parse((await readBody(req)) || '{}');
      const updated = resolveTrackRecord({
        id: String(body.id || ''),
        actualOutcome: body.actualOutcome,
        evidenceUrl: body.evidenceUrl,
      });
      if (!updated) return sendJson(res, 404, { error: 'Track record entry not found' });
      return sendJson(res, 200, { ok: true, record: updated });
    }

    if (cfg.siteMode === 'MAINTENANCE') {
      if (pathname.startsWith('/brand/')) {
        const pubTarget = path.join(PUBLIC_DIR, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
        if (serveStaticFile(res, pubTarget)) return;
      }
      if (pathname.startsWith('/api/') || pathname === '/mcp') {
        return sendJson(res, 503, { error: 'maintenance', message: cfg.siteMessage || 'SAYYN is briefly down for maintenance.' });
      }
      return sendHtml(res, 503, renderMaintenanceHtml(cfg));
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        siteMode: cfg.siteMode,
        entropyStatus: isAnuConfigured() ? 'LIVE_ANU' : 'SIMULATION',
        witnessStatus: isWitnessConfigured() ? 'LIVE' : 'STANDBY',
        pqAlgorithm: 'ML-DSA-65 (FIPS 204)',
        chainIds: { mainnet: cfg.chainId || 4663, testnet: cfg.testnetChainId || 46630 },
        envReadiness: buildPublicConfig(cfg).envReadiness,
        checkedAt: new Date().toISOString(),
      });
    }
    if (pathname === '/api/config' && req.method === 'GET') return sendJson(res, 200, buildPublicConfig(cfg));
    if (pathname === '/api/network' && req.method === 'GET') return sendJson(res, 200, await getNetworkSnapshot());
    if (pathname === '/api/signs' && req.method === 'GET') return sendJson(res, 200, await getSignsPayload());

    if (pathname === '/api/signs/refresh' && req.method === 'POST') {
      if (isRateLimited(refreshRate, getClientIp(req), 6)) {
        return sendJson(res, 429, { error: 'Signs refresh rate-limited (max 6 per minute).' });
      }
      return sendJson(res, 200, await getSignsPayload({ forceRefresh: true }));
    }

    if (pathname === '/api/collective' && req.method === 'GET') return sendJson(res, 200, getCollectiveState(isAnuConfigured()));

    if (pathname === '/api/collective/call' && req.method === 'POST') {
      if (isRateLimited(collapseRate, getClientIp(req), 25)) {
        return sendJson(res, 429, { error: 'Too many collective calls in one minute.' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const side = String(body.side || '').toUpperCase();
      if (side !== 'YES' && side !== 'NO') return sendJson(res, 400, { error: 'Call side must be YES or NO.' });
      const call = submitCollectiveCall({ handle: body.handle, side, address: body.address });
      return sendJson(res, 200, { ok: true, call, collective: getCollectiveState(isAnuConfigured()) });
    }

    if (pathname === '/api/track-record' && req.method === 'GET') return sendJson(res, 200, getTrackRecordSummary());
    if (pathname === '/api/leaderboard' && req.method === 'GET') return sendJson(res, 200, getLeaderboardPayload(isAnuConfigured()));
    if (pathname === '/api/beacon' && req.method === 'GET') return sendJson(res, 200, await getBeaconPayload(cfg));

    if (pathname === '/api/receipts' && req.method === 'GET') {
      const receipts = loadReceipts();
      const summary = getLedgerSummary(receipts);
      return sendJson(res, 200, {
        head: summary.head,
        genesisHash: summary.genesisHash,
        total: summary.totalCollapses,
        totalCollapses: summary.totalCollapses,
        collapsesToday: summary.collapsesToday,
        yesCount: summary.yesCount,
        noCount: summary.noCount,
        receipts: receipts.slice(0, 20),
      });
    }

    if (pathname.startsWith('/api/verify/') && req.method === 'GET') {
      const targetId = decodeURIComponent(pathname.slice('/api/verify/'.length)).trim().toUpperCase();
      const receipts = loadReceipts();
      const target = receipts.find((x) => String(x.id).toUpperCase() === targetId) || null;
      if (!target) return sendJson(res, 404, { error: 'Receipt not found' });
      const verification = verifyReceiptObject(target);
      return sendJson(res, 200, { id: target.id, seq: target.seq, ...verification, checkedAt: new Date().toISOString() });
    }

    if (pathname === '/api/chain/verify' && req.method === 'GET') {
      const receipts = loadReceipts();
      return sendJson(res, 200, { ...verifyReceiptChain(receipts), checkedAt: new Date().toISOString() });
    }

    if (pathname === '/api/collapse' && req.method === 'POST') {
      const ip = getClientIp(req);
      if (isRateLimited(collapseRate, ip, 20)) {
        return sendJson(res, 429, { error: 'Too many collapses in one minute. Pause and breathe.' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const question = String(body.question || '').trim().replace(/\s+/g, ' ');
      if (question.length < 3 || question.length > 220) {
        return sendJson(res, 400, { error: 'Ask one yes/no question between 3 and 220 characters.' });
      }
      const receipt = await executeCollapse({ question, address: body.address, signContext: body.signContext, cfg });
      return sendJson(res, 200, receipt);
    }

    if (pathname === '/mcp' && req.method === 'GET') {
      return sendJson(res, 200, {
        name: 'sayyn-oracle-mcp',
        version: '3.1.0',
        protocolVersion: '2025-03-26',
        transport: 'streamable-http',
        endpoint: '/mcp',
        claudeCommand: 'claude mcp add --transport http sayyn https://sayyn.xyz/mcp',
        tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      });
    }

    if (pathname === '/mcp' && req.method === 'POST') {
      const raw = await readBody(req);
      let rpc;
      try {
        rpc = JSON.parse(raw || '{}');
      } catch {
        return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
      const out = await handleMcpJsonRpc(rpc, { cfg, ip: getClientIp(req) });
      if (out.body === null) {
        res.writeHead(out.status, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      return sendJson(res, out.status, out.body);
    }

    if (pathname === '/proof.json' && req.method === 'GET') return sendJson(res, 200, await buildProofPayload(cfg));
    if (pathname === '/proof' && req.method === 'GET') return sendHtml(res, 200, renderProofHtml(await buildProofPayload(cfg)));
    if (pathname === '/contracts' && req.method === 'GET') return sendHtml(res, 200, await renderContractsHtml(cfg));
    if (pathname === '/docs' && req.method === 'GET') return sendHtml(res, 200, renderDocsHtml(cfg));

    const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const distTarget = path.join(DIST_DIR, safePath === '/' || safePath === '\\' ? 'index.html' : safePath);
    if (serveStaticFile(res, distTarget)) return;

    const pubTarget = path.join(PUBLIC_DIR, safePath);
    if (serveStaticFile(res, pubTarget)) return;

    const fallbackIndex = path.join(DIST_DIR, 'index.html');
    if (serveStaticFile(res, fallbackIndex)) return;

    return sendJson(res, 404, { error: 'Not found. Run npm run build first.' });
  } catch (err) {
    console.error('[server error]', err);
    const status = Number(err?.statusCode) >= 400 ? Number(err.statusCode) : 500;
    return sendJson(res, status, { error: status === 503 ? err.message : 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  const cfg = loadConfig();
  console.log(`SAYYN Museum Chamber listening on http://${HOST}:${PORT}`);
  console.log(
    `Venue: ${cfg.venue} (${cfg.chainId} / Testnet ${cfg.testnetChainId || 46630}) · Mode: ${cfg.siteMode} · Entropy: ${isAnuConfigured() ? 'LIVE_ANU' : 'SIMULATION'} · PQ: ML-DSA-65 · Witness: ${isWitnessConfigured() ? 'LIVE' : 'STANDBY'}`
  );
});
