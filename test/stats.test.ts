import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, openSync, readSync, fstatSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { cachedSource, installReadonlyVfs, withWal, VFS_NAME } from "../src/data/vfs.ts";
import { commandName, computeWrapped, diffLines, isInjected, toolName, type Db } from "../src/data/stats.ts";

test("commandName unwraps shells, cd and env prefixes", () => {
  assert.equal(commandName("cd /tmp && npm test"), "npm");
  assert.equal(commandName(`/bin/zsh -lc "pwd && git status"`), "pwd");
  assert.equal(commandName(`/bin/zsh -lc 'rg foo src'`), "rg");
  assert.equal(commandName("FOO=1 BAR=2 bun run build"), "bun");
  assert.equal(commandName("sudo /usr/bin/python3 x.py"), "python3");
  assert.equal(commandName("timeout 30 cargo test"), "cargo");
  assert.equal(commandName(""), "");
});

test("toolName normalises MCP and dotted names", () => {
  assert.equal(toolName("mcp__t3-code__preview_open"), "preview_open");
  assert.equal(toolName("t3-code.t3_thread_read"), "t3_thread_read");
  assert.equal(toolName("cua_repl.js"), "cua_repl.js");
  assert.equal(toolName("Read"), "Read");
});

test("diffLines counts additions and deletions, ignoring headers", () => {
  assert.deepEqual(diffLines("--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n-old\n+new\n+more\n same"), [2, 1]);
});

test("isInjected spots harness messages", () => {
  assert.ok(isInjected("<task-notification>\n<task-id>x</task-id>"));
  assert.ok(isInjected("  <command-name>/goal</command-name>"));
  assert.ok(!isInjected("fix the <Button> component"));
  assert.ok(!isInjected("make it faster"));
});

/** Builds a small v2-shaped T3 Code DB in WAL mode, leaving writes un-checkpointed. */
function fixture(dir: string) {
  const path = join(dir, "statev2.sqlite");
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
    CREATE TABLE projection_projects (project_id TEXT PRIMARY KEY, title TEXT, workspace_root TEXT);
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, project_id TEXT, title TEXT, created_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages (message_id TEXT PRIMARY KEY, thread_id TEXT, role TEXT, created_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_runs (run_id TEXT PRIMARY KEY, thread_id TEXT, provider TEXT, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_turn_items (turn_item_id TEXT PRIMARY KEY, type TEXT, status TEXT, updated_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_subagents (subagent_id TEXT PRIMARY KEY, updated_at TEXT);`);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  // Everything below lives only in the -wal file.
  db.exec(`INSERT INTO projection_projects VALUES ('p1','rocket','/x/rocket'), ('p2','No project','/x/none');`);
  const thread = db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?,?,?,?,?)");
  thread.run("t1", "p1", "Build rocket", "2025-03-01T10:00:00.000Z", JSON.stringify({ linkedPullRequest: { number: 1 } }));
  thread.run("t2", "p1", "Sub", "2025-03-01T10:00:00.000Z", JSON.stringify({ lineage: { relationshipToParent: "subagent" } }));
  thread.run("t3", "p2", "Old", "2024-06-01T10:00:00.000Z", "{}");
  const msg = db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?,?,?,?,?)");
  msg.run("m1", "t1", "user", "2025-03-01T10:00:00.000Z", JSON.stringify({ text: "please build the rocket launcher", createdBy: "user", creationSource: "mobile" }));
  msg.run("m2", "t1", "user", "2025-03-02T10:00:00.000Z", JSON.stringify({ text: "thanks, rocket looks great", createdBy: "user" }));
  msg.run("m3", "t1", "user", "2025-03-02T11:00:00.000Z", JSON.stringify({ text: "<task-notification>done</task-notification>", createdBy: "user" }));
  msg.run("m4", "t1", "user", "2025-03-02T12:00:00.000Z", JSON.stringify({ text: "agent wrote this", createdBy: "agent" }));
  msg.run("m5", "t1", "assistant", "2025-03-02T12:00:00.000Z", JSON.stringify({ text: "one two three four" }));
  msg.run("m6", "t3", "user", "2024-06-01T10:00:00.000Z", JSON.stringify({ text: "last year", createdBy: "user" }));
  const run = db.prepare("INSERT INTO orchestration_v2_projection_runs VALUES (?,?,?,?,?,?,?)");
  run.run("r1", "t1", "claudeAgent", "completed", "2025-03-01T10:00:00.000Z", "2025-03-01T11:00:00.000Z", JSON.stringify({ modelSelection: { model: "claude-opus-5-5" }, startedAt: "2025-03-01T10:00:00.000Z" }));
  run.run("r2", "t1", "codex", "interrupted", "2025-03-01T10:30:00.000Z", "2025-03-01T10:45:00.000Z", JSON.stringify({ modelSelection: { model: "gpt-6.2-sol" }, startedAt: "2025-03-01T10:30:00.000Z" }));
  const item = db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES (?,?,?,?,?)");
  item.run("i1", "command_execution", "completed", "2025-03-01T10:01:00.000Z", JSON.stringify({ input: "cd x && git status" }));
  item.run("i2", "command_execution", "completed", "2025-03-01T10:02:00.000Z", JSON.stringify({ input: "git diff" }));
  item.run("i3", "file_change", "completed", "2025-03-01T10:03:00.000Z", JSON.stringify({ fileName: "/x/rocket/src/App.tsx", diffStr: "+a\n+b\n-c" }));
  item.run("i4", "dynamic_tool", "completed", "2025-03-01T10:04:00.000Z", JSON.stringify({ toolName: "mcp__t3-code__preview_open" }));
  item.run("i5", "error", "failed", "2025-03-01T10:05:00.000Z", JSON.stringify({ title: "Usage limit reached" }));
  db.exec("INSERT INTO orchestration_v2_projection_subagents VALUES ('s1','2025-03-01T10:00:00.000Z')");
  return { db, path };
}

test("end to end: read-only VFS + WAL overlay + stats", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"));
  const { db: writer, path } = fixture(dir);
  try {
    assert.ok(existsSync(`${path}-wal`), "fixture should have a WAL file");
    const open = (p: string) => {
      const fd = openSync(p, "r");
      return cachedSource(fstatSync(fd).size, (o, l) => {
        const b = new Uint8Array(l);
        return b.subarray(0, readSync(fd, b, 0, l, o));
      }, 4096, 8);
    };
    const source = withWal(open(path), open(`${path}-wal`));
    assert.ok(source.walFrames > 0);

    const sqlite3 = await (sqlite3InitModule as (o?: object) => ReturnType<typeof sqlite3InitModule>)({ print: () => {}, printErr: () => {} });
    const vfs = installReadonlyVfs(sqlite3);
    vfs.register("t.sqlite", source);
    const oo = new sqlite3.oo1.DB({ filename: "file:t.sqlite?immutable=1", flags: "r", vfs: VFS_NAME });
    const db: Db = { all: (sql, bind) => oo.exec({ sql, bind: bind as never, rowMode: "object", returnValue: "resultRows" }) as Record<string, unknown>[] };

    assert.throws(() => db.all("CREATE TABLE nope (x)"), /readonly|read-only|READONLY/i);

    const w = computeWrapped(db, "latest");
    assert.equal(w.year, 2025);
    assert.deepEqual(w.availableYears, [2025, 2024]);
    assert.equal(w.totals.prompts, 2, "agent-authored and injected messages are excluded");
    assert.equal(w.totals.threads, 1, "subagent threads are excluded");
    assert.equal(w.totals.mobilePrompts, 1);
    assert.equal(w.totals.agentWords, 4);
    assert.equal(w.totals.runs, 2);
    assert.equal(w.totals.interrupts, 1);
    assert.equal(w.totals.agentMs, 75 * 60_000);
    assert.equal(w.peakParallel.count, 2);
    assert.equal(w.totals.commands, 2);
    assert.equal(w.topCommands[0].name, "git");
    assert.equal(w.totals.linesAdded, 2);
    assert.equal(w.totals.linesRemoved, 1);
    assert.equal(w.languages[0].name, "TypeScript");
    assert.equal(w.topTools[0].name, "preview_open");
    assert.equal(w.totals.usageLimitHits, 1);
    assert.equal(w.totals.subagents, 1);
    assert.equal(w.totals.pullRequests, 1);
    assert.equal(w.topProjects[0].name, "rocket");
    assert.equal(w.politeness.please, 1);
    assert.equal(w.politeness.thanks, 1);
    assert.equal(w.topWords[0].name, "rocket");
    assert.equal(w.firstPrompt?.text, "please build the rocket launcher");
    assert.equal(w.longestStreak.days, 2);

    const all = computeWrapped(db, null);
    assert.equal(all.totals.prompts, 3);
    oo.close();
    vfs.unregister("t.sqlite");
  } finally {
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
