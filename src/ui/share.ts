import type { Wrapped } from "../data/stats";
import { maskName, summaryStats } from "./slides";

const DISPLAY = '"Inter Tight Variable", "Inter Variable", system-ui, sans-serif';
const BODY = '"Inter Variable", system-ui, sans-serif';
const MONO = '"JetBrains Mono Variable", ui-monospace, Menlo, monospace';

const INK = "#111111";
const FG = "#f2f2f2";
const LINE = "rgba(242,242,242,0.18)";
const ACCENT = "#d4ff3a";

/** Renders a 1080×1920 story-sized PNG locally with <canvas>. No uploads. */
export async function renderShareImage(w: Wrapped, name: string, hideProjects: boolean): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`700 80px ${DISPLAY}`),
    document.fonts.load(`500 40px ${BODY}`),
    document.fonts.load(`500 28px ${MONO}`),
  ]).catch(() => {});
  const W = 1080;
  const H = 1920;
  const pad = 88;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  g.textBaseline = "alphabetic";

  g.fillStyle = INK;
  g.fillRect(0, 0, W, H);

  // header row
  const period = w.year ? String(w.year) : "ALL TIME";
  mono(g, 28, "rgba(242,242,242,0.7)");
  g.fillText("T3 CODE WRAPPED", pad, 150);
  g.textAlign = "right";
  g.fillText(period, W - pad, 150);
  g.textAlign = "left";
  rule(g, pad, 186, W - pad);

  // year, name, type
  g.fillStyle = ACCENT;
  g.font = `700 300px ${DISPLAY}`;
  g.letterSpacing = "-16px";
  g.fillText(w.year ? String(w.year) : "All", pad - 12, 480);
  g.letterSpacing = "-3px";
  g.fillStyle = FG;
  g.font = `700 96px ${DISPLAY}`;
  fitText(g, name || "Year in T3 Code", pad, 620, W - pad * 2);
  g.letterSpacing = "0px";
  g.fillStyle = "rgba(242,242,242,0.75)";
  g.font = `500 44px ${BODY}`;
  g.fillText(w.persona.title, pad, 690);

  // stats grid with hairlines
  const stats = summaryStats(w, hideProjects);
  const top = 780;
  const rowH = 190;
  const colW = (W - pad * 2) / 2;
  rule(g, pad, top, W - pad);
  stats.forEach(([label, value], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = pad + col * colW + (col ? 32 : 0);
    const y = top + row * rowH;
    mono(g, 24, "rgba(242,242,242,0.6)");
    g.fillText(label.toUpperCase(), x, y + 58);
    g.fillStyle = FG;
    g.letterSpacing = "-2px";
    let size = 76;
    do g.font = `700 ${size}px ${DISPLAY}`;
    while (g.measureText(value).width > colW - 48 && (size -= 4) > 40);
    fitText(g, value, x, y + 148, colW - 48);
    g.letterSpacing = "0px";
    rule(g, pad, y + rowH, W - pad);
  });
  g.fillStyle = LINE;
  g.fillRect(pad + colW, top, 2, rowH * 3);

  // top projects
  const listTop = top + rowH * 3 + 110;
  mono(g, 24, "rgba(242,242,242,0.6)");
  g.fillText("TOP PROJECTS", pad, listTop);
  w.topProjects.slice(0, 3).forEach((p, i) => {
    const y = listTop + 90 + i * 92;
    mono(g, 30, "rgba(242,242,242,0.55)");
    g.fillText(String(i + 1).padStart(2, "0"), pad, y);
    g.fillStyle = FG;
    g.font = `600 52px ${BODY}`;
    fitText(g, hideProjects ? maskName("", i) : p.name, pad + 90, y, W - pad * 2 - 90);
    rule(g, pad, y + 32, W - pad);
  });

  mono(g, 24, "rgba(242,242,242,0.5)");
  g.fillText("rexmhall09.github.io/t3code-wrapped", pad, H - 96);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not render image"))), "image/png"));
}

function mono(g: CanvasRenderingContext2D, size: number, color: string) {
  g.font = `500 ${size}px ${MONO}`;
  g.fillStyle = color;
  g.letterSpacing = "2px";
}

function rule(g: CanvasRenderingContext2D, x1: number, y: number, x2: number) {
  g.letterSpacing = "0px";
  g.fillStyle = LINE;
  g.fillRect(x1, y, x2 - x1, 2);
}

function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number) {
  let s = text;
  while (s.length > 1 && g.measureText(s).width > maxW) s = s.slice(0, -2) + "…";
  g.fillText(s, x, y);
}

export async function shareOrDownload(blob: Blob, year: number | null) {
  const file = new File([blob], `t3code-wrapped-${year ?? "all-time"}.png`, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ files: [file], title: "My T3 Code Wrapped" });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
