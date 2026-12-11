import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { batchGetCode, getNetworkSnapshot } from './network.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SIGNS_CACHE_FILE = path.join(DATA_DIR, 'signs-cache.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

const CACHE_TTL_MS = 15 * 60 * 1000;
let inFlightSync = null;

function ghHeaders() {
  const h = {
    'User-Agent': 'sayyn-oracle-v3-fresh',
    Accept: 'application/vnd.github+json',
  };
  const tok = (process.env.GITHUB_TOKEN || '').trim();
  if (tok) h.Authorization = `Bearer ${tok}`;
  return h;
}

function readDiskCache() {
  try {
    if (fs.existsSync(SIGNS_CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(SIGNS_CACHE_FILE, 'utf8'));
    }
  } catch {}
  return null;
}

function writeDiskCache(payload) {
  const tmp = `${SIGNS_CACHE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmp, SIGNS_CACHE_FILE);
}

function parseHoodethTokens(tsSource) {
  const tokens = [];
  const rx = /erc20Token\(\s*'([^']+)'\s*,\s*'hoodeth:([^']+)'\s*,\s*'([^']+)'\s*,\s*(\d+)\s*,\s*'(0x[a-fA-F0-9]{40})'/g;
  let m;
  while ((m = rx.exec(tsSource)) !== null) {
    tokens.push({
      uuid: m[1],
      symbol: m[2].toUpperCase(),
      slug: m[2].toLowerCase(),
      name: m[3].replace(/\s*•\s*Robinhood/i, '').trim(),
      decimals: Number(m[4]),
      address: m[5],
    });
  }
  return tokens;
}

function extractTickerFromTitle(text) {
  const hit = String(text || '').match(/hoodeth:([a-zA-Z0-9_-]+)/i);
  if (hit) return hit[1].toUpperCase();
  const cecho = String(text || '').match(/\b(CECHO-\d+)\b/i);
  if (cecho) return cecho[1].toUpperCase();
  return 'HOODETH';
}

function buildTokenTimeline(tokens, commits, prs) {
  const featured = tokens.slice(0, 6);
  const timelines = {};

  for (const tok of featured) {
    const relatedCommits = commits.filter((c) => {
      const msg = `${c.title} ${c.summary}`.toLowerCase();
      return msg.includes(tok.slug) || msg.includes('onboard') || msg.includes('robinhood');
    });
    const commitRow = relatedCommits[0] || commits[0] || null;
    const prRow = prs[0] || null;

    timelines[tok.symbol] = {
      symbol: tok.symbol,
      name: tok.name,
      address: tok.address,
      steps: [
        {
          order: '01',
          stage: 'BITGO CUSTODY REGISTRY',
          status: 'LIVE',
          observedAt: commitRow ? commitRow.observedAt : null,
          detail: `Recorded in BitGo/BitGoJS hoodethTokens.ts (${tok.decimals} decimals) as hoodeth:${tok.slug}.`,
          evidenceUrl: 'https://github.com/BitGo/BitGoJS/blob/master/modules/statics/src/coins/hoodethTokens.ts',
        },
        {
          order: '02',
          stage: 'MAINNET 4663 BYTECODE CHECK',
          status: tok.bytecodeBytes && tok.bytecodeBytes > 0 ? 'LIVE' : tok.deployed === false ? 'EMPTY' : 'CACHED',
          observedAt: new Date().toISOString(),
          detail:
            tok.bytecodeBytes && tok.bytecodeBytes > 0
              ? `eth_getCode verified on Robinhood Chain 4663 (${tok.bytecodeBytes} bytes deployed).`
              : 'Checked via server-side Mainnet 4663 RPC proxy.',
          evidenceUrl: `https://robinhoodchain.blockscout.com/address/${tok.address}`,
        },
        {
          order: '03',
          stage: 'PULL REQUEST / COMMIT TRACE',
          status: commitRow || prRow ? 'LIVE' : 'CACHED',
          observedAt: (prRow || commitRow)?.observedAt || null,
          detail: prRow
            ? `Hoodeth PR trace: ${prRow.title}`
            : commitRow
              ? `Latest registry commit: ${commitRow.title}`
              : 'Polled every 15 minutes from BitGo public GitHub.',
          evidenceUrl: (prRow || commitRow)?.evidenceUrl || 'https://github.com/BitGo/BitGoJS/pulls?q=hoodeth',
        },
        {
          order: '04',
          stage: 'CHAINLINK PRICE FEED WATCHER',
          status: 'PLANNED',
          observedAt: null,
          detail: 'Automated Chainlink feed registry watcher on Robinhood Chain 4663 is planned.',
          evidenceUrl: null,
        },
        {
          order: '05',
          stage: 'APP LISTING WATCHER',
          status: 'PLANNED',
          observedAt: null,
          detail: 'Public listing confirmation index is planned. Public records only, never a prediction.',
          evidenceUrl: null,
        },
      ],
    };
  }

  return timelines;
}

async function fetchLiveSignsPayload() {
  const nowIso = new Date().toISOString();
  const netSnap = await getNetworkSnapshot();
  const mainnetRpc = netSnap.mainnet?.rpcActive || 'https://robinhood-rpc.publicnode.com';

  const [commitsRes, prsRes, rawRes] = await Promise.allSettled([
    fetch('https://api.github.com/repos/BitGo/BitGoJS/commits?path=modules/statics/src/coins/hoodethTokens.ts&per_page=10', {
      headers: ghHeaders(),
      signal: AbortSignal.timeout(7000),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`GitHub commits HTTP ${r.status}`);
      return r.json();
    }),
    fetch('https://api.github.com/search/issues?q=repo:BitGo/BitGoJS+is:pr+hoodeth&per_page=8', {
      headers: ghHeaders(),
      signal: AbortSignal.timeout(7000),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`GitHub PR search HTTP ${r.status}`);
      return r.json();
    }),
    fetch('https://raw.githubusercontent.com/BitGo/BitGoJS/master/modules/statics/src/coins/hoodethTokens.ts', {
      headers: { 'User-Agent': 'sayyn-oracle-v3-fresh' },
      signal: AbortSignal.timeout(7000),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`Raw hoodethTokens HTTP ${r.status}`);
      return r.text();
    }),
  ]);

  const commitsList =
    commitsRes.status === 'fulfilled' && Array.isArray(commitsRes.value)
      ? commitsRes.value.map((c) => {
          const msg = String(c?.commit?.message || '').split(/\r?\n/)[0].trim();
          const shaShort = String(c?.sha || '').slice(0, 8);
          const ticker = extractTickerFromTitle(msg);
          return {
            id: `BG-COMMIT-${shaShort}`,
            kind: 'BITGO_COMMIT',
            kindLabel: 'BitGo Registry Commit',
            sourceStatus: 'LIVE',
            ticker,
            title: msg || `Commit ${shaShort} on hoodethTokens.ts`,
            summary: `Commit ${shaShort} by ${c?.commit?.author?.name || 'BitGo contributor'} on modules/statics/src/coins/hoodethTokens.ts`,
            observedAt: c?.commit?.committer?.date || c?.commit?.author?.date || nowIso,
            evidenceUrl: c?.html_url || `https://github.com/BitGo/BitGoJS/commit/${c?.sha}`,
            suggestedQuestion: `Will BitGo registry commit ${shaShort} precede a public Robinhood Chain listing event within 14 days?`,
          };
        })
      : [];

  const prItems =
    prsRes.status === 'fulfilled' && Array.isArray(prsRes.value?.items)
      ? prsRes.value.items.map((pr) => {
          const ticker = extractTickerFromTitle(pr?.title);
          return {
            id: `BG-PR-${pr.number}`,
            kind: 'BITGO_PR',
            kindLabel: `BitGo PR #${pr.number} (${String(pr.state || 'open').toUpperCase()})`,
            sourceStatus: 'LIVE',
            ticker,
            title: String(pr.title || `Pull Request #${pr.number}`).trim(),
            summary: `GitHub PR #${pr.number} referencing hoodeth (${pr.state})`,
            observedAt: pr.updated_at || pr.created_at || nowIso,
            evidenceUrl: pr.html_url,
            suggestedQuestion: `Will BitGo PR #${pr.number} (${ticker}) reach full mainnet custody and feed coverage?`,
          };
        })
      : [];

  let parsedTokens = [];
  if (rawRes.status === 'fulfilled' && typeof rawRes.value === 'string') {
    parsedTokens = parseHoodethTokens(rawRes.value);
  }

  const sampleTokens = parsedTokens.slice(0, 8);
  const codeMap = await batchGetCode(
    mainnetRpc,
    sampleTokens.map((t) => t.address)
  );

  const verifiedTokens = sampleTokens.map((t) => {
    const code = codeMap[t.address.toLowerCase()] || { deployed: null, bytecodeBytes: null };
    return {
      ...t,
      deployed: code.deployed,
      bytecodeBytes: code.bytecodeBytes,
      explorerUrl: `https://robinhoodchain.blockscout.com/address/${t.address}`,
    };
  });

  const custodySigns = verifiedTokens.slice(0, 6).map((t) => ({
    id: `BG-TOK-${t.symbol}`,
    kind: 'CUSTODY_TOKEN',
    kindLabel: 'Custody Token Record',
    sourceStatus: 'LIVE',
    ticker: t.symbol,
    title: `${t.name} (hoodeth:${t.slug})`,
    summary:
      t.bytecodeBytes && t.bytecodeBytes > 0
        ? `Mainnet 4663 eth_getCode: deployed (${t.bytecodeBytes} bytes) at ${t.address.slice(0, 10)}...${t.address.slice(-6)}`
        : `BitGo custody entry ${t.address.slice(0, 10)}...${t.address.slice(-6)}`,
    observedAt: commitsList[0]?.observedAt || nowIso,
    evidenceUrl: t.explorerUrl,
    suggestedQuestion: `Will ${t.symbol} receive an active Chainlink price feed on Robinhood Chain this quarter?`,
  }));

  const mergedSigns = [...commitsList.slice(0, 6), ...prItems.slice(0, 5), ...custodySigns].sort((a, b) =>
    String(b.observedAt || '').localeCompare(String(a.observedAt || ''))
  );

  if (mergedSigns.length === 0) {
    const errors = [commitsRes, prsRes, rawRes]
      .filter((r) => r.status === 'rejected')
      .map((r) => r.reason?.message || 'Upstream failed');
    throw new Error(errors.join('; ') || 'No live signs returned');
  }

  const coverageGap = verifiedTokens.map((t) => ({
    symbol: t.symbol,
    name: t.name,
    address: t.address,
    deployed: t.deployed,
    bytecodeBytes: t.bytecodeBytes,
    bitgoRegistry: 'RECORDED',
    chainlinkFeed: 'PLANNED',
    gapNote: 'In BitGo custody registry; Chainlink feed adapter planned',
    explorerUrl: t.explorerUrl,
  }));

  const tokenTimelines = buildTokenTimeline(verifiedTokens, commitsList, prItems);

  return {
    checkedAt: nowIso,
    cacheTtlMinutes: 15,
    chainId: 4663,
    venue: 'Robinhood Chain Mainnet',
    status: 'LIVE',
    stale: false,
    error: null,
    framing: 'A sign is a public record, not a prediction. Public records only, never a buy or sell call.',
    counts: {
      totalSigns: mergedSigns.length,
      bitgoCommits: commitsList.length,
      bitgoPrs: prItems.length,
      registryTokensTotal: parsedTokens.length,
      mainnetVerifiedSample: verifiedTokens.filter((t) => t.deployed === true).length,
    },
    sources: [
      {
        id: 'bitgo-commits',
        name: 'BitGoJS hoodethTokens.ts Commits',
        status: commitsList.length ? 'LIVE' : 'CACHED',
        cadence: '15m server cache',
        evidenceUrl: 'https://github.com/BitGo/BitGoJS/commits/master/modules/statics/src/coins/hoodethTokens.ts',
      },
      {
        id: 'bitgo-prs',
        name: 'BitGoJS hoodeth Pull Requests',
        status: prItems.length ? 'LIVE' : 'CACHED',
        cadence: '15m server cache',
        evidenceUrl: 'https://github.com/BitGo/BitGoJS/pulls?q=hoodeth',
      },
      {
        id: 'mainnet-bytecode',
        name: 'Robinhood Chain Mainnet 4663 eth_getCode',
        status: netSnap.mainnet?.status === 'LIVE' ? 'LIVE' : 'UNREACHABLE',
        cadence: '30s RPC proxy cache',
        evidenceUrl: 'https://robinhoodchain.blockscout.com',
      },
      {
        id: 'chainlink-feeds',
        name: 'Chainlink Robinhood Chain Feed Watcher',
        status: 'PLANNED',
        cadence: 'Planned adapter',
        evidenceUrl: null,
      },
      {
        id: 'app-listings',
        name: 'Public App Listing Watcher',
        status: 'PLANNED',
        cadence: 'Planned adapter',
        evidenceUrl: null,
      },
    ],
    signs: mergedSigns,
    coverageGap,
    tokenTimelines,
  };
}

export async function getSignsPayload({ forceRefresh = false } = {}) {
  const disk = readDiskCache();
  const now = Date.now();

  if (!forceRefresh && disk && disk.checkedAt) {
    const ageMs = now - Date.parse(disk.checkedAt);
    if (Number.isFinite(ageMs) && ageMs < CACHE_TTL_MS && Array.isArray(disk.signs) && disk.signs.length > 0) {
      return { ...disk, stale: false, cacheAgeSec: Math.max(0, Math.floor(ageMs / 1000)) };
    }
  }

  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const fresh = await fetchLiveSignsPayload();
      writeDiskCache(fresh);
      return { ...fresh, cacheAgeSec: 0 };
    } catch (err) {
      if (disk && Array.isArray(disk.signs) && disk.signs.length > 0) {
        const ageSec = Math.max(0, Math.floor((Date.now() - Date.parse(disk.checkedAt)) / 1000));
        return {
          ...disk,
          status: 'CACHED',
          stale: true,
          cacheAgeSec: ageSec,
          error: `Upstream refresh failed (${err.message}); serving cached public records.`,
        };
      }
      return {
        checkedAt: new Date().toISOString(),
        cacheTtlMinutes: 15,
        chainId: 4663,
        venue: 'Robinhood Chain Mainnet',
        status: 'DEGRADED',
        stale: true,
        cacheAgeSec: 0,
        error: `Public signs sources unreachable (${err.message}).`,
        framing: 'A sign is a public record, not a prediction. Public records only, never a buy or sell call.',
        counts: { totalSigns: 0, bitgoCommits: 0, bitgoPrs: 0, registryTokensTotal: 0, mainnetVerifiedSample: 0 },
        sources: [
          { id: 'bitgo-commits', name: 'BitGoJS hoodethTokens.ts Commits', status: 'DEGRADED', cadence: '15m server cache', evidenceUrl: 'https://github.com/BitGo/BitGoJS/commits/master/modules/statics/src/coins/hoodethTokens.ts' },
          { id: 'chainlink-feeds', name: 'Chainlink Robinhood Chain Feed Watcher', status: 'PLANNED', cadence: 'Planned adapter', evidenceUrl: null },
        ],
        signs: [],
        coverageGap: [],
        tokenTimelines: {},
      };
    }
  })().finally(() => {
    inFlightSync = null;
  });

  return inFlightSync;
}
