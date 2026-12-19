# Changelog

## [1.1.2] - 2026-12-19
- **Honor `GEMINI_HOME` in hook runtime**: `quota-guard.mjs` now resolves `activity_logs.db` and `brain/` from `process.env.GEMINI_HOME` when set, matching `hooks.json`.
- **Conversation ID sanitization & atomic state writes**: Strictly validate `conversationId` against path traversal and write `.quota_guard_state.json` atomically via temp-file rename (`6/6` unit tests).

## [1.1.1] - 2026-12-17
- **Portable cross-platform `hooks.json`**: Replaced hardcoded user paths with dynamic `PLUGIN_ROOT` / `AGY_PLUGIN_ROOT` / `GEMINI_HOME` / `os.homedir()` resolution.
- **Safe tail-read**: Switched `Buffer.allocUnsafe` to `Buffer.alloc` + `bytesRead` slicing in `readLastFromTranscript`.
- **Node 20 compatibility**: Dynamically import `node:sqlite` so runtimes without built-in SQLite fall back cleanly to `transcript.jsonl`.
- **Dynamic threshold messages**: Block and warning messages now reflect custom `cacheTtlSec` and `hugeCtxTokens` values from `quota-guard.config.json`.
- **Automated unit tests**: Added `tests/quota-guard.test.mjs`.

## [1.1.0] - 2026-12-17
- Packaged as a standard Antigravity plugin (`plugin.json`, `hooks.json`, `assets/logo.svg`).
- Replaced hardcoded home paths with `os.homedir()`, added external `quota-guard.config.json` threshold overrides, and extended intentional resend bypass window to 5 minutes.
- Filtered out subagent rows and zero-token rows in `activity_logs.db` queries and switched transcript reading to 512 KB tail-read.
