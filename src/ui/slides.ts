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

function countUp(value: number, format: (n: number) => string = fmt): HTMLElement {
  const el = h("span", { class: "count", text: format(value) });
  if (reducedMotion() || value <= 0) return el;
  el.textContent = format(0);
  el.dataset.countTo = String(value);
  (el as HTMLElement & { _fmt?: (n: number) => string })._fmt = format;
  return el;
}

/** Starts count-up animations inside a freshly shown slide. */
export function animateCounts(root: HTMLElement) {
  const els = root.querySelectorAll<HTMLElement & { _fmt?: (n: number) => string }>("[data-count-to]");
  els.forEach((el) => {
    const target = Number(el.dataset.countTo);
    const format = el._fmt ?? fmt;
    const start = performance.now();
    const dur = 1400;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 4);
      el.textContent = format(target * eased);
      if (t < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const kicker = (text: string) => h("p", { class: "kicker reveal", text });
const big = (...c: (Node | string)[]) => h("h2", { class: "big reveal" }, ...c);
const caption = (text: string) => h("p", { class: "caption reveal", text });
const frame = (...c: (Node | null | false)[]) => h("div", { class: "slide-body" }, ...c);

function ranked(items: { name: string; count: number }[], unit: string, opts: { mask?: boolean; pretty?: (s: string) => string } = {}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return h(
    "ol",
    { class: "ranked reveal" },
    ...items.map((item, i) =>
      h(
        "li",
        { style: { "--w": `${Math.max(6, (item.count / max) * 100)}%`, "--i": String(i) } },
        h("span", { class: "rank-num", text: String(i + 1) }),
        h(
          "span",
          { class: "rank-main" },
          h("span", { class: "rank-name", text: opts.mask ? maskName(item.name, i) : (opts.pretty ?? ((s) => s))(item.name) }),
          h("span", { class: "rank-bar" }),
        ),
        h("span", { class: "rank-count", text: `${compact(item.count)} ${unit}` }),
      ),
    ),
  );
}

export function maskName(_name: string, i: number) {
  return `Secret project #${i + 1}`;
}

function hourChart(hoursArr: number[]) {
  const max = Math.max(1, ...hoursArr);
  const peak = hoursArr.indexOf(max);
  const W = 240;
  const H = 120;
  const bw = W / 24;
  const bars = hoursArr.map((v, i) => {
    const rect = svg("rect", {
      x: i * bw + 1,
      y: H - (v / max) * (H - 4),
      width: bw - 2,
      height: Math.max(1.5, (v / max) * (H - 4)),
      rx: 2,
      class: i === peak ? "bar peak" : "bar",
    });
    // CSSOM (not a style attribute) so the strict CSP stays happy.
    rect.style.setProperty("--i", String(i));
    return rect;
  });
  const chart = svg("svg", { viewBox: `0 0 ${W} ${H + 16}`, class: "hour-chart reveal", role: "img", "aria-label": `Prompts by hour of day, peaking at ${hourLabel(peak)}` }, ...bars);
  for (const [i, label] of [
    [0, "12a"],
    [6, "6a"],
    [12, "12p"],
    [18, "6p"],
  ] as [number, string][]) {
    const t = svg("text", { x: i * bw + bw / 2, y: H + 13, class: "axis", "text-anchor": "middle" });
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
    h("div", { class: "split-bar" }, ...parts.map((p, i) => h("span", { class: `seg seg-${i}`, style: { "--w": `${(p.count / total) * 100}%` } }))),
    h(
      "div",
      { class: "split-legend" },
      ...parts.map((p, i) => h("span", {}, h("i", { class: `dot seg-${i}` }), `${prettyProvider(p.name)} · ${pct(p.count, total)}`)),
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
  const yearLabel = w.year ? String(w.year) : "All time";
  const slides: Slide[] = [];
  const add = (cond: unknown, s: Slide) => {
    if (cond) slides.push(s);
  };

  add(true, {
    id: "intro",
    theme: "ink",
    duration: 5000,
    render: (ctx) =>
      frame(
        h("div", { class: "intro-mark reveal", attrs: { "aria-hidden": "true" } }, h("span", { text: "T3" })),
        kicker(ctx.name ? `Hey ${ctx.name}.` : "Hey you."),
        big(w.year ? `${w.year} was a big year for you and your agents.` : "You and your agents have been busy."),
        caption("Let's look back at everything you built in T3 Code."),
      ),
  });

  add(t.prompts > 0, {
    id: "prompts",
    theme: "violet",
    duration: 6500,
    render: () =>
      frame(
        kicker(`In ${yearLabel.toLowerCase() === "all time" ? "total" : yearLabel}, you sent`),
        big(countUp(t.prompts), h("br"), h("span", { class: "unit", text: "prompts" })),
        caption(
          `Spread across ${fmt(t.threads)} threads and ${fmt(t.activeDays)} active days. That's ${fmt(t.promptWords)} words of pure intent.`,
        ),
        t.mobilePrompts > 0 ? h("p", { class: "pill reveal", text: `📱 ${fmt(t.mobilePrompts)} of them were sent from your phone.` }) : null,
      ),
  });

  add(t.agentWords > 0, {
    id: "agent-words",
    theme: "lime",
    duration: 6500,
    render: () =>
      frame(
        kicker("Your agents wrote back"),
        big(countUp(t.agentWords, compact), h("br"), h("span", { class: "unit", text: "words" })),
        caption(wordsComparison(t.agentWords)),
        t.promptWords > 0
          ? h("p", { class: "pill reveal", text: `For every word you typed, you got ${Math.max(1, Math.round(t.agentWords / Math.max(1, t.promptWords)))} back.` })
          : null,
      ),
  });

  add(t.agentMs > 60_000, {
    id: "time",
    theme: "orange",
    duration: 7000,
    render: () => {
      const hrs = hours(t.agentMs);
      return frame(
        kicker("Your agents spent"),
        big(countUp(hrs, (n) => fmt(n)), h("br"), h("span", { class: "unit", text: "hours working for you" })),
        caption(
          hrs >= 48
            ? `That's ${(hrs / 24).toFixed(1)} days of nonstop work, or about ${Math.round(hrs / 40)} full work weeks you didn't have to do.`
            : `Across ${fmt(t.runs)} runs. Time you got back for literally anything else.`,
        ),
        w.longestRun
          ? h("p", { class: "pill reveal" }, "Longest run: ", h("strong", { text: durationLabel(w.longestRun.ms) }), " on “", w.longestRun.title, "”")
          : null,
      );
    },
  });

  add(w.topProjects.length > 0, {
    id: "projects",
    theme: "pink",
    duration: 7500,
    render: (ctx) =>
      frame(
        kicker("Your top projects"),
        big(ctx.hideProjects ? "You kept busy." : w.topProjects[0].name),
        caption(ctx.hideProjects ? `${fmt(t.projects)} projects got your attention.` : `was your #1. ${fmt(t.projects)} projects got some love overall.`),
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
        kicker("Your most-played model"),
        big(prettyModel(top.name)),
        caption(`${pct(top.count, t.runs || total)} of your runs. You tried ${w.models.length === 6 ? "6+" : w.models.length} models this year.`),
        ranked(w.models.slice(0, 5), "runs", { pretty: prettyModel }),
        w.providers.length > 1 ? splitBar(w.providers) : null,
      );
    },
  });

  const peakHour = w.hours.indexOf(Math.max(...w.hours));
  const lateNight = w.hours.slice(0, 5).reduce((a, b) => a + b, 0);
  add(t.prompts > 0, {
    id: "clock",
    theme: "blue",
    duration: 7000,
    render: () =>
      frame(
        kicker("Your golden hour"),
        big(hourLabel(peakHour)),
        caption(
          lateNight > t.prompts * 0.1
            ? `${fmt(lateNight)} prompts went out between midnight and 5 AM. Your agents never sleep, and apparently neither do you.`
            : `That's when the prompts flowed. ${WEEKDAYS[w.weekdays.indexOf(Math.max(...w.weekdays))]}s were your busiest day of the week.`,
        ),
        hourChart(w.hours),
      ),
  });

  add(w.busiestDay, {
    id: "streak",
    theme: "red",
    duration: 7000,
    render: () => {
      const m = w.months.indexOf(Math.max(...w.months));
      return frame(
        kicker("Your biggest day"),
        big(dayLabel(w.busiestDay!.date)),
        caption(`${fmt(w.busiestDay!.prompts)} prompts in one day. ${MONTHS_LONG[m]} was your biggest month overall.`),
        w.year ? monthChart(w.months) : null,
        w.longestStreak.days > 1
          ? h(
              "p",
              { class: "pill reveal" },
              "🔥 Longest streak: ",
              h("strong", { text: `${w.longestStreak.days} days` }),
              ` (${shortDate(w.longestStreak.start!)} – ${shortDate(w.longestStreak.end!)})`,
            )
          : null,
      );
    },
  });

  add(t.toolCalls > 0, {
    id: "tools",
    theme: "ink",
    duration: 7000,
    render: () =>
      frame(
        kicker("Behind the scenes, your agents made"),
        big(countUp(t.toolCalls, compact), h("br"), h("span", { class: "unit", text: "tool calls" })),
        w.topCommands.length
          ? caption(`Including ${fmt(t.commands)} shell commands. Their favorite was “${w.topCommands[0].name}”.`)
          : caption("Reading, searching, running and fixing, all on your behalf."),
        w.topCommands.length ? ranked(w.topCommands, "runs", { pretty: (s) => `$ ${s}` }) : null,
      ),
  });

  add(t.linesAdded + t.linesRemoved > 0 || t.fileEdits > 0, {
    id: "code",
    theme: "lime",
    duration: 7000,
    render: () =>
      frame(
        kicker("Code shipped"),
        h(
          "div",
          { class: "diff reveal" },
          h("span", { class: "add" }, "+", countUp(t.linesAdded, compact)),
          h("span", { class: "del" }, "−", countUp(t.linesRemoved, compact)),
        ),
        caption(`lines across ${fmt(t.fileEdits)} file edits.${w.languages[0] ? ` Mostly ${w.languages[0].name}.` : ""}`),
        w.languages.length > 1 ? ranked(w.languages, "edits") : null,
        w.topFiles[0] && w.topFiles[0].count > 2 ? h("p", { class: "pill reveal" }, "Most-edited file: ", h("code", { text: w.topFiles[0].name })) : null,
      ),
  });

  add(w.peakParallel.count > 1 || t.subagents > 0, {
    id: "parallel",
    theme: "violet",
    duration: 7000,
    render: () =>
      frame(
        kicker("At your peak, you had"),
        big(countUp(Math.max(1, w.peakParallel.count)), h("br"), h("span", { class: "unit", text: "agents running at once" })),
        caption(
          t.subagents > 0
            ? `And your agents spawned ${fmt(t.subagents)} subagents of their own. It's agents all the way down.`
            : "Why wait for one agent when you can wait for several?",
        ),
        h(
          "div",
          { class: "agents reveal", attrs: { "aria-hidden": "true" } },
          ...Array.from({ length: Math.min(24, Math.max(1, w.peakParallel.count)) }, (_, i) => h("span", { style: { "--i": String(i) } })),
        ),
      ),
  });

  const funFacts: [string, string][] = [];
  if (w.politeness.please) funFacts.push(["Times you said please", fmt(w.politeness.please)]);
  if (w.politeness.thanks) funFacts.push(["Thank-yous", fmt(w.politeness.thanks)]);
  if (t.interrupts) funFacts.push(["Runs you stopped mid-thought", fmt(t.interrupts)]);
  if (t.usageLimitHits) funFacts.push(["Usage limits hit", fmt(t.usageLimitHits)]);
  if (t.webSearches) funFacts.push(["Web searches", fmt(t.webSearches)]);
  if (t.pullRequests) funFacts.push(["Threads with PRs", fmt(t.pullRequests)]);
  if (w.biggestContext) funFacts.push(["Biggest context window", `${compact(w.biggestContext)} tokens`]);
  if (w.longestThread) funFacts.push(["Longest thread", `${fmt(w.longestThread.prompts)} prompts`]);
  add(funFacts.length >= 2, {
    id: "fun",
    theme: "orange",
    duration: 8000,
    render: () =>
      frame(
        kicker("The little things"),
        big(w.politeness.please > 10 ? "You were polite." : "The fine print."),
        caption(w.politeness.please > 10 ? "When the robots take over, they'll remember." : "Some numbers that didn't fit anywhere else."),
        statGrid(funFacts.slice(0, 6)),
      ),
  });

  add(w.topWords.length >= 3, {
    id: "words",
    theme: "cyan",
    duration: 6500,
    render: () =>
      frame(
        kicker("Words you couldn't stop typing"),
        h(
          "div",
          { class: "word-cloud reveal" },
          ...w.topWords.slice(0, 8).map((word, i) => h("span", { style: { "--i": String(i), "--s": String(1 - i * 0.08) }, text: word.name })),
        ),
        caption(`You said “${w.topWords[0].name}” ${fmt(w.topWords[0].count)} times.`),
      ),
  });

  add(w.firstPrompt, {
    id: "first",
    theme: "pink",
    duration: 7500,
    render: () =>
      frame(
        kicker(`It all started on ${new Date(w.firstPrompt!.at).toLocaleDateString(undefined, { month: "long", day: "numeric" })} with`),
        h("blockquote", { class: "quote reveal", text: `“${truncate(w.firstPrompt!.text, 180)}”` }),
        caption("Look how far you've come."),
      ),
  });

  add(true, {
    id: "persona",
    theme: "red",
    duration: 8000,
    render: () =>
      frame(
        kicker("Your T3 Code personality"),
        h("div", { class: "persona-badge reveal", attrs: { "aria-hidden": "true" } }, h("span", { text: personaEmoji(w.persona.id) })),
        big(w.persona.title),
        caption(w.persona.blurb),
      ),
  });

  add(true, {
    id: "summary",
    theme: "ink",
    duration: 0,
    render: (ctx) => summaryCard(w, ctx),
  });

  return slides;
}

export function personaEmoji(id: string): string {
  return (
    {
      conductor: "🎼",
      multitasker: "🛰️",
      "night-owl": "🦉",
      "early-bird": "🌅",
      "weekend-warrior": "⚔️",
      shipper: "🚢",
      novelist: "📚",
      director: "🎬",
      builder: "🛠️",
    } as Record<string, string>
  )[id] ?? "✨";
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

function summaryCard(w: Wrapped, ctx: SlideContext) {
  const t = w.totals;
  const topProject = w.topProjects[0] ? (ctx.hideProjects ? "Secret project" : w.topProjects[0].name) : "-";
  const hide = h("input", { attrs: { type: "checkbox", id: "hide-projects" } });
  hide.checked = ctx.hideProjects;
  hide.addEventListener("change", () => ctx.onToggleHide(hide.checked));
  return frame(
    h(
      "div",
      { class: "summary reveal", attrs: { id: "summary-card" } },
      h(
        "div",
        { class: "summary-head" },
        h("span", { class: "summary-logo", text: "T3 Code Wrapped" }),
        h("span", { class: "summary-year", text: w.year ? String(w.year) : "All time" }),
      ),
      h("p", { class: "summary-name", text: ctx.name || "Your year" }),
      h("p", { class: "summary-persona" }, personaEmoji(w.persona.id), " ", w.persona.title),
      h(
        "dl",
        { class: "summary-grid" },
        ...(
          [
            ["Prompts", fmt(t.prompts)],
            ["Agent hours", fmt(hours(t.agentMs))],
            ["Top model", w.models[0] ? prettyModel(w.models[0].name) : "-"],
            ["Top project", topProject],
            ["Lines added", compact(t.linesAdded)],
            ["Peak parallel", `${Math.max(1, w.peakParallel.count)} agents`],
          ] as [string, string][]
        ).map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: v }))),
      ),
    ),
    h(
      "div",
      { class: "summary-actions" },
      h("button", { class: "btn btn-primary", attrs: { type: "button", "data-no-advance": "" }, on: { click: () => ctx.onShare() } }, "Save share image"),
      h("button", { class: "btn btn-ghost", attrs: { type: "button", "data-no-advance": "" }, on: { click: () => ctx.onRestart() } }, "Watch again"),
      h("label", { class: "toggle", attrs: { "data-no-advance": "" } }, hide, " Hide project names"),
    ),
  );
}
