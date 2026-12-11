import crypto from 'node:crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

export const DERIVATION_RULE = 'rawUint16 & 1 === 1 ? "YES" : "NO"';
export const GENESIS_SEED = 'SAYYN_GENESIS_V3_ROBINHOOD';
export const GENESIS_CHAIN_HASH = '0x' + crypto.createHash('sha256').update(GENESIS_SEED).digest('hex');

export function isAnuConfigured() {
  return Boolean((process.env.ANU_API_KEY || '').trim());
}

export function deriveFromUint16(rawUint16) {
  const n = Number(rawUint16) & 0xffff;
  const bit = n & 1;
  return {
    rawUint16: n,
    rawHex: '0x' + n.toString(16).padStart(4, '0').toUpperCase(),
    binary: n.toString(2).padStart(16, '0'),
    bit,
    verdict: bit === 1 ? 'YES' : 'NO',
    rule: DERIVATION_RULE,
  };
}

export function computeCommitHash({ question, address, nonce, signId = '' }) {
  const base = `${String(question || '').trim()}|${(address || 'anonymous').toLowerCase()}|${nonce}`;
  const payload = signId ? `${base}|${String(signId).trim()}` : base;
  return '0x' + crypto.createHash('sha256').update(payload).digest('hex');
}

export function computeReceiptHash({ commitHash, rawHex, verdict, commitTs, measureTs }) {
  const payload = `${commitHash}|${rawHex}|${DERIVATION_RULE}|${verdict}|${commitTs}|${measureTs}`;
  return '0x' + crypto.createHash('sha256').update(payload).digest('hex');
}

export function computeChainHash({ seq, prevReceiptHash, receiptHash }) {
  const payload = `${Number(seq)}|${prevReceiptHash}|${receiptHash}`;
  return '0x' + crypto.createHash('sha256').update(payload).digest('hex');
}

export function verifySignature(receiptHash, signatureHex, publicKeyHex) {
  try {
    const pubHex = String(publicKeyHex || '').replace(/^0x/i, '');
    const sigHex = String(signatureHex || '').replace(/^0x/i, '');
    if (pubHex.length !== 64 || sigHex.length !== 128) return false;
    const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    const pubKey = crypto.createPublicKey({
      key: Buffer.concat([spkiPrefix, Buffer.from(pubHex, 'hex')]),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(null, Buffer.from(String(receiptHash || ''), 'utf8'), pubKey, Buffer.from(sigHex, 'hex'));
  } catch {
    return false;
  }
}

export function verifyPqSignature(receiptHash, pqSigHex, pqPubKeyHex) {
  try {
    const pubHex = String(pqPubKeyHex || '').replace(/^0x/i, '');
    const sigHex = String(pqSigHex || '').replace(/^0x/i, '');
    if (!pubHex || !sigHex) return false;
    const pubBytes = Uint8Array.from(Buffer.from(pubHex, 'hex'));
    const sigBytes = Uint8Array.from(Buffer.from(sigHex, 'hex'));
    const msgBytes = new TextEncoder().encode(String(receiptHash || ''));
    return ml_dsa65.verify(sigBytes, msgBytes, pubBytes);
  } catch {
    return false;
  }
}

export function verifyReceiptObject(r) {
  if (!r || typeof r !== 'object') {
    return {
      ok: false,
      checks: {
        commitPrecedesMeasure: false,
        commitHashValid: false,
        bitMatchesVerdict: false,
        receiptHashValid: false,
        chainHashValid: false,
        signatureValid: false,
        pqSignatureValid: false,
      },
    };
  }
  const commitMs = Date.parse(r.commitTs);
  const measureMs = Date.parse(r.measureTs);
  const commitPrecedesMeasure = Number.isFinite(commitMs) && Number.isFinite(measureMs) && measureMs >= commitMs;
  const expectedCommit = r.nonce
    ? computeCommitHash({
        question: r.question || '',
        address: r.address || '',
        nonce: r.nonce,
        signId: r.signContext?.id || '',
      })
    : r.commitHash;
  const commitHashValid = Boolean(r.commitHash) && expectedCommit === r.commitHash;
  const derived = deriveFromUint16(r.rawUint16);
  const bitMatchesVerdict = derived.bit === r.bit && derived.verdict === r.verdict && derived.rawHex === r.rawHex;
  const expectedReceipt = computeReceiptHash({
    commitHash: r.commitHash,
    rawHex: r.rawHex,
    verdict: r.verdict,
    commitTs: r.commitTs,
    measureTs: r.measureTs,
  });
  const receiptHashValid = Boolean(r.receiptHash) && expectedReceipt === r.receiptHash;
  const chainHashValid =
    Number.isInteger(r.seq) &&
    Boolean(r.prevReceiptHash) &&
    Boolean(r.chainHash) &&
    computeChainHash({ seq: r.seq, prevReceiptHash: r.prevReceiptHash, receiptHash: r.receiptHash }) === r.chainHash;
  const signatureValid = verifySignature(r.receiptHash, r.signature, r.signerPublicKey);
  const pqSignatureValid = r.pqSignature
    ? verifyPqSignature(r.receiptHash, r.pqSignature, r.pqPublicKey || getSignerKeys().pqPublicKeyHex)
    : false;

  return {
    ok:
      commitPrecedesMeasure &&
      commitHashValid &&
      bitMatchesVerdict &&
      receiptHashValid &&
      chainHashValid &&
      signatureValid &&
      (r.pqSignature ? pqSignatureValid : true),
    checks: {
      commitPrecedesMeasure,
      commitHashValid,
      bitMatchesVerdict,
      receiptHashValid,
      chainHashValid,
      signatureValid,
      pqSignatureValid,
    },
  };
}

export function verifyReceiptChain(receiptsInput) {
  const list = Array.isArray(receiptsInput) ? receiptsInput : [];
  if (list.length === 0) {
    return {
      ok: true,
      checkedCount: 0,
      totalCount: 0,
      headSeq: 0,
      headHash: GENESIS_CHAIN_HASH,
      genesisHash: GENESIS_CHAIN_HASH,
      brokenAtSeq: null,
    };
  }

  const asc = [...list].sort((a, b) => Number(a.seq || a.edition || 0) - Number(b.seq || b.edition || 0));
  let expectedPrev = asc[0].seq === 1 ? GENESIS_CHAIN_HASH : asc[0].prevReceiptHash;
  let brokenAtSeq = null;
  let checkedCount = 0;

  for (let i = 0; i < asc.length; i++) {
    const r = asc[i];
    const seq = Number(r.seq);
    if (!Number.isInteger(seq) || seq < 1) {
      brokenAtSeq = seq || i + 1;
      break;
    }
    if (i > 0 && seq !== Number(asc[i - 1].seq) + 1) {
      brokenAtSeq = seq;
      break;
    }
    if (r.prevReceiptHash !== expectedPrev) {
      brokenAtSeq = seq;
      break;
    }
    const expectedChain = computeChainHash({
      seq,
      prevReceiptHash: r.prevReceiptHash,
      receiptHash: r.receiptHash,
    });
    if (r.chainHash !== expectedChain) {
      brokenAtSeq = seq;
      break;
    }
    checkedCount += 1;
    expectedPrev = r.chainHash;
  }

  const head = asc[asc.length - 1];
  return {
    ok: brokenAtSeq === null,
    checkedCount,
    totalCount: asc.length,
    headSeq: Number(head.seq || 0),
    headHash: head.chainHash || GENESIS_CHAIN_HASH,
    genesisHash: GENESIS_CHAIN_HASH,
    brokenAtSeq,
  };
}

export async function measureQuantumUint16() {
  const apiKey = (process.env.ANU_API_KEY || '').trim();
  const strictAnu = String(process.env.STRICT_ANU || '').toLowerCase() === 'true';
  const requestedAt = new Date().toISOString();

  if (apiKey) {
    try {
      const res = await fetch('https://api.quantumnumbers.anu.edu.au?length=1&type=uint16', {
        headers: { 'x-api-key': apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`ANU HTTP ${res.status}`);
      const json = await res.json();
      const val = Array.isArray(json?.data) ? Number(json.data[0]) : NaN;
      if (!Number.isInteger(val) || val < 0 || val > 65535) {
        throw new Error('Malformed ANU payload');
      }
      return {
        rawUint16: val,
        measuredAt: new Date().toISOString(),
        requestedAt,
        mode: 'LIVE_ANU',
        simulated: false,
        degradedReason: null,
        sourceName: 'ANU Quantum Numbers · Vacuum Fluctuation (Canberra)',
        sourceNote: 'Live homodyne detection measurement ordered after commit.',
      };
    } catch (err) {
      if (strictAnu) {
        const strictErr = new Error(`ANU vacuum measurement failed under STRICT_ANU: ${err.message}`);
        strictErr.statusCode = 503;
        throw strictErr;
      }
      const fallbackVal = crypto.randomBytes(2).readUInt16BE(0);
      return {
        rawUint16: fallbackVal,
        measuredAt: new Date().toISOString(),
        requestedAt,
        mode: 'DEGRADED_SIMULATION',
        simulated: true,
        degradedReason: err.message,
        sourceName: 'SIMULATION · Local CSPRNG fallback (ANU upstream unreachable)',
        sourceNote: `ANU request failed (${err.message}); explicit SIMULATION fallback active.`,
      };
    }
  }

  if (strictAnu) {
    const strictErr = new Error('ANU_API_KEY is unset while STRICT_ANU=true.');
    strictErr.statusCode = 503;
    throw strictErr;
  }

  const simVal = crypto.randomBytes(2).readUInt16BE(0);
  return {
    rawUint16: simVal,
    measuredAt: new Date().toISOString(),
    requestedAt,
    mode: 'SIMULATION',
    simulated: true,
    degradedReason: 'ANU_API_KEY not set',
    sourceName: 'SIMULATION · Local CSPRNG (ANU API key pending)',
    sourceNote: 'Runs identical commit -> measure -> derive -> hash flow locally until ANU_API_KEY is set.',
  };
}

let cachedKeys = null;
export function getSignerKeys() {
  if (cachedKeys) return cachedKeys;
  const baseSecret = process.env.RECEIPT_SIGNING_SECRET || 'sayyn-v3-chamber-dev-seed-change-me';
  const edSeed = crypto.createHash('sha256').update(`ed25519:${baseSecret}`).digest();
  const pqSeed = crypto.createHash('sha256').update(`ml-dsa-65:${baseSecret}`).digest();

  const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, edSeed]),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const pubHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');

  const pqPair = ml_dsa65.keygen(new Uint8Array(pqSeed));
  const pqPubHex = Buffer.from(pqPair.publicKey).toString('hex');

  cachedKeys = {
    privateKey,
    publicKeyHex: '0x' + pubHex,
    pqPublicKey: pqPair.publicKey,
    pqSecretKey: pqPair.secretKey,
    pqPublicKeyHex: '0x' + pqPubHex,
    pqPubKeyBytes: pqPair.publicKey.length,
  };
  return cachedKeys;
}

export function signReceiptHash(receiptHash) {
  const keys = getSignerKeys();
  const edSig = crypto.sign(null, Buffer.from(receiptHash, 'utf8'), keys.privateKey).toString('hex');
  const msgBytes = new TextEncoder().encode(String(receiptHash));
  const pqSigBytes = ml_dsa65.sign(msgBytes, keys.pqSecretKey);
  const pqSigHex = Buffer.from(pqSigBytes).toString('hex');
  const pqFingerprint = '0x' + crypto.createHash('sha256').update(pqSigBytes).digest('hex');

  return {
    signature: '0x' + edSig,
    signerPublicKey: keys.publicKeyHex,
    algorithm: 'Ed25519',
    pqSignature: '0x' + pqSigHex,
    pqFingerprint,
    pqPublicKey: keys.pqPublicKeyHex,
    pqAlgorithm: 'ML-DSA-65 (FIPS 204)',
    pqSigBytes: pqSigBytes.length,
    pqPubKeyBytes: keys.pqPubKeyBytes,
  };
}
