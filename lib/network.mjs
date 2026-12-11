// Server-side read-only RPC proxy for Robinhood Chain Mainnet (4663) & Testnet (46630).
// Asserts eth_chainId on every probe, caches 30s, batches eth_getCode <= 5 per HTTP call.

const CACHE_TTL_MS = 30_000;

export const NETWORK_DEFS = {
  mainnet: {
    key: 'mainnet',
    name: 'Robinhood Chain Mainnet',
    chainId: 4663,
    chainIdHex: '0x1237',
    gasToken: 'ETH',
    explorerBase: 'https://robinhoodchain.blockscout.com',
    rpcs: [
      process.env.ROBINHOOD_MAINNET_RPC,
      'https://robinhood-rpc.publicnode.com',
      'https://rpc.mainnet.chain.robinhood.com',
    ].filter(Boolean),
  },
  testnet: {
    key: 'testnet',
    name: 'Robinhood Chain Testnet',
    chainId: 46630,
    chainIdHex: '0xb626',
    gasToken: 'ETH',
    explorerBase: 'https://explorer.testnet.chain.robinhood.com',
    faucetUrl: 'https://faucet.testnet.chain.robinhood.com/',
    rpcs: [
      process.env.ROBINHOOD_TESTNET_RPC,
      'https://rpc.testnet.chain.robinhood.com',
      'https://robinhood-sepolia-rpc.publicnode.com',
    ].filter(Boolean),
  },
};

let networkCache = { ts: 0, data: null };
let inFlightNetwork = null;

async function rpcBatch(rpcUrl, calls, timeoutMs = 4500) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(calls),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error('Expected JSON-RPC batch array');
  return data;
}

async function probeOneNetwork(def) {
  const errors = [];
  for (const rpcUrl of def.rpcs) {
    try {
      const start = Date.now();
      const batch = await rpcBatch(rpcUrl, [
        { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
      ]);
      const chainRes = batch.find((r) => r.id === 1)?.result;
      const blockRes = batch.find((r) => r.id === 2)?.result;
      const parsedChain = parseInt(String(chainRes || '0x0'), 16);
      if (parsedChain !== def.chainId) {
        throw new Error(`Chain mismatch: expected ${def.chainId}, got ${parsedChain}`);
      }
      const blockNumber = parseInt(String(blockRes || '0x0'), 16);
      return {
        key: def.key,
        name: def.name,
        chainId: def.chainId,
        chainIdHex: def.chainIdHex,
        status: 'LIVE',
        blockNumber: Number.isFinite(blockNumber) ? blockNumber : null,
        latencyMs: Date.now() - start,
        rpcActive: rpcUrl,
        explorerBase: def.explorerBase,
        faucetUrl: def.faucetUrl || null,
        checkedAt: new Date().toISOString(),
        error: null,
      };
    } catch (err) {
      errors.push(`${rpcUrl}: ${err.message}`);
    }
  }

  return {
    key: def.key,
    name: def.name,
    chainId: def.chainId,
    chainIdHex: def.chainIdHex,
    status: 'UNREACHABLE',
    blockNumber: null,
    latencyMs: null,
    rpcActive: null,
    explorerBase: def.explorerBase,
    faucetUrl: def.faucetUrl || null,
    checkedAt: new Date().toISOString(),
    error: errors[0] || 'RPC unreachable from server',
  };
}

export async function getNetworkSnapshot(force = false) {
  const now = Date.now();
  if (!force && networkCache.data && now - networkCache.ts < CACHE_TTL_MS) {
    return networkCache.data;
  }
  if (inFlightNetwork) return inFlightNetwork;

  inFlightNetwork = (async () => {
    const [mainnet, testnet] = await Promise.all([
      probeOneNetwork(NETWORK_DEFS.mainnet),
      probeOneNetwork(NETWORK_DEFS.testnet),
    ]);
    const payload = {
      checkedAt: new Date().toISOString(),
      mainnet,
      testnet,
    };
    networkCache = { ts: Date.now(), data: payload };
    return payload;
  })().finally(() => {
    inFlightNetwork = null;
  });

  return inFlightNetwork;
}

export async function batchGetCode(rpcUrl, addresses) {
  const out = {};
  const clean = [...new Set((addresses || []).filter((a) => /^0x[a-fA-F0-9]{40}$/.test(String(a || ''))))];
  if (!rpcUrl || clean.length === 0) return out;

  for (let i = 0; i < clean.length; i += 5) {
    const chunk = clean.slice(i, i + 5);
    const reqs = chunk.map((addr, idx) => ({
      jsonrpc: '2.0',
      id: idx + 1,
      method: 'eth_getCode',
      params: [addr, 'latest'],
    }));
    try {
      const res = await rpcBatch(rpcUrl, reqs, 5000);
      for (let j = 0; j < chunk.length; j++) {
        const hit = res.find((r) => r.id === j + 1);
        const code = String(hit?.result || '0x');
        const bytes = code.length > 2 ? Math.floor((code.length - 2) / 2) : 0;
        out[chunk[j].toLowerCase()] = { deployed: bytes > 0, bytecodeBytes: bytes };
      }
    } catch {
      for (const addr of chunk) {
        out[addr.toLowerCase()] = { deployed: null, bytecodeBytes: null };
      }
    }
  }
  return out;
}
