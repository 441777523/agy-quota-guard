import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOOK_SCRIPT = path.resolve(__dirname, "..", "hooks", "quota-guard.mjs");

function runHook(payload, extraEnv = {}) {
  const res = spawnSync(process.execPath, ["--no-warnings", HOOK_SCRIPT], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    timeout: 5000
  });
  assert.equal(res.status, 0, `hook exited with ${res.status}: ${res.stderr}`);
  return JSON.parse(res.stdout.trim() || "{}");
}

function makeTempArtifact(transcriptEntry) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quota-guard-test-"));
  const logDir = path.join(dir, ".system_generated", "logs");
  fs.mkdirSync(logDir, { recursive: true });
  if (transcriptEntry) {
    fs.writeFileSync(
      path.join(logDir, "transcript.jsonl"),
      `${JSON.stringify(transcriptEntry)}\n`,
      "utf8"
    );
  }
  return dir;
}

test("empty or malformed stdin returns empty object", () => {
  assert.deepEqual(runHook(""), {});
  assert.deepEqual(runHook("{invalid"), {});
  assert.deepEqual(runHook({}), {});
});

test("non-zero invocationNum and /compact always pass through", () => {
  const dir = makeTempArtifact({
    type: "PLANNER_RESPONSE",
    input_tokens: 210000,
    cache_read_tokens: 0,
    model: "gemini-4-neon-medium",
    created_at: new Date(Date.now() - 600_000).toISOString()
  });
  try {
    assert.deepEqual(
      runHook({ conversationId: "c-test-1", invocationNum: 1, artifactDirectoryPath: dir, lastUserInput: "continue" }),
      {}
    );
    assert.deepEqual(
      runHook({ conversationId: "c-test-1", invocationNum: 0, artifactDirectoryPath: dir, lastUserInput: "/compact" }),
      {}
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("blocks stale >150K conversation on first attempt and bypasses on resend", () => {
  const dir = makeTempArtifact({
    type: "PLANNER_RESPONSE",
    input_tokens: 60000,
    cache_read_tokens: 120000,
    model: "gemini-4-neon-medium",
    created_at: new Date(Date.now() - 600_000).toISOString()
  });
  try {
    const first = runHook({
      conversationId: "c-test-stale",
      invocationNum: 0,
      artifactDirectoryPath: dir,
      lastUserInput: "continue work"
    });
    assert.equal(first.terminationBehavior, "terminate");
    assert.match(first.injectSteps[0].errorMessage.userMessage, /180K/);

    const second = runHook({
      conversationId: "c-test-stale",
      invocationNum: 0,
      artifactDirectoryPath: dir,
      lastUserInput: "continue work"
    });
    assert.equal(second.terminationBehavior, "");
    assert.match(second.injectSteps[0].systemMessage.metadata.user_markdown, /已确认放行/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("blocks >200K warm conversation before billing", () => {
  const dir = makeTempArtifact({
    type: "PLANNER_RESPONSE",
    input_tokens: 10000,
    cache_read_tokens: 205000,
    model: "gemini-4-neon-medium",
    created_at: new Date(Date.now() - 30_000).toISOString()
  });
  try {
    const res = runHook({
      conversationId: "c-test-200k",
      invocationNum: 0,
      artifactDirectoryPath: dir,
      lastUserInput: "next step"
    });
    assert.equal(res.terminationBehavior, "terminate");
    assert.match(res.injectSteps[0].errorMessage.userMessage, /215K/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects path-traversal conversationId safely", () => {
  assert.deepEqual(runHook({ conversationId: "../outside", invocationNum: 0, lastUserInput: "hi" }), {});
  assert.deepEqual(runHook({ conversationId: "bad/slash", invocationNum: 0, lastUserInput: "hi" }), {});
});

test("honors GEMINI_HOME when resolving brain fallback transcript", () => {
  const fakeGemHome = fs.mkdtempSync(path.join(os.tmpdir(), "qg-gemhome-"));
  try {
    const convId = "conv_gemhome_1";
    const logDir = path.join(fakeGemHome, "antigravity", "brain", convId, ".system_generated", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(
      path.join(logDir, "transcript.jsonl"),
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        input_tokens: 210000,
        cache_read_tokens: 5000,
        model: "gemini-4-neon-medium",
        created_at: new Date(Date.now() - 10_000).toISOString()
      }) + "\n",
      "utf8"
    );
    const stateSandbox = fs.mkdtempSync(path.join(os.tmpdir(), "qg-state-"));
    try {
      const res = runHook(
        { conversationId: convId, invocationNum: 0, artifactDirectoryPath: stateSandbox, lastUserInput: "go" },
        { GEMINI_HOME: fakeGemHome }
      );
      assert.equal(res.terminationBehavior, "terminate");
      assert.match(res.injectSteps[0].errorMessage.userMessage, /215K/);
    } finally {
      fs.rmSync(stateSandbox, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(fakeGemHome, { recursive: true, force: true });
  }
});
