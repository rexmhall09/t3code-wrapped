import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "./style.css";
import type { Wrapped } from "./data/stats";
import type { WorkerRequest, WorkerResponse } from "./data/worker";
import { demoWrapped } from "./demo";
import { buildSlides, type SlideContext } from "./ui/slides";
import { Story } from "./ui/story";
import { renderShareImage, shareOrDownload } from "./ui/share";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const els = {
  main: $("#main"),
  signin: $("#signin"),
  hero: $("#hero"),
  loading: $("#loading"),
  loadingLabel: $("#loading-label"),
  quip: $("#loading-quip"),
  bar: $("#progress-bar"),
  progress: $(".progress"),
  error: $("#signin-error"),
  drop: $("#dropzone"),
  input: $<HTMLInputElement>("#file-input"),
  name: $<HTMLInputElement>("#display-name"),
  years: $("#years"),
  yearButtons: $("#year-buttons"),
  path: $("#data-path"),
  pathHint: $("#path-hint"),
};

// ---------------------------------------------------------------------------
// path helper (OS tabs + copy)

const PATHS = {
  mac: "~/.t3/userdata/statev2.sqlite",
  win: "%USERPROFILE%\\.t3\\userdata\\statev2.sqlite",
} as const;

function setOs(os: keyof typeof PATHS) {
  els.path.textContent = PATHS[os];
  document.querySelectorAll<HTMLElement>(".os-tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.os === os)));
  const hint = els.pathHint;
  hint.replaceChildren();
  if (os === "mac") {
    hint.append("In the file picker press ");
    for (const k of ["⌘", "⇧", "G"]) {
      const kbd = document.createElement("kbd");
      kbd.textContent = k;
      hint.append(kbd);
    }
    hint.append(" and paste the path. Older versions name the file ");
  } else {
    hint.append("Paste the path into the file picker's “File name” box. Older versions name the file ");
  }
  const code = document.createElement("code");
  code.textContent = "state.sqlite";
  hint.append(code, ".");
}
document.querySelectorAll<HTMLElement>(".os-tab").forEach((t) => t.addEventListener("click", () => setOs(t.dataset.os as "mac" | "win")));
if (/Win/i.test(navigator.userAgent)) setOs("win");

$("#copy-path").addEventListener("click", async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  try {
    await navigator.clipboard.writeText(els.path.textContent ?? "");
    btn.textContent = "Copied!";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(els.path);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    btn.textContent = "Selected";
  }
  setTimeout(() => (btn.textContent = "Copy"), 1600);
});

// ---------------------------------------------------------------------------
// file selection

const SQLITE_MAGIC = "SQLite format 3\u0000";

async function classify(files: File[]): Promise<{ db: File | null; wal: File | null }> {
  let db: File | null = null;
  let wal: File | null = null;
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 16).arrayBuffer());
    const text = String.fromCharCode(...head);
    const magic = head.length >= 4 ? new DataView(head.buffer).getUint32(0) : 0;
    if (text === SQLITE_MAGIC) {
      if (!db || f.size > db.size) db = f;
    } else if (magic === 0x377f0682 || magic === 0x377f0683) {
      wal = f;
    }
  }
  return { db, wal };
}

function showError(msg: string) {
  els.error.textContent = msg;
  els.error.hidden = false;
}

async function handleFiles(list: FileList | File[] | null) {
  const files = [...(list ?? [])];
  els.error.hidden = true;
  if (!files.length) return;
  const { db, wal } = await classify(files);
  if (!db) {
    showError(
      wal
        ? "That's only the -wal file. Please also select statev2.sqlite from the same folder."
        : "That doesn't look like a SQLite database. Look for statev2.sqlite (or state.sqlite) in ~/.t3/userdata.",
    );
    return;
  }
  // Only pair a WAL with the database it belongs to.
  const pairedWal = wal && wal.name.replace(/-wal$/, "") === db.name ? wal : null;
  run(db, pairedWal, "latest");
}

els.input.addEventListener("change", () => {
  void handleFiles(els.input.files);
  els.input.value = "";
});
els.drop.addEventListener("click", () => els.input.click());
els.drop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    els.input.click();
  }
});
for (const ev of ["dragenter", "dragover"] as const) {
  els.drop.addEventListener(ev, (e) => {
    e.preventDefault();
    els.drop.classList.add("over");
  });
}
for (const ev of ["dragleave", "drop"] as const) {
  els.drop.addEventListener(ev, () => els.drop.classList.remove("over"));
}
els.drop.addEventListener("drop", (e) => {
  e.preventDefault();
  void handleFiles(e.dataTransfer?.files ?? null);
});
// Don't let a missed drop navigate the page away to the file.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

// ---------------------------------------------------------------------------
// analysis

const QUIPS = [
  "Counting every “please”…",
  "Measuring your 2 AM energy…",
  "Ranking your projects (no favorites, promise)…",
  "Asking your agents how they really feel…",
  "Tallying lines added (and the ones you deleted)…",
  "Reading page by page, straight from your disk…",
];

let worker: Worker | null = null;
let current: { db: File; wal: File | null } | null = null;

function setView(view: "home" | "loading" | "years") {
  els.loading.hidden = view !== "loading";
  els.years.hidden = view !== "years";
  els.hero.hidden = view !== "home";
  els.signin.hidden = view !== "home";
  document.querySelectorAll<HTMLElement>(".info").forEach((s) => (s.hidden = view !== "home"));
}

function run(db: File, wal: File | null, year: number | null | "latest") {
  current = { db, wal };
  setView("loading");
  window.scrollTo({ top: 0 });
  let quip = 0;
  els.quip.textContent = QUIPS[0];
  const quipTimer = window.setInterval(() => (els.quip.textContent = QUIPS[++quip % QUIPS.length]), 3200);
  const setProgress = (label: string, f: number) => {
    els.loadingLabel.textContent = label;
    els.bar.style.setProperty("--p", String(f));
    els.progress.setAttribute("aria-valuenow", String(Math.round(f * 100)));
  };
  setProgress("Unwrapping…", 0);

  worker?.terminate();
  worker = new Worker(new URL("./data/worker.ts", import.meta.url), { type: "module", name: "wrapped" });
  const finish = () => {
    clearInterval(quipTimer);
    worker?.terminate();
    worker = null;
  };
  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data;
    if (msg.type === "progress") setProgress(msg.label, msg.fraction);
    else if (msg.type === "done") {
      finish();
      onWrapped(msg.wrapped, year === "latest");
    } else if (msg.type === "error") {
      finish();
      setView("home");
      const friendly: Record<typeof msg.code, string> = {
        "not-t3": "That's a SQLite file, but not one from T3 Code. Look for statev2.sqlite in ~/.t3/userdata.",
        changed: "T3 Code changed the file while we were reading it. Quit T3 Code (or copy the file elsewhere) and try again.",
        corrupt:
          "The database looks half-written. That usually happens while T3 Code is running. Quit T3 Code and try again, or select both statev2.sqlite and statev2.sqlite-wal.",
        unknown: `Something went wrong while reading your data: ${msg.message}`,
      };
      showError(friendly[msg.code]);
      els.signin.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  worker.onerror = (e) => {
    finish();
    setView("home");
    showError(`Couldn't start the analyzer: ${e.message || "unknown error"}. Try an up-to-date Chrome, Edge, Firefox or Safari.`);
  };
  const req: WorkerRequest = { type: "compute", db, wal, year };
  worker.postMessage(req);
}

function onWrapped(w: Wrapped, wasLatest: boolean) {
  if (wasLatest && w.availableYears.length > 1) {
    setView("years");
    els.yearButtons.replaceChildren();
    const options: (number | null)[] = [...w.availableYears, null];
    for (const y of options) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-ghost btn-lg";
      b.textContent = y == null ? "All time" : String(y);
      b.addEventListener("click", () => (y === w.year ? play(w) : current && run(current.db, current.wal, y)));
      els.yearButtons.append(b);
    }
    return;
  }
  play(w);
}

// ---------------------------------------------------------------------------
// story

function play(w: Wrapped) {
  if (w.totals.prompts === 0 && w.totals.runs === 0) {
    setView("home");
    showError("We opened your T3 Code data, but couldn't find any activity for that period yet. Go build something!");
    return;
  }
  setView("home");
  document.body.classList.add("story-open");
  const ctx: SlideContext = {
    name: els.name.value.trim().slice(0, 40),
    hideProjects: false,
    onShare: async () => {
      try {
        const blob = await renderShareImage(w, ctx.name, ctx.hideProjects);
        await shareOrDownload(blob, w.year);
      } catch (e) {
        alert(`Couldn't create the image: ${(e as Error).message}`);
      }
    },
    onRestart: () => story.go(0),
    onToggleHide: (hide) => {
      ctx.hideProjects = hide;
      story.refresh();
    },
  };
  const story = new Story(buildSlides(w), ctx, () => {
    document.body.classList.remove("story-open");
    els.hero.scrollIntoView();
  });
  document.body.append(story.el);
  story.start();
}

$("#cta-demo").addEventListener("click", () => play(demoWrapped));
