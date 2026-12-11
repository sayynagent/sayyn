// The Witness: Post-Collapse Deadpan Commentary Adapter
// Strictly read-only commentary after physics locks YES/NO.
// Never alters the quantum verdict. Never leaks upstream routing or model names to public surfaces.

const WITNESS_SYSTEM_PROMPT = [
  'You are The Witness of SAYYN: a quiet, deadpan, museum-grade observer recording a quantum measurement collapse.',
  'Physics (ANU vacuum fluctuation) has ALREADY locked the verdict to YES or NO. You CANNOT contradict, soften, or hedge the verdict.',
  'Write exactly 1 to 2 crisp, laconic, memorable English sentences commenting on the user question and the irreversible verdict.',
  'Tone: calm, dry, poetic-scientific, slightly razor-edged. No emojis, no exclamation marks, no hashtags, no em dashes, no AI self-references.',
  'Max 180 characters total.',
].join(' ');

function deterministicWitness({ question, verdict, rawHex, bit, signContext }) {
  const hasSign = Boolean(signContext && (signContext.id || signContext.ticker));
  if (hasSign) {
    return `Bit ${bit} of ${rawHex} recorded ${verdict} beside public record ${signContext.ticker || signContext.id}. Public records document prior state; measurement remains independent.`;
  }
  return `Measurement ${rawHex} resolved on bit ${bit} (${verdict}) under the deterministic parity rule. Sealed for independent verification.`;
}

export function isWitnessConfigured() {
  return Boolean(process.env.WITNESS_API_URL && process.env.WITNESS_API_KEY);
}

export async function generateWitnessNote({ question, verdict, rawHex, bit, signContext = null }) {
  const url = (process.env.WITNESS_API_URL || '').trim();
  const key = (process.env.WITNESS_API_KEY || '').trim();
  const model = (process.env.WITNESS_MODEL || 'default').trim();
  const strictWitness = String(process.env.STRICT_WITNESS || '').toLowerCase() === 'true';

  if (!url || !key) {
    if (strictWitness) {
      throw new Error('Witness API env (WITNESS_API_URL / WITNESS_API_KEY) is unset while STRICT_WITNESS=true.');
    }
    return {
      text: deterministicWitness({ question, verdict, rawHex, bit, signContext }),
      mode: 'STANDBY',
      isFallback: true,
      fallbackReason: 'WITNESS_API_URL / WITNESS_API_KEY unset',
      label: 'Witness standby · env unset (explicit deterministic note, cannot alter verdict)',
    };
  }

  try {
    const endpoint = url.endsWith('/chat/completions')
      ? url
      : `${url.replace(/\/+$/, '')}/chat/completions`;

    const signLine = signContext
      ? `\nAttached Public Record: ${signContext.title || signContext.id} (${signContext.ticker || 'Robinhood Chain'})`
      : '';

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        reasoning_effort: 'low',
        temperature: 0.2,
        max_tokens: 480,
        messages: [
          { role: 'system', content: WITNESS_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Question: "${question}"${signLine}\nLocked Quantum Verdict: ${verdict}\nRaw Quantum Value: ${rawHex} (bit ${bit})`,
          },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const rawText = String(data?.choices?.[0]?.message?.content || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();
    if (!rawText) throw new Error('Empty reply');

    const cleaned = rawText
      .replace(/^["']|["']$/g, '')
      .replace(/\s*\u2014\s*/g, ': ')
      .replace(/\s+/g, ' ')
      .slice(0, 240);

    return {
      text: cleaned,
      mode: 'LIVE',
      isFallback: false,
      fallbackReason: null,
      label: 'Live Witness inscription · commentary only (cannot alter verdict)',
    };
  } catch (err) {
    if (strictWitness) {
      throw new Error(`Witness request failed under STRICT_WITNESS: ${err.message}`);
    }
    return {
      text: deterministicWitness({ question, verdict, rawHex, bit, signContext }),
      mode: 'DEGRADED',
      isFallback: true,
      fallbackReason: err.message,
      label: `Witness degraded fallback (${err.message}) · physics verdict stands`,
    };
  }
}
