<div align="center">

# SAYYN

**The unriggable oracle for Robinhood Chain events.**

Live signs before you commit. A verdict measured by quantum vacuum, sealed post-quantum.
A public track record we cannot edit.

[sayyn.xyz](https://sayyn.xyz)

</div>

---

## Why SAYYN exists

Most oracles ask you to trust the operator. SAYYN is built so you do not have to.

Every call is locked by hash **before** it is measured, bound to a real Robinhood Chain event,
and decided by ANU quantum vacuum entropy — a physical measurement nobody on this team controls.
The verdict is then sealed with post-quantum cryptography, so the receipt stays verifiable
even in the quantum era. Resolved calls are scored in public, misses included.

Quantum decides. Post-quantum seals.

## How it works

| Step | What happens |
|---|---|
| **1. Read the signs** | Public Robinhood Chain records — custody registry commits, chain changes, app listings — stream in with a proof link on every line. No wallet required to read. |
| **2. Commit** | Your question is hash-locked (SHA-256) and bound to a real chain event before any measurement happens. |
| **3. Measure** | ANU quantum vacuum entropy decides YES or NO. The operator cannot pick, reroll, or preview the answer. |
| **4. Seal** | The verdict is dual-sealed with ML-DSA-65 (FIPS 204) and Ed25519, and chained to every previous receipt. Tampering breaks the chain, visibly. |
| **5. Score** | Resolved calls enter the public track record. Callers are ranked against the vacuum itself on the leaderboard. |

## Features

- **Live signs feed** — proof-linked public records, refreshed continuously
- **Collapse receipts** — commit-before-measure, hash-chained, dual-sealed, independently verifiable
- **Daily collective** — one real event a day; the whole market calls it, then the vacuum falls
- **Public track record & leaderboard** — right or wrong, scored in the open
- **Witness** — an AI guide that answers only from live scan facts; it never decides a verdict
- **HTTP API + MCP** — programmatic access to signs, collapses, and receipts
- **Dual network, honestly labelled** — mainnet `4663` for what is real, testnet `46630` for what is next; undeployed contracts are marked **PLANNED**, never blurred

## Honesty rules

- A sign is a public record, not a prediction. SAYYN never issues buy or sell calls.
- Live, or planned. Never blurred. Every surface labels its own state.
- If entropy or the Witness is unavailable, the site says so — no silent fallbacks dressed as live data.

## Run it yourself

```bash
npm install
npm run build
node server.mjs
```

Copy `.env.example` to `.env` and fill your own keys (ANU quantum numbers, model pool).
Without keys the site runs in clearly labelled SIMULATION mode.

## Official addresses

The only official SAYYN contract addresses are listed on the site's **Contracts** page at
[sayyn.xyz](https://sayyn.xyz). If an address is not listed there, it is not SAYYN —
copies copying our name and wave are not us.

## License

Source-available for inspection and verification. All rights reserved.
