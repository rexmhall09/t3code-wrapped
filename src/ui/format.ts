const nf = new Intl.NumberFormat();
const cf = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

export const fmt = (n: number) => nf.format(Math.round(n));
export const compact = (n: number) => (n < 10000 ? fmt(n) : cf.format(n));

export function hours(ms: number): number {
  return ms / 36e5;
}

export function durationLabel(ms: number): string {
  const mins = Math.round(ms / 6e4);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function hourLabel(h: number): string {
  const suffix = h < 12 ? "AM" : "PM";
  const v = h % 12 === 0 ? 12 : h % 12;
  return `${v} ${suffix}`;
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

export function shortDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** `claude-fable-5-2` -> `Claude Fable 5.2`, `gpt-6.1-sol` -> `GPT-6.1 Sol`. */
export function prettyModel(id: string): string {
  if (!id) return "Unknown";
  const s = id.replace(/\[.*?\]$/, "").replace(/-\d{8}$/, "");
  const gpt = /^gpt-([\d.]+)(?:-(.+))?$/i.exec(s);
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? " " + titleCase(gpt[2].replace(/-/g, " ")) : ""}`;
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/i.exec(s);
  if (claude) return `Claude ${titleCase(claude[1])} ${claude[2]}${claude[3] ? "." + claude[3] : ""}`;
  return s
    .split(/[-_]/)
    .map((p) => (/^\d/.test(p) ? p : titleCase(p)))
    .join(" ");
}

export function prettyProvider(id: string): string {
  const map: Record<string, string> = { claudeAgent: "Claude", claude: "Claude", codex: "Codex", opencode: "OpenCode", cursor: "Cursor", gemini: "Gemini" };
  return map[id] ?? titleCase(id);
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function wordsComparison(words: number): string {
  const books: [number, string][] = [
    [587_287, "War and Peace"],
    [455_125, "The Lord of the Rings"],
    [183_858, "Moby-Dick"],
    [76_944, "Harry Potter and the Philosopher's Stone"],
    [47_094, "The Great Gatsby"],
  ];
  for (const [n, title] of books) {
    if (words >= n) {
      const x = words / n;
      return x >= 1.95 ? `That's ${x.toFixed(1)}× ${title}.` : `That's longer than ${title}.`;
    }
  }
  const pages = Math.max(1, Math.round(words / 250));
  return pages === 1 ? "That's about a page of text." : `That's ${pages} pages of text.`;
}

export function pct(part: number, total: number): string {
  if (!total) return "0%";
  const p = (part / total) * 100;
  return p < 1 ? "<1%" : `${Math.round(p)}%`;
}
