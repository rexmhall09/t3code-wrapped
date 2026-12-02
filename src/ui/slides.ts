import type { Wrapped } from "../data/stats";
import { h, svg, reducedMotion } from "./dom";
import {
  compact,
  dayLabel,
  durationLabel,
  fmt,
  hourLabel,
  hours,
  MONTHS,
  MONTHS_LONG,
  pct,
  prettyModel,
  prettyProvider,
  shortDate,
  WEEKDAYS,
  wordsComparison,
} from "./format";

export type Theme = "violet" | "lime" | "pink" | "orange" | "cyan" | "ink" | "red" | "blue";

export interface Slide {
  id: string;
  theme: Theme;
  /** ms before auto-advancing; 0 = never */
  duration: number;
  render(ctx: SlideContext): HTMLElement;
}

export interface SlideContext {
  name: string;
  hideProjects: boolean;
  onShare(): void;
  onRestart(): void;
  onToggleHide(hide: boolean): void;
}

// ---------------------------------------------------------------------------
// building blocks

type Fmt = (n: number) => string;

function countUp(value: number, format: Fmt = fmt): HTMLElement {
  const el = h("span", { class: "count", text: format(value) });
  if (reducedMotion() || value <= 0) return el;
  el.textContent = format(0);
  el.dataset.countTo = String(value);
  (el as HTMLElement & { _fmt?: Fmt })._fmt = format;
  return el;
}

/** Starts count-up animations inside a freshly shown slide. */
export function animateCounts(root: HTMLElement) {
  root.querySelectorAll<HTMLElement & { _fmt?: Fmt }>("[data-count-to]").forEach((el) => {
    const target = Number(el.dataset.countTo);
    const format = el._fmt ?? fmt;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1100);
      el.textContent = format(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const kicker = (text: string) => h("p", { class: "kicker reveal", text });
const big = (...c: (Node | string)[]) => h("h2", { class: "big reveal" }, ...c);
const caption = (text: string) => h("p", { class: "caption reveal", text });
const note = (...c: (Node | string)[]) => h("p", { class: "note reveal" }, ...c);
const strong = (text: string) => h("strong", { text });
const frame = (...c: (Node | null | false)[]) => h("div", { class: "slide-body" }, ...c);
const stat = (value: number, unit: string, format: Fmt = fmt) => big(countUp(value, format), h("span", { class: "unit", text: unit }));

function ranked(items: { name: string; count: number }[], unit: string, opts: { mask?: boolean; pretty?: (s: string) => string } = {}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return h(
    "ol",
    { class: "ranked reveal" },
    ...items.map((item, i) =>
      h(
        "li",
        {},
        h("span", { class: "rank-num", text: String(i + 1).padStart(2, "0") }),
        h("span", { class: "rank-main" }, h("span", { class: "rank-name", text: opts.mask ? maskName(item.name, i) : (opts.pretty ?? ((s) => s))(item.name) })),
        h("span", { class: "rank-count", text: `${compact(item.count)} ${unit}` }),
        h("span", { class: "rank-bar", style: { "--w": `${Math.max(4, (item.count / max) * 100)}%`, "--i": String(i) } }),
      ),
    ),
  );
}

export function maskName(_name: string, i: number) {
  return `Project ${String.fromCharCode(65 + i)}`;
}

function hourChart(hoursArr: number[]) {
  const max = Math.max(1, ...hoursArr);
  const peak = hoursArr.indexOf(max);
  const W = 240;
  const H = 110;
  const bw = W / 24;
  const bars = hoursArr.map((v, i) => {
    const rect = svg("rect", {
      x: i * bw + 1,
      y: H - (v / max) * H,
      width: bw - 2,
      height: Math.max(1, (v / max) * H),
      class: i === peak ? "bar peak" : "bar",
    });
    // CSSOM (not a style attribute) so the strict CSP stays happy.
    rect.style.setProperty("--i", String(i));
    return rect;
  });
  const chart = svg("svg", { viewBox: `0 0 ${W} ${H + 14}`, class: "hour-chart reveal", role: "img", "aria-label": `Prompts by hour of day, peaking at ${hourLabel(peak)}` }, ...bars);
  for (const [i, label] of [
    [0, "00"],
    [6, "06"],
    [12, "12"],
    [18, "18"],
    [23, "23"],
  ] as [number, string][]) {
    const t = svg("text", { x: i * bw + bw / 2, y: H + 12, class: "axis", "text-anchor": "middle" });
    t.textContent = label;
    chart.appendChild(t);
  }
  return chart;
}

function monthChart(months: number[]) {
  const max = Math.max(1, ...months);
  return h(
    "div",
    { class: "month-chart reveal", attrs: { role: "img", "aria-label": "Prompts per month" } },
    ...months.map((v, i) =>
      h(
        "div",
        { class: "month", style: { "--h": `${(v / max) * 100}%`, "--i": String(i) } },
        h("span", { class: v === max ? "mbar peak" : "mbar" }),
        h("span", { class: "mlabel", text: MONTHS[i][0] }),
      ),
    ),
  );
}

function splitBar(parts: { name: string; count: number }[]) {
  const total = parts.reduce((a, b) => a + b.count, 0) || 1;
  return h(
    "div",
    { class: "split reveal" },
    h("div", { class: "split-bar" }, ...parts.map((p, i) => h("span", { class: `seg seg-${i}`, style: { "--w": `calc(${(p.count / total) * 100}% - 2px)` } }))),
    h(
      "div",
      { class: "split-legend" },
      ...parts.map((p, i) => h("span", {}, h("i", { class: `dot seg-${i}` }), `${prettyProvider(p.name)} ${pct(p.count, total)}`)),
    ),
  );
}

function statGrid(items: [string, string][]) {
  return h(
    "dl",
    { class: "stat-grid reveal" },
    ...items.map(([label, value]) => h("div", {}, h("dt", { text: label }), h("dd", { text: value }))),
  );
}

// ---------------------------------------------------------------------------
// slides

export function buildSlides(w: Wrapped): Slide[] {
  const t = w.totals;
  const period = w.year ? String(w.year) : "all time";
  const slides: Slide[] = [];
  const add = (cond: unknown, s: Slide) => {
    if (cond) slides.push(s);
  };

  add(true, {
    id: "intro",
    theme: "ink",
    duration: 4500,
    render: (ctx) =>
      frame(
        h("p", { class: "intro-year reveal", text: w.year ? String(w.year) : "All" }),
        big(ctx.name ? `${ctx.name}, here's your year in T3 Code.` : "Your year in T3 Code."),
        caption("What you and your agents got done, in numbers."),
      ),
  });

  add(t.prompts > 0, {
    id: "prompts",
    theme: "violet",
    duration: 6000,
    render: () =>
      frame(
        kicker("Prompts sent"),
        stat(t.prompts, "prompts"),
        caption(`Across ${fmt(t.threads)} threads on ${fmt(t.activeDays)} different days, ${fmt(t.promptWords)} words in total.`),
        t.mobilePrompts > 0 ? note(strong(fmt(t.mobilePrompts)), " of them were sent from your phone.") : null,
      ),
  });

  add(t.agentWords > 0, {
    id: "agent-words",
    theme: "lime",
    duration: 6000,
    render: () =>
      frame(
        kicker("Words written back"),
        stat(t.agentWords, "words from your agents", compact),
        caption(wordsComparison(t.agentWords)),
        t.promptWords > 0 ? note("About ", strong(fmt(Math.max(1, Math.round(t.agentWords / Math.max(1, t.promptWords))))), " words back for every word you typed.") : null,
      ),
  });

  add(t.agentMs > 60_000, {
    id: "time",
    theme: "orange",
    duration: 6500,
    render: () => {
      const hrs = hours(t.agentMs);
      return frame(
        kicker("Agent hours"),
        stat(hrs, "hours of agent work"),
        caption(hrs >= 48 ? `${(hrs / 24).toFixed(1)} days of continuous work across ${fmt(t.runs)} runs.` : `Across ${fmt(t.runs)} runs.`),
        w.longestRun ? note("Longest run: ", strong(durationLabel(w.longestRun.ms)), ", “", w.longestRun.title, "”") : null,
      );
    },
  });

  add(w.topProjects.length > 0, {
    id: "projects",
    theme: "pink",
    duration: 7000,
    render: (ctx) =>
      frame(
        kicker("Top projects"),
        big(ctx.hideProjects ? maskName("", 0) : w.topProjects[0].name),
        caption(`Your most-prompted project, out of ${fmt(t.projects)}.`),
        ranked(w.topProjects, "prompts", { mask: ctx.hideProjects }),
      ),
  });

  add(w.models.length > 0, {
    id: "models",
    theme: "cyan",
    duration: 7000,
    render: () => {
      const top = w.models[0];
      const total = w.models.reduce((a, b) => a + b.count, 0);
      return frame(
        kicker("Top model"),
        big(prettyModel(top.name)),
        caption(`${pct(top.count, t.runs || total)} of your runs. ${w.models.length >= 6 ? "6+" : w.models.length} models used in total.`),
        ranked(w.models.slice(0, 5), "runs", { pretty: prettyModel }),
        w.providers.length > 1 ? splitBar(w.providers) : null,
      );
    },
  });

  const peakHour = w.hours.indexOf(Math.max(...w.hours));
  const lateNight = w.hours.slice(0, 5).reduce((a, b) => a + b, 0);
  const busiestWeekday = WEEKDAYS[w.weekdays.indexOf(Math.max(...w.weekdays))];
  add(t.prompts > 0, {
    id: "clock",
    theme: "blue",
    duration: 6500,
    render: () =>
      frame(
        kicker("Peak hour"),
        big(hourLabel(peakHour)),
        caption(
          lateNight > t.prompts * 0.1
            ? `${fmt(lateNight)} prompts went out between midnight and 5 AM.`
            : `Your busiest hour of the day. ${busiestWeekday} was your busiest day of the week.`,
        ),
        hourChart(w.hours),
      ),
  });

  add(w.busiestDay, {
    id: "streak",
    theme: "red",
    duration: 6500,
    render: () => {
      const m = w.months.indexOf(Math.max(...w.months));
      return frame(
        kicker("Busiest day"),
        big(dayLabel(w.busiestDay!.date)),
        caption(`${fmt(w.busiestDay!.prompts)} prompts in a single day. ${MONTHS_LONG[m]} was your busiest month.`),
        w.year ? monthChart(w.months) : null,
        w.longestStreak.days > 1
          ? note("Longest streak: ", strong(`${w.longestStreak.days} days`), `, ${shortDate(w.longestStreak.start!)} to ${shortDate(w.longestStreak.end!)}.`)
          : null,
      );
    },
  });

  add(t.toolCalls > 0, {
    id: "tools",
    theme: "ink",
    duration: 6500,
    render: () =>
      frame(
        kicker("Tool calls"),
        stat(t.toolCalls, "tool calls", compact),
        caption(w.topCommands.length ? `Including ${fmt(t.commands)} shell commands. These ran the most:` : "Reading, searching, running and editing on your behalf."),
        w.topCommands.length ? ranked(w.topCommands, "runs") : null,
      ),
  });

  add(t.linesAdded + t.linesRemoved > 0 || t.fileEdits > 0, {
    id: "code",
    theme: "lime",
    duration: 6500,
    render: () =>
      frame(
        kicker("Lines changed"),
        h(
          "div",
          { class: "diff reveal" },
          h("span", { class: "add" }, "+", countUp(t.linesAdded, compact)),
          h("span", { class: "del" }, "−", countUp(t.linesRemoved, compact)),
        ),
        caption(`Across ${fmt(t.fileEdits)} file edits.${w.languages[0] ? ` Mostly ${w.languages[0].name}.` : ""}`),
        w.languages.length > 1 ? ranked(w.languages, "edits") : null,
      ),
  });

  add(w.peakParallel.count > 1 || t.subagents > 0, {
    id: "parallel",
    theme: "violet",
    duration: 6500,
    render: () =>
      frame(
        kicker("Peak parallel"),
        stat(Math.max(1, w.peakParallel.count), "agents running at once"),
        caption(t.subagents > 0 ? `Your agents also spawned ${fmt(t.subagents)} subagents.` : "The most runs you had going at the same moment."),
        h(
          "div",
          { class: "agents reveal", attrs: { "aria-hidden": "true" } },
          ...Array.from({ length: Math.min(24, Math.max(1, w.peakParallel.count)) }, (_, i) => h("span", { style: { "--i": String(i) } })),
        ),
      ),
  });

  const facts: [string, string][] = [];
  if (w.politeness.please) facts.push(["Said please", fmt(w.politeness.please)]);
  if (w.politeness.thanks) facts.push(["Said thanks", fmt(w.politeness.thanks)]);
  if (t.interrupts) facts.push(["Runs stopped", fmt(t.interrupts)]);
  if (t.usageLimitHits) facts.push(["Usage limits hit", fmt(t.usageLimitHits)]);
  if (t.webSearches) facts.push(["Web searches", fmt(t.webSearches)]);
  if (t.pullRequests) facts.push(["Threads with PRs", fmt(t.pullRequests)]);
  if (w.biggestContext) facts.push(["Largest context", `${compact(w.biggestContext)} tok`]);
  if (w.longestThread) facts.push(["Longest thread", `${fmt(w.longestThread.prompts)} prompts`]);
  add(facts.length >= 2, {
    id: "fun",
    theme: "orange",
    duration: 7000,
    render: () => frame(kicker("Also"), big("The rest of the numbers."), statGrid(facts.slice(0, 8))),
  });

  add(w.topWords.length >= 3, {
    id: "words",
    theme: "cyan",
    duration: 6000,
    render: () =>
      frame(
        kicker("Most-used words"),
        big(`“${w.topWords[0].name}”`),
        caption(`${fmt(w.topWords[0].count)} times. Common words like “the” and “please” excluded.`),
        ranked(w.topWords.slice(1, 6), "times"),
      ),
  });

  add(w.firstPrompt, {
    id: "first",
    theme: "pink",
    duration: 7000,
    render: () =>
      frame(
        kicker(`First prompt · ${new Date(w.firstPrompt!.at).toLocaleDateString(undefined, { month: "long", day: "numeric" })}`),
        h("blockquote", { class: "quote reveal", text: `“${truncate(w.firstPrompt!.text, 180)}”` }),
        caption("Where your year started."),
      ),
  });

  add(true, {
    id: "persona",
    theme: "red",
    duration: 7000,
    render: () => frame(kicker("Your type"), big(w.persona.title), caption(w.persona.blurb)),
  });

  add(true, {
    id: "summary",
    theme: "ink",
    duration: 0,
    render: (ctx) => summaryCard(w, ctx, period),
  });

  return slides;
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export function summaryStats(w: Wrapped, hideProjects: boolean): [string, string][] {
  const t = w.totals;
  return [
    ["Prompts", fmt(t.prompts)],
    ["Agent hours", fmt(hours(t.agentMs))],
    ["Top model", w.models[0] ? prettyModel(w.models[0].name) : "-"],
    ["Top project", w.topProjects[0] ? (hideProjects ? maskName("", 0) : w.topProjects[0].name) : "-"],
    ["Lines added", compact(t.linesAdded)],
    ["Peak parallel", `${Math.max(1, w.peakParallel.count)} agents`],
  ];
}

function summaryCard(w: Wrapped, ctx: SlideContext, period: string) {
  const hide = h("input", { attrs: { type: "checkbox", id: "hide-projects" } });
  hide.checked = ctx.hideProjects;
  hide.addEventListener("change", () => ctx.onToggleHide(hide.checked));
  return frame(
    h(
      "div",
      { class: "summary reveal", attrs: { id: "summary-card" } },
      h("div", { class: "summary-head" }, h("span", { text: "T3 Code Wrapped" }), h("span", { text: period })),
      h("p", { class: "summary-name", text: ctx.name || "Your year" }),
      h("p", { class: "summary-persona", text: w.persona.title }),
      h("dl", { class: "summary-grid" }, ...summaryStats(w, ctx.hideProjects).map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: v })))),
    ),
    h(
      "div",
      { class: "summary-actions reveal" },
      h("button", { class: "btn btn-primary", attrs: { type: "button" }, on: { click: () => ctx.onShare() } }, "Save image"),
      h("button", { class: "btn btn-secondary", attrs: { type: "button" }, on: { click: () => ctx.onRestart() } }, "Replay"),
      h("label", { class: "toggle" }, hide, "Hide project names"),
    ),
  );
}
