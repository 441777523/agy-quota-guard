<div align="center">

<img src="./assets/logo.svg" width="76" height="76" alt="Quota Guard Logo" />

# Quota Guard (`agy-quota-guard`)

**Zero-cost PreInvocation quota protection plugin for Antigravity — blocks stale cache-miss turns and >200K tiered-price turns before any model call is billed**

*Zero dependencies · Cross-platform (Windows / macOS / Linux) · <10ms tail-read · 5-minute intentional resend bypass*

<p>
  <a href="https://wool.softsky.site/?sort=new"><img src="https://img.shields.io/badge/SoftSky%20Free%20AI%20Radar-19200%2B%20Free%20APIs%20%26%20Cloud-ff6b00?style=flat-square&logo=cloudflare&logoColor=white" alt="SoftSky Global Free AI & Cloud Resource Radar" /></a>
  <a href="https://www.npmjs.com/package/agy-quota-guard"><img src="https://img.shields.io/npm/v/agy-quota-guard?style=flat-square&logo=npm&label=npm&color=007ec6" alt="npm" /></a>
  <a href="https://github.com/441777523/agy-quota-guard/releases"><img src="https://img.shields.io/github/v/release/441777523/agy-quota-guard?style=flat-square&color=f59e0b" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/441777523/agy-quota-guard?style=flat-square&color=16a34a" alt="License" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 20" />
</p>

<p>
  <a href="./README.md">中文文档</a> · <strong>English</strong> · <a href="./CHANGELOG.md">Changelog</a>
</p>

</div>

---

> [!TIP]
> ### 🔥 Featured Companion Site · Global Free AI & Cloud Resource Radar: [**https://wool.softsky.site/?sort=new**](https://wool.softsky.site/?sort=new)
> Live-curated directory of **19,200+** verified free LLM APIs, no-card credits, free image/video generators, forever-free VPS/GPUs, residential IPs & domains — auto-updated every 10 minutes!

## Why Quota Guard?

Two silent quota traps in long Antigravity coding sessions:
1. **Stale prompt-cache misses**: Continuing a `150K+` token conversation after a `5+` minute pause triggers a full-price cache rebuild.
2. **Crossing the `200K+` tiered-price cliff / compression loop**: Long threads quietly enter `>200K` or `compressed` states where every turn costs significantly more and repeatedly drops cache.

**Quota Guard** hooks into Antigravity's `PreInvocation` lifecycle and stops high-risk turns **before the model is called (0 tokens billed)**:

- **High-risk hard block (first hit, 0 cost)**:
  - Context `≥ 150K` AND idle gap `≥ 5 min` (prompt cache TTL expired)
  - Context `≥ 150K` AND conversation is in `compressed` state
  - Context `≥ 200K` (tiered high-price zone)
- **Frictionless override**: `/compact` is always allowed; if you intentionally want to continue, simply **resend within 5 minutes** to bypass automatically.
- **Medium-risk soft notices (0 tokens)**: Inline UI reminder (debounced 10 min) when context reaches `≥ 150K` (still warm) or high-tier models (`Hydrogen`) run `≥ 100K`.
- **Dual-source, sub-10ms detection**: Reads both `activity_logs.db` (filtering out subagents & zero-token rows) and the last 512 KB of `transcript.jsonl`, with graceful fallback when `node:sqlite` is unavailable (Node 20).

---

## Installation

```bash
git clone https://github.com/441777523/agy-quota-guard.git
agy plugin install ./agy-quota-guard
```

Or clone directly into your Antigravity plugins directory (`~/.gemini/config/plugins/quota-guard`). No manual path configuration is required.

---

## Custom Thresholds (Optional)

Copy `hooks/quota-guard.config.example.json` to `hooks/quota-guard.config.json` and tune any value (applied immediately without restart):

```json
{
  "highCtxTokens": 150000,
  "hugeCtxTokens": 200000,
  "cacheTtlSec": 300,
  "hydrogenWarnTokens": 100000,
  "bypassWindowMs": 300000,
  "warnCooldownMs": 600000,
  "transcriptTailBytes": 524288
}
```

---

## Tests

```bash
node --test tests/quota-guard.test.mjs
```

---

## Companion Ecosystem

- **[gemini-local-master-hub](https://github.com/441777523/gemini-local-master-hub)** — Give Gemini Web/Desktop/Mobile full local PC control (53 tools)
- **[agy-ask-gemini](https://github.com/441777523/agy-ask-gemini)** — Offload heavy high-token Antigravity tasks to local Gemini Desktop
- **[agy-memory](https://github.com/441777523/agy-memory)** — Persistent cross-session memory plugin for Antigravity

License: [MIT](./LICENSE)
