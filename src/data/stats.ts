/**
 * Turns a T3 Code state database into a "Wrapped" summary.
 *
 * Works against two schema generations:
 *  - "v2": orchestration_v2_projection_* tables (current T3 Code builds)
 *  - "legacy": projection_threads / projection_thread_messages (older builds)
 *
 * Every query is read-only and defensive about missing tables/columns, since
 * the schema changes between T3 Code releases.
 */

export type Row = Record<string, unknown>;
export interface Db {
  all(sql: string, bind?: unknown[]): Row[];
}
export type Progress = (label: string, fraction: number) => void;

export interface Ranked {
  name: string;
  count: number;
}

export interface Wrapped {
  year: number | null;
  schema: "v2" | "legacy";
  availableYears: number[];
  firstActivity: string | null;
  lastActivity: string | null;
  totals: {
    threads: number;
    prompts: number;
    promptWords: number;
    agentWords: number;
    runs: number;
    agentMs: number;
    activeDays: number;
    subagents: number;
    commands: number;
    fileEdits: number;
    linesAdded: number;
    linesRemoved: number;
    webSearches: number;
    toolCalls: number;
    interrupts: number;
    failures: number;
    usageLimitHits: number;
    mobilePrompts: number;
    pullRequests: number;
    projects: number;
  };
  topProjects: Ranked[];
  models: Ranked[];
  providers: Ranked[];
  topCommands: Ranked[];
  topTools: Ranked[];
  topFiles: Ranked[];
  languages: Ranked[];
  topWords: Ranked[];
  hours: number[];
  weekdays: number[];
  months: number[];
  busiestDay: { date: string; prompts: number } | null;
  longestStreak: { days: number; start: string | null; end: string | null };
  longestRun: { ms: number; title: string } | null;
  longestThread: { title: string; prompts: number } | null;
  peakParallel: { count: number; at: string | null };
  biggestContext: number | null;
  politeness: { please: number; thanks: number; sorry: number };
  habits: Habits;
  languageCount: number;
  firstPrompt: { text: string; at: string } | null;
  persona: Persona;
  /** Secondary personality traits, strongest first. */
  traits: Persona[];
}

export interface Habits {
  /** Prompts containing "fix it/this/that". */
  fixIt: number;
  /** Prompts that mention "fix" at all. */
  fixMentions: number;
  avgPromptWords: number;
  medianPromptWords: number;
  longestPromptWords: number;
  /** Prompts of 3 words or fewer ("continue", "yes", "do it"). */
  tinyPrompts: number;
  questions: number;
  exclamations: number;
  /** Prompts written mostly in capital letters. */
  shouting: number;
  /** "perfect", "awesome", "love it", "lgtm"... */
  praise: number;
  /** "still broken", "doesn't work", "wtf"... */
  frustration: number;
  /** Prompts that are just "continue"/"keep going"/"go on". */
  continues: number;
  ultrathink: number;
  /** Most common first word of a prompt. */
  topOpener: Ranked | null;
}

export interface Persona {
  id: string;
  title: string;
  blurb: string;
}

// ---------------------------------------------------------------------------
// helpers

const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : Number(v ?? 0) || 0);
const str = (v: unknown): string => (v == null ? "" : String(v));

function tables(db: Db): Set<string> {
  return new Set(db.all("SELECT name FROM sqlite_master WHERE type IN ('table','view')").map((r) => str(r.name)));
}

function columns(db: Db, table: string): Set<string> {
  // Table names come from sqlite_master, never from user input, but quote anyway.
  return new Set(db.all(`PRAGMA table_info("${table.replace(/"/g, '""')}")`).map((r) => str(r.name)));
}

function count(db: Db, sql: string, bind?: unknown[]): number {
  const row = db.all(sql, bind)[0];
  return row ? num(Object.values(row)[0]) : 0;
}

function rank(map: Map<string, number>, limit = 5): Ranked[] {
  return [...map.entries()]
    .filter(([name]) => name)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

function bump(map: Map<string, number>, key: string, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function yearRange(year: number | null): [string, string] {
  if (year == null) return ["0000", "9999"];
  return [new Date(year, 0, 1).toISOString(), new Date(year + 1, 0, 1).toISOString()];
}

const basename = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

const STOPWORDS = new Set(
  (
    "the a an and or but if then else to of in on at for with from by as is are was were be been being it its this that these those " +
    "i me my we our you your he she they them their his her im i'm it's dont don't can can't cant do does did doing done have has had " +
    "not no yes so just also too very more most some any all each every there here what which who whom whose when where why how " +
    "into out up down over under again about after before than only own same such both few other ill i'll ive i've youre you're " +
    "should would could will shall may might must let lets let's get got make sure like want need one two use using used see now " +
    "still even way thing things well really pls ok okay yeah hey hi hello thx ty please thanks thank sorry " +
    "image attached screenshot pasted"
  ).split(/\s+/),
);

const LANGUAGES: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", ipynb: "Python", rs: "Rust", go: "Go", swift: "Swift", kt: "Kotlin", java: "Java",
  rb: "Ruby", php: "PHP", c: "C", h: "C", cc: "C++", cpp: "C++", hpp: "C++", cs: "C#",
  css: "CSS", scss: "CSS", html: "HTML", vue: "Vue", svelte: "Svelte", astro: "Astro",
  md: "Markdown", mdx: "Markdown", json: "JSON", yml: "YAML", yaml: "YAML", toml: "TOML",
  sh: "Shell", zsh: "Shell", bash: "Shell", sql: "SQL", lua: "Lua", dart: "Dart", zig: "Zig",
  ex: "Elixir", exs: "Elixir", hs: "Haskell", scala: "Scala", r: "R", jl: "Julia", m: "Objective-C",
};

/** Extracts the program name from a shell command line, e.g. `cd x && npm test` -> `npm`. */
export function commandName(input: string, depth = 0): string {
  const segments = input.trim().split(/&&|\|\||;|\n|\|/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const tokens = seg.split(/\s+/).filter((t) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t));
    let i = 0;
    while (["sudo", "time", "env", "exec", "nohup", "command"].includes(tokens[i] ?? "")) i++;
    if (tokens[i] === "timeout") i += 2;
    const first = basename((tokens[i] ?? "").replace(/^['"(]+|['");]+$/g, ""));
    if (!first || ["cd", "export", "set", "source", "pushd", "popd", "true", "{", "}", "(", ")"].includes(first)) continue;
    // Unwrap `/bin/zsh -lc "real command"` style wrappers used by some providers.
    if (depth < 2 && /^(ba|z|da)?sh$/.test(first) && /^-\w*c\w*$/.test(tokens[i + 1] ?? "")) {
      const rest = seg.slice(seg.indexOf(tokens[i + 1]) + tokens[i + 1].length).trim().replace(/^(['"])([\s\S]*)\1$/, "$2");
      const inner = commandName(rest, depth + 1);
      if (inner) return inner;
    }
    if (/^[\w.+-]+$/.test(first)) return first;
  }
  return "";
}

/** Normalises tool names across providers: `mcp__t3-code__preview_open` -> `preview_open`. */
export function toolName(raw: string): string {
  let name = raw.trim();
  const mcp = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(name);
  if (mcp) name = mcp[1];
  // `t3-code.thread_read` -> `thread_read`, but keep file-like names (`repl.js`).
  const dotted = /^[\w-]+\.(\w+)$/.exec(name);
  if (dotted && dotted[1].length > 3) name = dotted[1];
  return name;
}

/** Tool/harness messages stored with the user role, e.g. `<task-notification>`. */
export function isInjected(text: string): boolean {
  return /^\s*<[a-z][\w-]*(\s[^>]*)?>/i.test(text);
}

const NO_PROJECT = /^(no project|scratch|untitled)$/i;

export function diffLines(diff: string): [number, number] {
  let add = 0;
  let del = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) add++;
    else if (line.startsWith("-")) del++;
  }
  return [add, del];
}

// ---------------------------------------------------------------------------
// raw extraction, normalised across schema generations

interface ThreadInfo {
  title: string;
  project: string;
  isSubagent: boolean;
}
interface Prompt {
  at: string;
  text: string;
  threadId: string;
  mobile: boolean;
}
interface Run {
  threadId: string;
  model: string;
  provider: string;
  status: string;
  start: string | null;
  end: string | null;
}
interface Item {
  type: string;
  status: string;
  at: string;
  detail: string;
  diff: string;
}

interface Raw {
  schema: "v2" | "legacy";
  years: number[];
  threads: Map<string, ThreadInfo>;
  threadCreated: string[]; // created_at of non-subagent threads in range
  prompts: Prompt[];
  agentWords: number;
  runs: Run[];
  items: Item[];
  subagents: number;
  pullRequests: number;
  biggestContext: number | null;
  projects: Map<string, string>;
}

function projectNames(db: Db, t: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  if (!t.has("projection_projects")) return out;
  for (const r of db.all("SELECT project_id, title, workspace_root FROM projection_projects")) {
    out.set(str(r.project_id), str(r.title) || basename(str(r.workspace_root)));
  }
  return out;
}

function yearsFrom(db: Db, sql: string): number[] {
  return db
    .all(sql)
    .map((r) => num(r.y))
    .filter((y) => y > 2000 && y < 3000)
    .sort((a, b) => b - a);
}

function extractV2(db: Db, t: Set<string>, year: number | null, progress: Progress): Raw {
  const [from, to] = yearRange(year);
  const projects = projectNames(db, t);
  const years = yearsFrom(db, "SELECT DISTINCT CAST(substr(created_at,1,4) AS INTEGER) AS y FROM orchestration_v2_projection_messages WHERE role='user'");

  progress("Reading threads", 0.05);
  const threads = new Map<string, ThreadInfo>();
  const threadCreated: string[] = [];
  let pullRequests = 0;
  for (const r of db.all(
    `SELECT thread_id, project_id, title, created_at,
            json_extract(payload_json,'$.lineage.relationshipToParent') AS rel,
            (json_extract(payload_json,'$.linkedPullRequest') IS NOT NULL
              OR json_extract(payload_json,'$.branchPullRequest') IS NOT NULL) AS pr
       FROM orchestration_v2_projection_threads`,
  )) {
    const isSubagent = str(r.rel) === "subagent";
    threads.set(str(r.thread_id), {
      title: str(r.title),
      project: projects.get(str(r.project_id)) ?? "",
      isSubagent,
    });
    const created = str(r.created_at);
    if (!isSubagent && created >= from && created < to) {
      threadCreated.push(created);
      if (num(r.pr)) pullRequests++;
    }
  }

  progress("Reading prompts", 0.12);
  const prompts: Prompt[] = [];
  for (const r of db.all(
    `SELECT thread_id, created_at,
            json_extract(payload_json,'$.text') AS text,
            json_extract(payload_json,'$.creationSource') AS src
       FROM orchestration_v2_projection_messages
      WHERE role='user' AND COALESCE(json_extract(payload_json,'$.createdBy'),'user')='user'
        AND created_at >= ? AND created_at < ?
      ORDER BY created_at`,
    [from, to],
  )) {
    if (isInjected(str(r.text))) continue;
    prompts.push({ at: str(r.created_at), text: str(r.text), threadId: str(r.thread_id), mobile: str(r.src) === "mobile" });
  }

  progress("Reading agent replies", 0.2);
  const agentWords = count(
    db,
    `SELECT SUM(LENGTH(t) - LENGTH(REPLACE(t,' ','')) + 1) FROM (
       SELECT TRIM(json_extract(payload_json,'$.text')) AS t FROM orchestration_v2_projection_messages
        WHERE role='assistant' AND created_at >= ? AND created_at < ?) WHERE t <> ''`,
    [from, to],
  );

  progress("Reading runs", 0.28);
  const runs: Run[] = [];
  for (const r of db.all(
    `SELECT thread_id, provider, status, requested_at, completed_at,
            json_extract(payload_json,'$.modelSelection.model') AS model,
            json_extract(payload_json,'$.startedAt') AS started
       FROM orchestration_v2_projection_runs
      WHERE requested_at >= ? AND requested_at < ?`,
    [from, to],
  )) {
    runs.push({
      threadId: str(r.thread_id),
      model: str(r.model),
      provider: str(r.provider),
      status: str(r.status),
      start: r.started ? str(r.started) : r.requested_at ? str(r.requested_at) : null,
      end: r.completed_at ? str(r.completed_at) : null,
    });
  }

  let biggestContext: number | null = null;
  if (t.has("orchestration_v2_projection_provider_turns")) {
    const v = count(
      db,
      `SELECT MAX(json_extract(payload_json,'$.tokenUsage.usedTokens')) FROM orchestration_v2_projection_provider_turns
        WHERE started_at >= ? AND started_at < ?`,
      [from, to],
    );
    biggestContext = v > 0 ? v : null;
  }

  progress("Reading tool calls", 0.35);
  const items: Item[] = [];
  // Only touch payloads for the item types we need, so SQLite can skip the
  // overflow pages of huge reasoning / assistant blobs entirely.
  const itemRows = db.all(
    `SELECT type, status, updated_at,
            CASE type
              WHEN 'command_execution' THEN substr(json_extract(payload_json,'$.input'),1,400)
              WHEN 'dynamic_tool' THEN json_extract(payload_json,'$.toolName')
              WHEN 'file_change' THEN json_extract(payload_json,'$.fileName')
              WHEN 'error' THEN json_extract(payload_json,'$.title')
              ELSE '' END AS detail,
            CASE WHEN type='file_change' THEN json_extract(payload_json,'$.diffStr') ELSE '' END AS diff
       FROM orchestration_v2_projection_turn_items
      WHERE type IN ('command_execution','dynamic_tool','file_change','web_search','error','run_interrupt_request')
        AND updated_at >= ? AND updated_at < ?`,
    [from, to],
  );
  for (const r of itemRows) {
    items.push({ type: str(r.type), status: str(r.status), at: str(r.updated_at), detail: str(r.detail), diff: str(r.diff) });
  }

  const subagents = t.has("orchestration_v2_projection_subagents")
    ? count(db, "SELECT COUNT(*) FROM orchestration_v2_projection_subagents WHERE updated_at >= ? AND updated_at < ?", [from, to])
    : 0;

  return { schema: "v2", years, threads, threadCreated, prompts, agentWords, runs, items, subagents, pullRequests, biggestContext, projects };
}

function extractLegacy(db: Db, t: Set<string>, year: number | null, progress: Progress): Raw {
  const [from, to] = yearRange(year);
  const projects = projectNames(db, t);
  const years = yearsFrom(db, "SELECT DISTINCT CAST(substr(created_at,1,4) AS INTEGER) AS y FROM projection_thread_messages WHERE role='user'");

  progress("Reading threads", 0.1);
  const tc = columns(db, "projection_threads");
  const modelCol = tc.has("model_selection_json")
    ? "json_extract(model_selection_json,'$.model')"
    : tc.has("model")
      ? "model"
      : "NULL";
  const threads = new Map<string, ThreadInfo>();
  const threadModel = new Map<string, string>();
  const threadCreated: string[] = [];
  for (const r of db.all(`SELECT thread_id, project_id, title, created_at, ${modelCol} AS model FROM projection_threads`)) {
    threads.set(str(r.thread_id), { title: str(r.title), project: projects.get(str(r.project_id)) ?? "", isSubagent: false });
    threadModel.set(str(r.thread_id), str(r.model));
    const created = str(r.created_at);
    if (created >= from && created < to) threadCreated.push(created);
  }

  progress("Reading prompts", 0.25);
  const prompts: Prompt[] = db
    .all(
      `SELECT thread_id, created_at, text FROM projection_thread_messages
        WHERE role='user' AND created_at >= ? AND created_at < ? ORDER BY created_at`,
      [from, to],
    )
    .filter((r) => !isInjected(str(r.text)))
    .map((r) => ({ at: str(r.created_at), text: str(r.text), threadId: str(r.thread_id), mobile: false }));

  const agentWords = count(
    db,
    `SELECT SUM(LENGTH(t) - LENGTH(REPLACE(t,' ','')) + 1) FROM (
       SELECT TRIM(text) AS t FROM projection_thread_messages
        WHERE role='assistant' AND created_at >= ? AND created_at < ?) WHERE t <> ''`,
    [from, to],
  );

  progress("Reading turns", 0.45);
  const runs: Run[] = [];
  if (t.has("projection_turns")) {
    const c = columns(db, "projection_turns");
    const startCol = c.has("started_at") ? "started_at" : c.has("requested_at") ? "requested_at" : null;
    if (startCol) {
      const endCol = c.has("completed_at") ? "completed_at" : "NULL";
      const stateCol = c.has("state") ? "state" : c.has("status") ? "status" : "''";
      for (const r of db.all(
        `SELECT thread_id, ${startCol} AS s, ${endCol} AS e, ${stateCol} AS st FROM projection_turns WHERE ${startCol} >= ? AND ${startCol} < ?`,
        [from, to],
      )) {
        const tid = str(r.thread_id);
        runs.push({ threadId: tid, model: threadModel.get(tid) ?? "", provider: "", status: str(r.st), start: r.s ? str(r.s) : null, end: r.e ? str(r.e) : null });
      }
    }
  }
  if (runs.length === 0) {
    // No turn table: approximate one run per prompt so models still rank.
    for (const p of prompts) runs.push({ threadId: p.threadId, model: threadModel.get(p.threadId) ?? "", provider: "", status: "completed", start: null, end: null });
  }

  progress("Reading tool calls", 0.6);
  const items: Item[] = [];
  if (t.has("projection_thread_activities")) {
    const c = columns(db, "projection_thread_activities");
    if (c.has("kind") && c.has("created_at")) {
      const summary = c.has("summary") ? "summary" : "''";
      for (const r of db.all(
        `SELECT kind, ${summary} AS summary, created_at FROM projection_thread_activities WHERE created_at >= ? AND created_at < ?`,
        [from, to],
      )) {
        const kind = str(r.kind);
        const type = /command/i.test(kind) ? "command_execution" : /file/i.test(kind) ? "file_change" : /tool/i.test(kind) ? "dynamic_tool" : /error/i.test(kind) ? "error" : kind;
        items.push({ type, status: "completed", at: str(r.created_at), detail: str(r.summary), diff: "" });
      }
    }
  }

  let pullRequests = 0;
  if (t.has("projection_thread_pull_requests")) {
    pullRequests = count(db, "SELECT COUNT(*) FROM projection_thread_pull_requests WHERE linked_at >= ? AND linked_at < ?", [from, to]);
  }

  return { schema: "legacy", years, threads, threadCreated, prompts, agentWords, runs, items, subagents: 0, pullRequests, biggestContext: null, projects };
}

// ---------------------------------------------------------------------------
// aggregation

export function detectSchema(db: Db): "v2" | "legacy" | null {
  const t = tables(db);
  if (t.has("orchestration_v2_projection_messages") && count(db, "SELECT COUNT(*) FROM orchestration_v2_projection_messages") > 0) return "v2";
  if (t.has("projection_thread_messages") && t.has("projection_threads")) return "legacy";
  if (t.has("orchestration_v2_projection_messages")) return "v2";
  return null;
}

export class NotT3CodeError extends Error {
  constructor() {
    super("This doesn't look like a T3 Code database.");
  }
}

export function computeWrapped(db: Db, year: number | null | "latest" = "latest", progress: Progress = () => {}): Wrapped {
  const schema = detectSchema(db);
  if (!schema) throw new NotT3CodeError();
  const t = tables(db);

  let resolvedYear: number | null = year === "latest" ? null : year;
  if (year === "latest") {
    const probe =
      schema === "v2"
        ? yearsFrom(db, "SELECT DISTINCT CAST(substr(created_at,1,4) AS INTEGER) AS y FROM orchestration_v2_projection_messages WHERE role='user'")
        : yearsFrom(db, "SELECT DISTINCT CAST(substr(created_at,1,4) AS INTEGER) AS y FROM projection_thread_messages WHERE role='user'");
    resolvedYear = probe[0] ?? null;
  }

  const raw = schema === "v2" ? extractV2(db, t, resolvedYear, progress) : extractLegacy(db, t, resolvedYear, progress);
  progress("Computing stats", 0.9);
  const w = aggregate(raw, resolvedYear);
  progress("Done", 1);
  return w;
}

function aggregate(raw: Raw, year: number | null): Wrapped {
  const { prompts, runs, items, threads } = raw;

  // --- time of day / calendar ------------------------------------------------
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  const months = new Array(12).fill(0);
  const perDay = new Map<string, number>();
  const words = new Map<string, number>();
  const perThread = new Map<string, number>();
  const projectPrompts = new Map<string, number>();
  let promptWords = 0;
  let mobilePrompts = 0;
  const politeness = { please: 0, thanks: 0, sorry: 0 };
  const habits: Habits = {
    fixIt: 0,
    fixMentions: 0,
    avgPromptWords: 0,
    medianPromptWords: 0,
    longestPromptWords: 0,
    tinyPrompts: 0,
    questions: 0,
    exclamations: 0,
    shouting: 0,
    praise: 0,
    frustration: 0,
    continues: 0,
    ultrathink: 0,
    topOpener: null,
  };
  const wordCounts: number[] = [];
  const openers = new Map<string, number>();

  for (const p of prompts) {
    const d = new Date(p.at);
    if (Number.isNaN(d.getTime())) continue;
    hours[d.getHours()]++;
    weekdays[d.getDay()]++;
    months[d.getMonth()]++;
    bump(perDay, localDayKey(d));
    bump(perThread, p.threadId);
    const info = threads.get(p.threadId);
    if (info?.project && !NO_PROJECT.test(info.project)) bump(projectPrompts, info.project);
    if (p.mobile) mobilePrompts++;

    // Ignore pasted markup/code blocks when looking for your favourite words.
    const text = p.text.slice(0, 4000).toLowerCase().replace(/```[\s\S]*?(```|$)/g, " ").replace(/<[^>]*>/g, " ").replace(/https?:\/\/\S+/g, " ");
    const tokens = text.match(/[a-z][a-z'’-]{1,}/g) ?? [];
    const raw = p.text.trim();
    const nWords = raw ? raw.split(/\s+/).length : 0;
    promptWords += nWords;
    wordCounts.push(nWords);
    if (nWords > habits.longestPromptWords) habits.longestPromptWords = nWords;
    if (nWords > 0 && nWords <= 3) habits.tinyPrompts++;
    if (/\bfix (it|this|that|them|these)\b/.test(text)) habits.fixIt++;
    if (/\bfix(es|ed|ing)?\b/.test(text)) habits.fixMentions++;
    if (/\?\s*$|\?\s/.test(raw.slice(0, 2000))) habits.questions++;
    if (/!/.test(raw.slice(0, 2000))) habits.exclamations++;
    const letters = raw.slice(0, 2000).replace(/[^A-Za-z]/g, "");
    if (letters.length >= 8 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.7) habits.shouting++;
    if (/\b(perfect|awesome|amazing|love it|lgtm|looks (good|great)|nice work|great job|nailed it|beautiful)\b/.test(text)) habits.praise++;
    if (/\b(still (broken|not|doesn'?t|isn'?t|failing)|doesn'?t work|not working|wtf|why (is|does) (it|this) still|ugh|again\?)/.test(text)) habits.frustration++;
    if (/^(continue|keep going|go on|go ahead|proceed|carry on|do it|yes|yep|ok|okay)[.! ]*$/.test(text.trim())) habits.continues++;
    if (/^\s*ultrathink/.test(text)) habits.ultrathink++;
    const opener = /^[a-z][a-z']+/.exec(text.trim())?.[0];
    if (opener && opener.length > 1) bump(openers, opener);
    if (/\b(please|pls|plz)\b/.test(text)) politeness.please++;
    if (/\b(thanks|thank you|thx|ty)\b/.test(text)) politeness.thanks++;
    if (/\b(sorry|my bad|apologies)\b/.test(text)) politeness.sorry++;
    for (const tok of tokens) {
      const w = tok.replace(/['’-]+$/, "");
      if (w.length < 3 || STOPWORDS.has(w)) continue;
      bump(words, w);
    }
  }

  if (wordCounts.length) {
    const sorted = [...wordCounts].sort((a, b) => a - b);
    habits.avgPromptWords = promptWords / wordCounts.length;
    habits.medianPromptWords = sorted[Math.floor(sorted.length / 2)];
  }
  habits.topOpener = rank(openers, 1)[0] ?? null;

  let busiestDay: Wrapped["busiestDay"] = null;
  for (const [date, n] of perDay) if (!busiestDay || n > busiestDay.prompts) busiestDay = { date, prompts: n };

  const days = [...perDay.keys()].sort();
  let longestStreak = { days: 0, start: null as string | null, end: null as string | null };
  let runStart = 0;
  for (let i = 0; i < days.length; i++) {
    if (i > 0) {
      const prev = new Date(days[i - 1] + "T12:00:00");
      const cur = new Date(days[i] + "T12:00:00");
      if (Math.round((cur.getTime() - prev.getTime()) / 864e5) !== 1) runStart = i;
    }
    const len = i - runStart + 1;
    if (len > longestStreak.days) longestStreak = { days: len, start: days[runStart], end: days[i] };
  }

  let longestThread: Wrapped["longestThread"] = null;
  for (const [id, n] of perThread) {
    if (!longestThread || n > longestThread.prompts) longestThread = { title: threads.get(id)?.title || "Untitled thread", prompts: n };
  }

  // --- runs ------------------------------------------------------------------
  const models = new Map<string, number>();
  const providers = new Map<string, number>();
  const projectRuns = new Map<string, number>();
  let agentMs = 0;
  let longestRun: Wrapped["longestRun"] = null;
  let interrupts = 0;
  let failures = 0;
  const events: [number, number][] = [];
  for (const r of runs) {
    if (r.model) bump(models, r.model);
    if (r.provider) bump(providers, r.provider);
    const info = threads.get(r.threadId);
    if (info?.project && !NO_PROJECT.test(info.project)) bump(projectRuns, info.project);
    if (r.status === "interrupted" || r.status === "cancelled") interrupts++;
    if (r.status === "failed") failures++;
    if (r.start && r.end) {
      const s = Date.parse(r.start);
      const e = Date.parse(r.end);
      const ms = e - s;
      if (Number.isFinite(ms) && ms > 0 && ms < 864e5) {
        agentMs += ms;
        events.push([s, 1], [e, -1]);
        if (!longestRun || ms > longestRun.ms) longestRun = { ms, title: info?.title || "Untitled thread" };
      }
    }
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let live = 0;
  const peakParallel = { count: 0, at: null as string | null };
  for (const [at, delta] of events) {
    live += delta;
    if (live > peakParallel.count) {
      peakParallel.count = live;
      peakParallel.at = new Date(at).toISOString();
    }
  }

  // --- tool activity ---------------------------------------------------------
  const commands = new Map<string, number>();
  const tools = new Map<string, number>();
  const files = new Map<string, number>();
  const languages = new Map<string, number>();
  let commandCount = 0;
  let fileEdits = 0;
  let linesAdded = 0;
  let linesRemoved = 0;
  let webSearches = 0;
  let toolCalls = 0;
  let usageLimitHits = 0;
  for (const it of items) {
    switch (it.type) {
      case "command_execution": {
        commandCount++;
        toolCalls++;
        const name = commandName(it.detail);
        if (name) bump(commands, name);
        break;
      }
      case "dynamic_tool": {
        toolCalls++;
        const name = toolName(it.detail);
        if (name) bump(tools, name);
        break;
      }
      case "file_change": {
        fileEdits++;
        toolCalls++;
        if (it.detail) {
          const file = basename(it.detail);
          bump(files, file);
          const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase();
          const lang = ext ? LANGUAGES[ext] : undefined;
          if (lang) bump(languages, lang);
        }
        if (it.diff) {
          const [a, d] = diffLines(it.diff);
          linesAdded += a;
          linesRemoved += d;
        }
        break;
      }
      case "web_search":
        webSearches++;
        toolCalls++;
        break;
      case "error":
        if (/usage limit|rate limit/i.test(it.detail)) usageLimitHits++;
        break;
      case "run_interrupt_request":
        break;
    }
  }

  const projectScores = new Map<string, number>();
  for (const [p, n] of projectPrompts) bump(projectScores, p, n);
  if (projectScores.size === 0) for (const [p, n] of projectRuns) bump(projectScores, p, n);

  const first = prompts.find((p) => p.text.trim());
  const firstPrompt = first ? { text: first.text.trim().slice(0, 280), at: first.at } : null;

  const totals: Wrapped["totals"] = {
    threads: raw.threadCreated.length,
    prompts: prompts.length,
    promptWords,
    agentWords: raw.agentWords,
    runs: runs.length,
    agentMs,
    activeDays: perDay.size,
    subagents: raw.subagents,
    commands: commandCount,
    fileEdits,
    linesAdded,
    linesRemoved,
    webSearches,
    toolCalls,
    interrupts,
    failures,
    usageLimitHits,
    mobilePrompts,
    pullRequests: raw.pullRequests,
    projects: projectScores.size,
  };

  const w: Omit<Wrapped, "persona" | "traits"> = {
    year,
    schema: raw.schema,
    availableYears: raw.years,
    firstActivity: prompts[0]?.at ?? null,
    lastActivity: prompts[prompts.length - 1]?.at ?? null,
    totals,
    topProjects: rank(projectScores),
    models: rank(models, 6),
    providers: rank(providers, 4),
    topCommands: rank(commands, 5),
    topTools: rank(tools, 5),
    topFiles: rank(files, 5),
    languages: rank(languages, 5),
    topWords: rank(words, 8),
    hours,
    weekdays,
    months,
    busiestDay,
    longestStreak,
    longestRun,
    longestThread,
    peakParallel,
    biggestContext: raw.biggestContext,
    politeness,
    habits,
    languageCount: languages.size,
    firstPrompt,
  };
  const ranked = personas(w);
  return { ...w, persona: ranked[0], traits: ranked.slice(1, 4) };
}

// ---------------------------------------------------------------------------
// persona

type Base = Omit<Wrapped, "persona" | "traits">;

/** All personality types that apply, strongest first. The first is the headline. */
export function personas(w: Base): Persona[] {
  const t = w.totals;
  const h = w.habits;
  const prompts = Math.max(1, t.prompts);
  const late = w.hours.slice(0, 5).reduce((a, b) => a + b, 0) + w.hours[23];
  const early = w.hours.slice(5, 9).reduce((a, b) => a + b, 0);
  const weekend = w.weekdays[0] + w.weekdays[6];
  const modelTotal = w.models.reduce((a, b) => a + b.count, 0);
  const topModelShare = modelTotal ? w.models[0].count / modelTotal : 0;

  const P = (id: string, title: string, blurb: string): Persona => ({ id, title, blurb });
  const candidates: [number, Persona][] = [
    [t.subagents / prompts, P("conductor", "The Conductor", "You delegate. Subagents carried a big share of your work.")],
    [w.peakParallel.count >= 5 ? w.peakParallel.count / 10 : 0, P("multitasker", "The Multitasker", "Several agents at once, always switching between threads.")],
    [(late / prompts) * 2.2, P("night-owl", "The Night Owl", "A big share of your prompts went out after midnight.")],
    [(early / prompts) * 2.5, P("early-bird", "The Early Bird", "You got going early. Lots of prompts before 9 AM.")],
    [(weekend / prompts) * 1.6, P("weekend-warrior", "The Weekend Warrior", "Saturdays and Sundays were prime time.")],
    [(t.pullRequests / Math.max(1, t.threads)) * 3, P("shipper", "The Shipper", "A lot of your threads ended in a pull request.")],
    [h.avgPromptWords / 90, P("prompt-engineer", "The Prompt Engineer", "Long, detailed prompts. Your agents rarely had to guess.")],
    [h.avgPromptWords > 0 && h.medianPromptWords <= 8 ? (h.tinyPrompts / prompts) * 2.5 : 0, P("speedrunner", "The Speedrunner", "Short, sharp prompts. Why use ten words when three will do?")],
    [(t.interrupts / Math.max(1, t.runs)) * 4, P("director", "The Director", "You stop runs and redirect often. Lots of steering.")],
    [(h.fixMentions / prompts) * 3.5, P("vibe-coder", "The Vibe Coder", "“Fix it.” “Still broken.” “Fix it.” You vibe, the agents code.")],
    [(h.questions / prompts) * 1.8, P("curious", "The Curious One", "You ask your agents a lot of questions.")],
    [(h.praise / prompts) * 6, P("hype", "The Hype Person", "Generous with the compliments. Your agents feel appreciated.")],
    [(w.politeness.please / prompts) * 3, P("diplomat", "The Diplomat", "Please and thank you, every time. Very civilised.")],
    [(h.shouting / prompts) * 12, P("caps", "The Caps Lock Enjoyer", "SOMETIMES YOU JUST HAVE TO SAY IT LOUDER.")],
    [(h.frustration / prompts) * 6, P("survivor", "The Survivor", "Some bugs fought back. You won anyway.")],
    [(h.continues / prompts) * 5, P("green-light", "The Green Light", "“Continue.” “Yes.” “Do it.” You trust your agents.")],
    [w.languageCount >= 5 ? w.languageCount / 9 : 0, P("polyglot", "The Polyglot", "Your agents wrote code in a lot of languages.")],
    [w.models.length >= 5 ? w.models.length / 7 : 0, P("model-hopper", "The Model Hopper", "Always trying the newest model.")],
    [topModelShare > 0.75 && modelTotal > 20 ? topModelShare * 0.8 : 0, P("loyalist", "The Loyalist", "You found your model and stuck with it.")],
    [w.longestStreak.days / 25, P("marathoner", "The Marathoner", "Day after day after day. That streak is serious.")],
    [(t.mobilePrompts / prompts) * 6, P("on-the-go", "The On-the-Go Coder", "Bus, couch, queue at the shop. You prompt from your phone.")],
    [t.usageLimitHits / Math.max(1, t.activeDays), P("limit-tester", "The Limit Tester", "You found the usage limits. Repeatedly.")],
    [(h.ultrathink / prompts) * 10, P("deep-thinker", "The Deep Thinker", "When in doubt: ultrathink.")],
    [t.threads >= 10 && prompts / t.threads <= 2.5 ? (2.5 / Math.max(1, prompts / t.threads)) * 0.45 : 0, P("one-shotter", "The One-Shotter", "One prompt, one thread, done. Your agents get it first time.")],
    [t.threads >= 5 ? prompts / t.threads / 40 : 0, P("deep-diver", "The Deep Diver", "Long threads. You stay in one conversation until it's done.")],
    [t.projects >= 8 ? t.projects / 25 : 0, P("explorer", "The Explorer", "So many projects. Something new every week.")],
    [t.linesAdded > 2000 ? (t.linesRemoved / t.linesAdded) * 0.9 : 0, P("refactorer", "The Refactorer", "You deleted almost as much as you wrote. Clean code energy.")],
    [t.toolCalls > 500 ? (t.commands / t.toolCalls) * 0.8 : 0, P("terminal", "The Terminal Dweller", "Your agents live in the shell. git, grep, repeat.")],
    [0.3, P("builder", "The Builder", "Steady, consistent work across the whole year.")],
  ];
  return candidates
    .filter(([score]) => Number.isFinite(score))
    .sort((a, b) => b[0] - a[0])
    .filter(([score], i) => i === 0 || score >= 0.3)
    .map(([, p]) => p);
}
