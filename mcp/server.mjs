#!/usr/bin/env node
import readline from 'node:readline';

const BASE = (process.env.SAYYN_BASE_URL || 'http://127.0.0.1:3845').replace(/\/+$/, '');

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
    return;
  }

  try {
    const res = await fetch(`${BASE}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (res.status === 202) return;
    const json = await res.json();
    process.stdout.write(JSON.stringify(json) + '\n');
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: req?.id ?? null,
        error: { code: -32603, message: `SAYYN server unreachable at ${BASE}: ${err.message}` },
      }) + '\n'
    );
  }
});
