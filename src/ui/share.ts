import type { Wrapped } from "../data/stats";
import { compact, fmt, hours, prettyModel } from "./format";
import { personaEmoji } from "./slides";

const DISPLAY = '"Bricolage Grotesque Variable", "Inter Variable", system-ui, sans-serif';
const BODY = '"Inter Variable", system-ui, sans-serif';

/** Renders a 1080×1920 story-sized PNG locally with <canvas>. No uploads. */
export async function renderShareImage(w: Wrapped, name: string, hideProjects: boolean): Promise<Blob> {
  await Promise.all([document.fonts.load(`800 80px ${DISPLAY}`), document.fonts.load(`500 40px ${BODY}`)]).catch(() => {});
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;

  // background
  g.fillStyle = "#0b0a12";
  g.fillRect(0, 0, W, H);
  const blob = (x: number, y: number, r: number, color: string) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  };
  blob(180, 260, 720, "rgba(139, 92, 246, 0.75)");
  blob(980, 760, 640, "rgba(236, 72, 153, 0.55)");
  blob(260, 1640, 760, "rgba(34, 211, 238, 0.45)");
  blob(960, 1820, 520, "rgba(190, 242, 100, 0.35)");

  const pad = 96;
  g.textBaseline = "alphabetic";
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.font = `700 40px ${BODY}`;
  g.fillText("T3 CODE WRAPPED", pad, 160);
  g.textAlign = "right";
  g.fillText(w.year ? String(w.year) : "ALL TIME", W - pad, 160);
  g.textAlign = "left";

  g.fillStyle = "#fff";
  g.font = `800 112px ${DISPLAY}`;
  wrapText(g, name || "My year in T3 Code", pad, 360, W - pad * 2, 118, 2);

  g.font = `600 52px ${BODY}`;
  g.fillStyle = "#e9d5ff";
  g.fillText(`${personaEmoji(w.persona.id)}  ${w.persona.title}`, pad, 560);

  const t = w.totals;
  const stats: [string, string][] = [
    ["Prompts", fmt(t.prompts)],
    ["Agent hours", fmt(hours(t.agentMs))],
    ["Top model", w.models[0] ? prettyModel(w.models[0].name) : "-"],
    ["Lines added", compact(t.linesAdded)],
    ["Tool calls", compact(t.toolCalls)],
    ["Peak parallel", `${Math.max(1, w.peakParallel.count)} agents`],
  ];
  const colW = (W - pad * 2 - 40) / 2;
  stats.forEach(([label, value], i) => {
    const x = pad + (i % 2) * (colW + 40);
    const y = 700 + Math.floor(i / 2) * 230;
    roundRect(g, x, y, colW, 200, 36);
    g.fillStyle = "rgba(255,255,255,0.09)";
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.7)";
    g.font = `600 34px ${BODY}`;
    g.fillText(label.toUpperCase(), x + 36, y + 66);
    g.fillStyle = "#fff";
    let size = 68;
    do g.font = `800 ${size}px ${DISPLAY}`;
    while (g.measureText(value).width > colW - 72 && (size -= 4) > 36);
    fitText(g, value, x + 36, y + 152, colW - 72);
  });

  const listY = 1440;
  g.fillStyle = "rgba(255,255,255,0.7)";
  g.font = `600 34px ${BODY}`;
  g.fillText("TOP PROJECTS", pad, listY);
  w.topProjects.slice(0, 3).forEach((p, i) => {
    const y = listY + 84 + i * 84;
    g.fillStyle = "#bef264";
    g.font = `800 56px ${DISPLAY}`;
    g.fillText(String(i + 1), pad, y);
    g.fillStyle = "#fff";
    g.font = `600 52px ${BODY}`;
    fitText(g, hideProjects ? `Secret project #${i + 1}` : p.name, pad + 70, y, W - pad * 2 - 70);
  });

  g.fillStyle = "rgba(255,255,255,0.55)";
  g.font = `500 30px ${BODY}`;
  g.fillText("rexmhall09.github.io/t3code-wrapped", pad, H - 90);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not render image"))), "image/png"));
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number) {
  let s = text;
  while (s.length > 1 && g.measureText(s).width > maxW) s = s.slice(0, -2) + "…";
  g.fillText(s, x, y);
}

function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    if (lines.length === maxLines - 1) {
      // Last allowed line: take everything that's left and ellipsize.
      line = [line, ...words.slice(i)].filter(Boolean).join(" ");
      break;
    }
    const test = line ? `${line} ${words[i]}` : words[i];
    if (g.measureText(test).width > maxW && line) {
      lines.push(line);
      line = words[i];
    } else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, maxLines).forEach((l, i) => fitText(g, l, x, y + i * lh, maxW));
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
