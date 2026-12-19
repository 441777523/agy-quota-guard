import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  DatabaseSync = null;
}

const HOME_DIR = os.homedir();
const GEMINI_ROOT = process.env.GEMINI_HOME
  ? path.resolve(process.env.GEMINI_HOME)
  : path.join(HOME_DIR, '.gemini');
const HOOK_DIR = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(GEMINI_ROOT, 'antigravity', 'activity_logs.db');
const BRAIN_DIR = path.join(GEMINI_ROOT, 'antigravity', 'brain');
const FALLBACK_STATE_PATH = path.join(HOOK_DIR, '.quota-guard-state.json');
const CONFIG_PATH = path.join(HOOK_DIR, 'quota-guard.config.json');

function loadThresholdConfig() {
  const defaults = {
    highCtxTokens: 150_000,      // 150K+ tokens: danger zone if TTL expired or compressed
    hugeCtxTokens: 200_000,      // 200K+ tokens: >200K tiered high-price zone, always block once
    cacheTtlSec: 300,            // 5 minutes prompt cache TTL
    hydrogenWarnTokens: 100_000, // 100K+ tokens on Hydrogen: soft warning
    bypassWindowMs: 300_000,     // 5 minutes: resend within window to bypass block (aligned with cache TTL)
    warnCooldownMs: 600_000,     // 10 minutes: soft warning debounce
    transcriptTailBytes: 524_288 // Read last 512KB of transcript.jsonl for <10ms latency
  };
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (raw && typeof raw === 'object') {
        for (const k of Object.keys(defaults)) {
          const n = Number(raw[k]);
          if (Number.isFinite(n) && n > 0) defaults[k] = n;
        }
      }
    }
  } catch {}
  return defaults;
}

const CFG = loadThresholdConfig();
const HIGH_CTX_TOKENS = CFG.highCtxTokens;
const HUGE_CTX_TOKENS = CFG.hugeCtxTokens;
const CACHE_TTL_SEC = CFG.cacheTtlSec;
const HYDROGEN_WARN_TOKENS = CFG.hydrogenWarnTokens;
const BYPASS_WINDOW_MS = CFG.bypassWindowMs;
const WARN_COOLDOWN_MS = CFG.warnCooldownMs;
const TRANSCRIPT_TAIL_BYTES = CFG.transcriptTailBytes;

function fmtK(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

function fmtGap(sec) {
  if (sec < 60) return `${sec} 秒`;
  const min = sec / 60;
  if (min < 60) return `${min.toFixed(1)} 分钟`;
  return `${(min / 60).toFixed(1)} 小时`;
}

function loadState(statePath) {
  try {
    if (fs.existsSync(statePath)) {
      return JSON.parse(fs.readFileSync(statePath, 'utf8')) || {};
    }
  } catch {}
  return {};
}

function saveState(statePath, state) {
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    // Prune entries older than 24h
    const cutoff = Date.now() - 24 * 3600 * 1000;
    for (const k of Object.keys(state)) {
      const v = state[k];
      const latest = Math.max(v?.lastBlockedAt || 0, v?.lastWarnedAt || 0, v?.lastBypassedAt || 0);
      if (latest < cutoff) delete state[k];
    }
    const tmpPath = `${statePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, statePath);
  } catch {}
}

function readLastFromTranscript(convId, artifactDir) {
  const cands = [];
  if (artifactDir) {
    cands.push(path.join(artifactDir, '.system_generated', 'logs', 'transcript.jsonl'));
  }
  cands.push(path.join(BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl'));
  const tp = cands.find(p => {
    try { return fs.existsSync(p); } catch { return false; }
  });
  if (!tp) return null;
  let fd = null;
  try {
    const st = fs.statSync(tp);
    const size = st.size;
    if (size <= 0) return null;
    const readLen = Math.min(size, TRANSCRIPT_TAIL_BYTES);
    const buf = Buffer.alloc(readLen);
    fd = fs.openSync(tp, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, readLen, size - readLen);
    const lines = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line || !line.includes('"PLANNER_RESPONSE"')) continue;
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      if (j.type !== 'PLANNER_RESPONSE') continue;
      const inp = Number(j.input_tokens) || 0;
      const cr = Number(j.cache_read_tokens) || 0;
      if (inp + cr <= 0) continue;
      const ts = j.created_at ? Date.parse(j.created_at) : st.mtimeMs;
      return {
        timestamp: Number.isFinite(ts) ? ts : st.mtimeMs,
        input_tokens: inp,
        cache_read_tokens: cr,
        model_id: j.model || '',
        compression_state: '',
        source: 'transcript',
      };
    }
  } catch {
    return null;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
  }
  return null;
}

function out(obj) {
  process.stdout.write(JSON.stringify(obj));
}

function main() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    return out({});
  }
  if (!raw.trim()) return out({});

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return out({});
  }

  // Only inspect at the start of a user turn (before the first model call)
  if (typeof payload.invocationNum === 'number' && payload.invocationNum > 0) {
    return out({});
  }

  const convId = typeof payload.conversationId === 'string' ? payload.conversationId.trim() : '';
  if (!convId || !/^[A-Za-z0-9_-]{1,128}$/.test(convId)) {
    return out({});
  }

  // Never block /compact or empty commands
  const userInput = String(payload.lastUserInput || '').trim();
  if (userInput.startsWith('/compact')) {
    return out({});
  }

  let dbRow = null;
  if (DatabaseSync && fs.existsSync(DB_PATH)) {
    let db = null;
    try {
      db = new DatabaseSync(DB_PATH, { readOnly: true, timeout: 500 });
      const stmt = db.prepare(`
        SELECT timestamp, input_tokens, cache_read_tokens, model_id, compression_state
        FROM activity_logs
        WHERE session_id = ?
          AND COALESCE(is_subagent, 0) = 0
          AND (COALESCE(input_tokens, 0) + COALESCE(cache_read_tokens, 0)) > 0
        ORDER BY timestamp DESC
        LIMIT 1
      `);
      dbRow = stmt.get(convId) || null;
    } catch {
      dbRow = null;
    } finally {
      try { db?.close(); } catch {}
    }
  }

  const trRow = readLastFromTranscript(convId, payload.artifactDirectoryPath);
  let lastRow = null;
  if (dbRow && trRow) {
    lastRow = (Number(trRow.timestamp) || 0) >= (Number(dbRow.timestamp) || 0)
      ? { ...trRow, compression_state: trRow.compression_state || dbRow.compression_state || '' }
      : dbRow;
  } else {
    lastRow = trRow || dbRow;
  }

  if (!lastRow) {
    return out({});
  }

  const now = Date.now();
  const ctxTokens = (Number(lastRow.input_tokens) || 0) + (Number(lastRow.cache_read_tokens) || 0);
  const gapSec = Math.max(0, Math.floor((now - Number(lastRow.timestamp || now)) / 1000));
  const isCompressed = String(lastRow.compression_state || '').toLowerCase() === 'compressed';
  const modelLabel = String(payload.modelName && payload.modelName !== 'auto' ? payload.modelName : (lastRow.model_id || 'unknown'));
  const isHydrogen = modelLabel.toLowerCase().includes('hydrogen');

  const statePath = payload.artifactDirectoryPath
    ? path.join(payload.artifactDirectoryPath, 'scratch', '.quota_guard_state.json')
    : FALLBACK_STATE_PATH;
  const state = loadState(statePath);
  const rec = state[convId] || {};

  // Check high-risk conditions (Mode A: block once, resend within BYPASS_WINDOW_MS to bypass)
  const reasons = [];
  if (ctxTokens >= HIGH_CTX_TOKENS && gapSec >= CACHE_TTL_SEC) {
    reasons.push(`上下文 **${fmtK(ctxTokens)}** 且已停顿 **${fmtGap(gapSec)}**（超 ${fmtGap(CACHE_TTL_SEC)} 缓存 TTL，续发将全价重算）`);
  }
  if (isCompressed && ctxTokens >= HIGH_CTX_TOKENS) {
    reasons.push(`该会话已进入自动压缩态（\`compressed\`）且上下文达 **${fmtK(ctxTokens)}**，极易反复丢缓存`);
  }
  if (ctxTokens >= HUGE_CTX_TOKENS && reasons.length === 0) {
    reasons.push(`上下文已达 **${fmtK(ctxTokens)}**（超 ${fmtK(HUGE_CTX_TOKENS)} 阶梯高价区）`);
  }

  if (reasons.length > 0) {
    // Respect recent intentional bypass within BYPASS_WINDOW_MS to avoid blocking every consecutive turn
    const sinceBypass = now - (rec.lastBypassedAt || 0);
    if (rec.lastBypassedAt && sinceBypass >= 0 && sinceBypass <= BYPASS_WINDOW_MS) {
      return out({});
    }

    // Check if user already saw the block within BYPASS_WINDOW_MS and is resending intentionally
    const sinceBlock = now - (rec.lastBlockedAt || 0);
    if (rec.lastBlockedAt && sinceBlock >= 0 && sinceBlock <= BYPASS_WINDOW_MS) {
      rec.lastBlockedAt = 0;
      rec.lastBypassedAt = now;
      state[convId] = rec;
      saveState(statePath, state);
      return out({
        injectSteps: [
          {
            systemMessage: {
              systemMessage: '',
              metadata: {
                user_markdown: `⚡ **已确认放行**（上下文 ${fmtK(ctxTokens)}｜停顿 ${fmtGap(gapSec)}｜模型 \`${modelLabel}\`）。完成后建议开新对话。`
              }
            }
          }
        ],
        terminationBehavior: ''
      });
    }

    // First hit: block before calling model (0 tokens billed)
    rec.lastBlockedAt = now;
    state[convId] = rec;
    saveState(statePath, state);

    const msgLines = [
      '🛑 **额度保护已拦截（未调用模型，0 扣费）**',
      '',
      ...reasons.map(r => `- ${r}`),
      `- 当前模型：\`${modelLabel}\`${isHydrogen ? '（高价档）' : ''}`,
      '',
      '👉 **建议**：左上角新开对话，或直接发 `/compact` 瘦身。',
      `👉 **如确认要强行续发**：**${Math.round(BYPASS_WINDOW_MS / 60_000)} 分钟内再发一次**即自动放行。`
    ];

    return out({
      injectSteps: [
        {
          errorMessage: {
            userMessage: msgLines.join('\n')
          }
        }
      ],
      terminationBehavior: 'terminate'
    });
  }

  // Medium-risk soft warnings (zero tokens, inline user_markdown only, debounced 10 min)
  const softNotes = [];
  let bucket = '';
  if (ctxTokens >= HIGH_CTX_TOKENS) {
    softNotes.push(`上下文已达 **${fmtK(ctxTokens)}**（切勿停顿超 ${fmtGap(CACHE_TTL_SEC)}，建议尽快 \`/compact\` 或开新对话）`);
    bucket += 'ctx150k;';
  }
  if (isHydrogen && ctxTokens >= HYDROGEN_WARN_TOKENS) {
    softNotes.push(`当前挂着高价模型 \`${modelLabel}\` 跑 **${fmtK(ctxTokens)}** 上下文，日常迭代建议切回 Neon 或新开短对话`);
    bucket += 'hydro100k;';
  }

  if (softNotes.length > 0) {
    const sinceWarn = now - (rec.lastWarnedAt || 0);
    if (rec.lastWarnBucket !== bucket || sinceWarn > WARN_COOLDOWN_MS) {
      rec.lastWarnedAt = now;
      rec.lastWarnBucket = bucket;
      state[convId] = rec;
      saveState(statePath, state);

      return out({
        injectSteps: [
          {
            systemMessage: {
              systemMessage: '',
              metadata: {
                user_markdown: `⚠️ **额度提醒**：${softNotes.join('；')}。`
              }
            }
          }
        ],
        terminationBehavior: ''
      });
    }
  }

  return out({});
}

main();
