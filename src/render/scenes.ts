import type { Wrapped } from "../data/stats";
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
} from "../ui/format";
import {
  BODY,
  clamp,
  DISPLAY,
  drawBackground,
  drawChrome,
  drawItems,
  easeBack,
  easeOut,
  ellipsize,
  font,
  measureItems,
  metrics,
  MONO,
  prog,
  rng,
  roundRect,
  THEMES,
  type Background,
  type Frame,
  type Item,
  type ThemeName,
} from "./engine";

export interface Visual {
  /** preferred width / height */
  aspect: number;
  draw(f: Frame, x: number, y: number, w: number, h: number, delay: number): void;
}

export interface Scene {
  id: string;
  /** short name shown in the export picker */
  title: string;
  theme: ThemeName;
  /** seconds */
  duration: number;
  /** plain-text description for screen readers */
  alt: string;
  bg: Background;
  items?: Item[];
  visual?: Visual;
  /** draws everything itself instead of the default text + visual layout */
  custom?: (f: Frame) => void;
}

export interface SceneOptions {
  name: string;
  hideProjects: boolean;
}

export const maskName = (i: number) => `Project ${String.fromCharCode(65 + i)}`;
const SITE = "rexmhall09.github.io/t3code-wrapped";

// ---------------------------------------------------------------------------
// rendering

export interface RenderOptions {
  W: number;
  H: number;
  t: number;
  motion: boolean;
  live: boolean;
  index: number;
  total: number;
  label: string;
  name: string;
}

export function renderScene(g: CanvasRenderingContext2D, scene: Scene, o: RenderOptions) {
  const f: Frame = { g, W: o.W, H: o.H, t: o.t, theme: THEMES[scene.theme], motion: o.motion, live: o.live, index: o.index, total: o.total, label: o.label, name: o.name, m: metrics(o.W, o.H) };
  g.save();
  g.fillStyle = f.theme.bg;
  g.fillRect(0, 0, f.W, f.H);
  drawBackground(f, scene.bg);
  if (scene.custom) scene.custom(f);
  else defaultLayout(f, scene);
  drawChrome(f, o.live ? o.name : SITE);
  g.restore();
}

function contentBox(f: Frame) {
  const { m, H } = f;
  const top = m.chrome * 1.7;
  const bottom = m.chrome * 1.5;
  return { top, avail: H - top - bottom };
}

function defaultLayout(f: Frame, scene: Scene) {
  const { W, m } = f;
  const items = scene.items ?? [];
  const { top, avail } = contentBox(f);
  const v = scene.visual;
  if (!v) {
    const colW = m.landscape ? Math.min(W * 0.66, W - m.pad * 2) : W - m.pad * 2;
    const { laid, h } = measureItems(f, items, colW);
    drawItems(f, laid, m.pad, top + Math.max(0, (avail - h) / 2), colW);
    return;
  }
  if (m.landscape) {
    const textW = W * 0.45 - m.pad;
    const { laid, h } = measureItems(f, items, textW);
    const { delay } = drawItems(f, laid, m.pad, top + Math.max(0, (avail - h) / 2), textW);
    const vx = W * 0.52;
    const vw = W - vx - m.pad;
    const vh = Math.min(avail, vw / v.aspect);
    v.draw(f, vx, top + (avail - vh) / 2, vw, vh, Math.min(delay, 0.7));
    return;
  }
  const colW = W - m.pad * 2;
  const gap = m.u * 6;
  const { laid, h } = measureItems(f, items, colW);
  const vh = Math.max(avail * 0.18, Math.min(colW / v.aspect, avail - h - gap));
  const total = h + gap + vh;
  const y0 = top + Math.max(0, (avail - total) / 2);
  const { delay } = drawItems(f, laid, m.pad, y0, colW);
  const vw = Math.min(colW, vh * v.aspect * 1.4);
  v.draw(f, m.pad, y0 + h + gap, vw, vh, Math.min(delay, 0.8));
}

// ---------------------------------------------------------------------------
// visuals

function ranked(rows: { name: string; count: number }[], unit: string, opts: { log?: boolean; fmt?: (n: number) => string } = {}): Visual {
  const n = Math.max(1, rows.length);
  return {
    aspect: 3.4 / (n * 0.42),
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const rowH = h / n;
      const size = Math.min(rowH * 0.36, f.m.u * 4);
      const val = (c: number) => (opts.log ? Math.log10(c + 1) : c);
      const max = Math.max(1e-9, ...rows.map((r) => val(r.count)));
      rows.forEach((r, i) => {
        const p = easeOut(prog(f, delay + i * 0.09, 0.5));
        const base = y + rowH * (i + 1) - rowH * 0.28;
        g.save();
        g.globalAlpha = p;
        g.fillStyle = theme.fg;
        font(g, MONO, 500, size * 0.78);
        g.globalAlpha = p * 0.65;
        g.fillText(String(i + 1).padStart(2, "0"), x, base);
        g.globalAlpha = p;
        const label = `${(opts.fmt ?? compact)(r.count)} ${r.count === 1 ? unit.replace(/s$/, "") : unit}`;
        font(g, MONO, 500, size * 0.78);
        const lw = g.measureText(label).width;
        g.textAlign = "right";
        g.globalAlpha = p * 0.8;
        g.fillText(label, x + w, base);
        g.textAlign = "left";
        g.globalAlpha = p;
        font(g, BODY, 600, size);
        g.fillText(ellipsize(g, r.name, w - size * 2.6 - lw - size), x + size * 2.4, base);
        // rule + bar
        g.fillStyle = theme.fga(0.22);
        g.fillRect(x, base + rowH * 0.18, w, Math.max(1, size * 0.06));
        g.fillStyle = theme.fg;
        const bp = easeOut(prog(f, delay + 0.25 + i * 0.09, 0.9));
        g.fillRect(x, base + rowH * 0.18 - size * 0.04, Math.max(size * 0.3, (val(r.count) / max) * w) * bp, Math.max(2, size * 0.14));
        g.restore();
      });
    },
  };
}

function barChart(values: number[], labels: (i: number) => string | null, aspect: number): Visual {
  return {
    aspect,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const max = Math.max(1, ...values);
      const peak = values.indexOf(max);
      const labelH = f.m.u * 4;
      const ch = h - labelH;
      const bw = w / values.length;
      values.forEach((v, i) => {
        const p = easeOut(prog(f, delay + i * (0.6 / values.length), 0.6));
        const bh = Math.max(2, (v / max) * ch) * p;
        g.fillStyle = i === peak ? theme.accent : theme.fga(0.38);
        g.fillRect(x + i * bw + bw * 0.12, y + ch - bh, bw * 0.76, bh);
        const label = labels(i);
        if (label) {
          font(g, MONO, 500, f.m.u * 2.2);
          g.fillStyle = theme.fga(0.7);
          g.textAlign = "center";
          g.fillText(label, x + i * bw + bw / 2, y + h - f.m.u * 0.6);
          g.textAlign = "left";
        }
      });
    },
  };
}

function statGrid(pairs: [string, string][]): Visual {
  const rows = Math.ceil(pairs.length / 2);
  return {
    aspect: 2.2 / (rows * 0.5),
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const rowH = h / rows;
      const colW = w / 2;
      const size = Math.min(rowH * 0.42, f.m.u * 7);
      pairs.forEach(([label, value], i) => {
        const p = easeOut(prog(f, delay + i * 0.1, 0.5));
        const cx = x + (i % 2) * colW + (i % 2 ? size * 0.5 : 0);
        const cy = y + Math.floor(i / 2) * rowH;
        g.save();
        g.globalAlpha = p;
        g.fillStyle = theme.fga(0.25);
        g.fillRect(x + (i % 2) * colW, cy, colW, Math.max(1, size * 0.03));
        if (i % 2) g.fillRect(x + colW, cy, Math.max(1, size * 0.03), rowH);
        font(g, MONO, 500, size * 0.32, size * 0.02);
        g.fillStyle = theme.fga(0.75);
        g.fillText(label.toUpperCase(), cx, cy + rowH * 0.32);
        font(g, DISPLAY, 700, size, -size * 0.03);
        g.fillStyle = theme.fg;
        g.fillText(ellipsize(g, value, colW - size * 0.8), cx, cy + rowH * 0.32 + size * 1.05 + (1 - p) * size * 0.3);
        g.restore();
      });
    },
  };
}

function agentGrid(count: number): Visual {
  const n = Math.min(40, Math.max(1, count));
  const cols = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(n * 2))));
  const rows = Math.ceil(n / cols);
  return {
    aspect: cols / rows,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const cell = Math.min(w / cols, h / rows);
      for (let i = 0; i < n; i++) {
        const p = easeBack(prog(f, delay + i * 0.06, 0.4));
        const blink = f.motion ? 0.75 + 0.25 * Math.sin(f.t * 3 + i * 1.7) : 1;
        const s = cell * 0.78 * clamp(p, 0, 1.2);
        const cx = x + (i % cols) * cell + cell / 2;
        const cy = y + Math.floor(i / cols) * cell + cell / 2;
        g.fillStyle = theme.accent;
        g.globalAlpha = clamp(p) * blink;
        g.fillRect(cx - s / 2, cy - s / 2, s, s);
      }
      g.globalAlpha = 1;
    },
  };
}

/** Tally marks, in groups of five, drawn stroke by stroke. */
function tally(count: number, perMark = 1): Visual {
  const marks = Math.min(100, Math.max(1, Math.round(count / perMark)));
  const groups = Math.ceil(marks / 5);
  const cols = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(groups * 2.5))));
  const rows = Math.ceil(groups / cols);
  return {
    aspect: (cols * 1.2) / (rows * 1.1),
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const gw = w / cols;
      const gh = Math.min(h / rows, gw * 1.1);
      g.strokeStyle = theme.fg;
      g.lineCap = "round";
      g.lineWidth = Math.max(2, gw * 0.07);
      const per = Math.min(0.05, 2.4 / marks);
      for (let i = 0; i < marks; i++) {
        const gi = Math.floor(i / 5);
        const k = i % 5;
        const gx = x + (gi % cols) * gw + gw * 0.12;
        const gy = y + Math.floor(gi / cols) * gh + gh * 0.15;
        const p = easeOut(prog(f, delay + i * per, 0.18));
        if (p <= 0) continue;
        g.beginPath();
        if (k < 4) {
          const lx = gx + k * gw * 0.17;
          g.moveTo(lx, gy);
          g.lineTo(lx, gy + gh * 0.7 * p);
        } else {
          g.moveTo(gx - gw * 0.06, gy + gh * 0.55);
          g.lineTo(gx - gw * 0.06 + gw * 0.66 * p, gy + gh * 0.55 - gh * 0.42 * p);
        }
        g.stroke();
      }
    },
  };
}

/** A tiny terminal where the prompt gets typed over and over. */
function terminal(line: string, count: number): Visual {
  return {
    aspect: 1.45,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const bar = h * 0.11;
      g.save();
      roundRect(g, x, y, w, h, f.m.u * 1.6);
      g.fillStyle = "#0f0f0f";
      g.fill();
      g.clip();
      g.fillStyle = "#1d1d1d";
      g.fillRect(x, y, w, bar);
      ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => {
        g.fillStyle = c;
        g.beginPath();
        g.arc(x + bar * (0.55 + i * 0.5), y + bar / 2, bar * 0.14, 0, Math.PI * 2);
        g.fill();
      });
      const size = Math.min(h * 0.075, f.m.u * 3.4);
      font(g, MONO, 500, size);
      const lineH = size * 1.55;
      const capacity = Math.floor((h - bar - size) / lineH);
      const shown = f.motion ? Math.min(count, Math.floor(clamp((f.t - delay) / 3.2) * Math.min(count, 60)) + 1) : Math.min(count, capacity);
      const first = Math.max(0, shown - capacity);
      for (let i = first; i < shown; i++) {
        const ly = y + bar + size * 1.2 + (i - first) * lineH;
        g.fillStyle = theme.accent === "#101010" ? "#d4ff3a" : theme.accent;
        g.fillText("›", x + size, ly);
        g.fillStyle = "#e6e6e6";
        g.fillText(line, x + size * 2.4, ly);
        if (i === shown - 1 && f.motion && Math.floor(f.t * 2) % 2 === 0) g.fillRect(x + size * 2.6 + g.measureText(line).width, ly - size * 0.8, size * 0.55, size);
      }
      g.restore();
      // counter badge
      font(g, MONO, 600, size * 0.9);
      g.fillStyle = "#8b8b8b";
      g.textAlign = "right";
      g.fillText(`×${fmt(count)}`, x + w - size, y + bar * 0.66);
      g.textAlign = "left";
    },
  };
}

/** Circles sized by count that pop in, labelled. */
function bubbles(items: { name: string; count: number }[]): Visual {
  return {
    aspect: 1.5,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const max = Math.max(1, ...items.map((i) => i.count));
      const radii = items.map((i) => Math.sqrt(i.count / max));
      // lay out in a gently staggered row, scaled to fit the box
      const sum = radii.reduce((a, r) => a + r * 2, 0);
      const scale = Math.min(w / (sum * 1.05), h / 2.3);
      let cx = x + (w - sum * scale * 1.05) / 2;
      const colors = [theme.accent, theme.fg, theme.fga(0.55), theme.fga(0.3), theme.fga(0.18)];
      items.forEach((it, i) => {
        const r = radii[i] * scale;
        const p = easeBack(prog(f, delay + i * 0.16, 0.55));
        const bob = f.motion ? Math.sin(f.t * 1.6 + i) * r * 0.04 : 0;
        const cy = y + h / 2 + (i % 2 ? r * 0.35 : -r * 0.35) + bob;
        cx += r * 1.05;
        g.save();
        g.translate(cx, cy);
        g.scale(clamp(p, 0, 1.3), clamp(p, 0, 1.3));
        g.fillStyle = colors[i % colors.length];
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.fill();
        const inside = r > f.m.u * 7;
        const size = inside ? Math.min(r * 0.32, f.m.u * 4) : f.m.u * 2.8;
        font(g, BODY, 650, size);
        g.textAlign = "center";
        g.fillStyle = inside ? (i === 0 ? theme.bg : i === 1 ? theme.bg : theme.fg) : theme.fg;
        g.fillText(it.name, 0, inside ? size * 0.35 : r + size * 1.4);
        g.restore();
        cx += r * 1.05;
      });
    },
  };
}

/** Book spines stacking up: one per copy of the comparison book. */
function books(copies: number): Visual {
  const n = Math.min(24, Math.max(1, Math.round(copies)));
  return {
    aspect: 1.6,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const r = rng(n * 7919);
      const bw = Math.min(w / (n + 1), h * 0.16);
      let bx = x;
      for (let i = 0; i < n; i++) {
        const bh = h * (0.62 + r() * 0.38);
        const p = easeBack(prog(f, delay + i * 0.07, 0.45));
        const tilt = i === n - 1 && n > 3 ? -0.18 : 0;
        g.save();
        g.translate(bx + bw / 2, y + h);
        g.rotate(tilt * clamp(p));
        g.translate(0, (1 - clamp(p)) * h * 0.4);
        g.globalAlpha = clamp(p);
        g.fillStyle = i % 3 === 0 ? theme.accent : theme.fga(i % 3 === 1 ? 0.9 : 0.5);
        g.fillRect(-bw * 0.44, -bh, bw * 0.88, bh);
        g.fillStyle = theme.bg;
        g.globalAlpha = clamp(p) * 0.6;
        g.fillRect(-bw * 0.3, -bh * 0.85, bw * 0.6, Math.max(1, bw * 0.06));
        g.fillRect(-bw * 0.3, -bh * 0.2, bw * 0.6, Math.max(1, bw * 0.06));
        g.restore();
        bx += bw;
      }
    },
  };
}

/** A clock whose hand spins once per "day" of agent time. */
function clockViz(days: number): Visual {
  return {
    aspect: 1,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const R = Math.min(w, h) * 0.46;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const p = easeOut(prog(f, delay, 2.6));
      g.save();
      g.strokeStyle = theme.fga(0.25);
      g.lineWidth = R * 0.05;
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.stroke();
      // fill arc = fractional day
      const turns = days * p;
      g.strokeStyle = theme.fg;
      g.beginPath();
      g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (turns % 1 || (turns > 0 ? 1 : 0)) * Math.PI * 2);
      g.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        g.fillStyle = theme.fga(0.6);
        g.fillRect(cx + Math.cos(a) * R * 0.8 - R * 0.015, cy + Math.sin(a) * R * 0.8 - R * 0.015, R * 0.03, R * 0.03);
      }
      g.translate(cx, cy);
      g.rotate(turns * Math.PI * 2 * 1);
      g.fillStyle = theme.fg;
      g.fillRect(-R * 0.025, -R * 0.72, R * 0.05, R * 0.72);
      g.restore();
      g.fillStyle = theme.fg;
      g.beginPath();
      g.arc(cx, cy, R * 0.06, 0, Math.PI * 2);
      g.fill();
      // label sits on a plate so the spinning hand never runs through it
      const pw = R * 0.62;
      roundRect(g, cx - pw / 2, cy + R * 0.18, pw, R * 0.46, R * 0.08);
      g.fillStyle = theme.bg;
      g.fill();
      g.fillStyle = theme.fg;
      font(g, DISPLAY, 700, R * 0.26, -R * 0.01);
      g.textAlign = "center";
      g.fillText(turns.toFixed(1), cx, cy + R * 0.42);
      font(g, MONO, 500, R * 0.08);
      g.fillStyle = theme.fga(0.75);
      g.fillText("DAYS", cx, cy + R * 0.56);
      g.textAlign = "left";
    },
  };
}

/** Git-style graph: branches peel off main and merge back. */
function prGraph(count: number): Visual {
  const n = Math.min(7, Math.max(1, count));
  return {
    aspect: 2,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const mainY = y + h * 0.78;
      const lw = Math.max(2, h * 0.025);
      const p = easeOut(prog(f, delay, 1.2));
      g.strokeStyle = theme.fg;
      g.lineWidth = lw;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x, mainY);
      g.lineTo(x + w * p, mainY);
      g.stroke();
      const seg = w / (n + 0.5);
      for (let i = 0; i < n; i++) {
        const bp = easeOut(prog(f, delay + 0.3 + i * 0.22, 0.7));
        if (bp <= 0) continue;
        const sx = x + seg * (i + 0.25);
        const ex = sx + seg * 0.85;
        const top = y + h * (0.18 + (i % 3) * 0.14);
        g.strokeStyle = i % 2 ? theme.fga(0.6) : theme.accent;
        g.beginPath();
        g.moveTo(sx, mainY);
        g.bezierCurveTo(sx + seg * 0.2, mainY, sx + seg * 0.15, top, sx + seg * 0.35, top);
        const mid = sx + seg * 0.35 + (ex - seg * 0.35 - sx - seg * 0.35) * bp;
        g.lineTo(Math.max(sx + seg * 0.35, mid), top);
        if (bp > 0.95) g.bezierCurveTo(ex - seg * 0.15, top, ex - seg * 0.2, mainY, ex, mainY);
        g.stroke();
        if (bp > 0.95) {
          g.fillStyle = theme.fg;
          g.beginPath();
          g.arc(ex, mainY, lw * 2.2, 0, Math.PI * 2);
          g.fill();
        }
      }
    },
  };
}

function stack(...visuals: [Visual, number][]): Visual {
  const total = visuals.reduce((a, [, share]) => a + share, 0);
  return {
    aspect: 1 / visuals.reduce((a, [v, share]) => a + share / total / v.aspect, 0),
    draw(f, x, y, w, h, delay) {
      let yy = y;
      visuals.forEach(([v, share], i) => {
        const vh = (h * share) / total;
        v.draw(f, x, yy, w, vh * 0.9, delay + i * 0.3);
        yy += vh;
      });
    },
  };
}

function split(parts: { name: string; count: number }[]): Visual {
  return {
    aspect: 8,
    draw(f, x, y, w, h, delay) {
      const { g, theme } = f;
      const total = parts.reduce((a, b) => a + b.count, 0) || 1;
      const bh = Math.min(h * 0.4, f.m.u * 2);
      const p = easeOut(prog(f, delay, 0.9));
      let bx = x;
      parts.forEach((part, i) => {
        const pw = (part.count / total) * w * p;
        g.fillStyle = i === 0 ? theme.fg : theme.fga(0.45 - i * 0.12);
        g.fillRect(bx, y, Math.max(0, pw - 2), bh);
        bx += pw;
      });
      font(g, MONO, 500, f.m.u * 2.3);
      g.fillStyle = theme.fg;
      let lx = x;
      parts.forEach((part, i) => {
        const label = `${prettyProvider(part.name).toUpperCase()} ${pct(part.count, total)}`;
        g.fillStyle = i === 0 ? theme.fg : theme.fga(0.6);
        g.fillRect(lx, y + bh + f.m.u * 2, f.m.u * 1.6, f.m.u * 1.6);
        g.fillStyle = theme.fg;
        g.fillText(label, lx + f.m.u * 2.4, y + bh + f.m.u * 3.5);
        lx += g.measureText(label).width + f.m.u * 6;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// custom layouts

function introScene(w: Wrapped, opts: SceneOptions): Scene["custom"] {
  return (f) => {
    const { g, W, m } = f;
    const { top, avail } = contentBox(f);
    const year = w.year ? String(w.year) : "All";
    const colW = W - m.pad * 2;
    let size = m.landscape ? Math.min(f.H * 0.36, colW * 0.4) : colW * 0.38;
    font(g, DISPLAY, 800, size, -size * 0.06);
    while (g.measureText(year).width > colW && size > 40) font(g, DISPLAY, 800, (size *= 0.92), -size * 0.06);
    const items: Item[] = [
      { k: "big", text: opts.name ? `${opts.name}, here's your year in T3 Code.` : "Your year in T3 Code.", maxLines: 3 },
      { k: "caption", text: "What you and your agents got up to. Tap or press → to keep going." },
    ];
    const textW = m.landscape ? W * 0.6 : colW;
    const { laid, h } = measureItems(f, items, textW);
    const total = size * 0.82 + m.u * 6 + h;
    const y0 = top + Math.max(0, (avail - total) / 2);
    // year: characters drop in one by one
    font(g, DISPLAY, 800, size, -size * 0.06);
    let cx = m.pad - size * 0.03;
    [...year].forEach((ch, i) => {
      const p = easeBack(prog(f, 0.1 + i * 0.12, 0.6));
      g.save();
      g.globalAlpha = clamp(p);
      g.fillStyle = f.theme.accent;
      g.fillText(ch, cx, y0 + size * 0.8 - (1 - p) * size * 0.5);
      g.restore();
      cx += g.measureText(ch).width;
    });
    drawItems(f, laid, m.pad, y0 + size * 0.82 + m.u * 6, textW, 0.7);
  };
}

function personaScene(w: Wrapped): Scene["custom"] {
  return (f) => {
    const { W, m } = f;
    const { top, avail } = contentBox(f);
    const items: Item[] = [
      { k: "kicker", text: "Your T3 Code personality" },
      { k: "big", text: w.persona.title, scale: 1.15 },
      { k: "caption", text: w.persona.blurb },
    ];
    if (w.traits.length) {
      items.push({ k: "space", size: 2 }, { k: "kicker", text: "With a side of" }, { k: "chips", items: w.traits.map((t) => t.title.replace(/^The /, "")) });
    }
    const colW = m.landscape ? W * 0.62 : W - m.pad * 2;
    const { laid, h } = measureItems(f, items, colW);
    drawItems(f, laid, m.pad, top + Math.max(0, (avail - h) / 2), colW);
  };
}

export function summaryStats(w: Wrapped, hideProjects: boolean): [string, string][] {
  const t = w.totals;
  return [
    ["Prompts", fmt(t.prompts)],
    ["Agent hours", fmt(hours(t.agentMs))],
    ["Top model", w.models[0] ? prettyModel(w.models[0].name) : "-"],
    ["Top project", w.topProjects[0] ? (hideProjects ? maskName(0) : w.topProjects[0].name) : "-"],
    ["Lines added", compact(t.linesAdded)],
    ["Peak parallel", pl(Math.max(1, w.peakParallel.count), "agent", "agents")],
  ];
}

const TILE_THEMES: ThemeName[] = ["violet", "orange", "pink", "cyan", "blue", "red"];

/** The finale: a collectible-card style poster with coloured stat tiles. */
function summaryScene(w: Wrapped, opts: SceneOptions): Scene["custom"] {
  const stats = summaryStats(w, opts.hideProjects);
  const months = w.months;
  const maxMonth = Math.max(1, ...months);
  const yearText = w.year ? String(w.year) : "All time";
  return (f) => {
    const { g, W, H, m, theme } = f;
    // confetti behind the card
    drawBackground(f, { k: "confetti", seed: 42 });
    const top = m.chrome * 1.7;
    const bottom = f.live ? Math.max(m.chrome * 2.6, 130) : m.chrome * 1.5;
    const avail = H - top - bottom;
    const ratio = m.landscape ? 1.85 : m.square ? 1.05 : 0.6;
    const cw = Math.min(W - m.pad * 2, avail * ratio);
    const ch = Math.min(avail, cw / ratio);
    const cx = (W - cw) / 2;
    const cy = top + (avail - ch) / 2;
    const s = Math.min(cw, ch * ratio) / 100;
    const ip = s * 5;

    // card flies in with a tilt that settles
    const p = prog(f, 0.05, 0.8);
    const pe = easeBack(p);
    g.save();
    g.translate(cx + cw / 2, cy + ch / 2);
    g.rotate((1 - easeOut(p)) * -0.12);
    const sc = 0.7 + 0.3 * clamp(pe, 0, 1.15);
    g.scale(sc, sc);
    g.translate(-cw / 2, -ch / 2);
    g.globalAlpha = clamp(p * 3);
    // offset "shadow" card in accent colour, like a stacked sticker
    roundRect(g, s * 1.6, s * 1.6, cw, ch, s * 3);
    g.fillStyle = theme.accent;
    g.fill();
    roundRect(g, 0, 0, cw, ch, s * 3);
    g.fillStyle = "#1a1a1a";
    g.fill();
    g.save();
    roundRect(g, 0, 0, cw, ch, s * 3);
    g.clip();

    // header
    font(g, MONO, 600, s * 2.2, s * 0.25);
    g.fillStyle = theme.fga(0.6);
    g.fillText("T3 CODE WRAPPED", ip, ip + s * 2);
    g.textAlign = "right";
    g.fillText(opts.name ? opts.name.toUpperCase().slice(0, 24) : "", cw - ip, ip + s * 2);
    g.textAlign = "left";

    const leftW = m.landscape ? cw * 0.4 : cw - ip * 2;
    // giant year, letters drop in
    let yearSize = s * (m.landscape ? 14 : m.square ? 17 : 22);
    font(g, DISPLAY, 850, yearSize, -yearSize * 0.045);
    while (g.measureText(yearText).width > leftW && yearSize > s * 6) font(g, DISPLAY, 850, (yearSize *= 0.92), -yearSize * 0.045);
    let x = ip - s * 0.4;
    const yearY = ip + s * 4 + yearSize * 0.8;
    [...yearText].forEach((ch2, i) => {
      const lp = easeBack(prog(f, 0.35 + i * 0.07, 0.5));
      g.save();
      g.globalAlpha = clamp(lp);
      g.fillStyle = theme.accent;
      g.fillText(ch2, x, yearY - (1 - clamp(lp, 0, 1.2)) * yearSize * 0.5);
      g.restore();
      x += g.measureText(ch2).width;
    });

    // persona pill
    let yy = yearY + s * 4;
    const pp = easeBack(prog(f, 0.7, 0.5));
    font(g, DISPLAY, 750, s * (m.landscape ? 3.8 : 5), -s * 0.1);
    const title = ellipsize(g, w.persona.title, leftW - s * 6);
    const tw = g.measureText(title).width;
    const pillH = s * (m.landscape ? 6.5 : 8.5);
    g.save();
    g.globalAlpha = clamp(pp);
    g.translate(ip + (tw + s * 5) / 2, yy + pillH / 2);
    g.rotate(-0.035);
    g.scale(clamp(pp, 0, 1.2), clamp(pp, 0, 1.2));
    roundRect(g, -(tw + s * 5) / 2, -pillH / 2, tw + s * 5, pillH, pillH / 2);
    g.fillStyle = theme.accent;
    g.fill();
    g.fillStyle = "#101010";
    g.textBaseline = "middle";
    g.fillText(title, -(tw + s * 5) / 2 + s * 2.5, s * 0.3);
    g.textBaseline = "alphabetic";
    g.restore();
    yy += pillH + s * 4;
    if (w.traits.length) {
      font(g, BODY, 500, s * 2.7);
      g.fillStyle = theme.fga(0.7);
      g.globalAlpha = clamp(prog(f, 0.9, 0.4));
      g.fillText(ellipsize(g, "+ " + w.traits.slice(0, m.landscape ? 2 : 3).map((t) => t.title.replace(/^The /, "")).join(" · "), leftW), ip, yy);
      g.globalAlpha = 1;
      yy += s * 4;
    }

    // tiles
    const gap = s * 1.6;
    const gx = m.landscape ? cw * 0.45 : ip;
    const gy = m.landscape ? ip + s * 5 : yy + s * 1;
    const gw = m.landscape ? cw - gx - ip : cw - ip * 2;
    const sparkH = s * (m.landscape ? 9 : 10);
    const gh = m.landscape ? ch - gy - ip : ch - gy - ip - sparkH - s * 3;
    const cols = 2;
    const rows = 3;
    const tw2 = (gw - gap * (cols - 1)) / cols;
    const th = (gh - gap * (rows - 1)) / rows;
    stats.forEach(([label, value], i) => {
      const tp = prog(f, 0.9 + i * 0.1, 0.55);
      const te = easeBack(tp);
      if (tp <= 0) return;
      const T = THEMES[TILE_THEMES[i % TILE_THEMES.length]];
      const tx = gx + (i % cols) * (tw2 + gap);
      const ty = gy + Math.floor(i / cols) * (th + gap);
      g.save();
      g.translate(tx + tw2 / 2, ty + th / 2);
      g.rotate((1 - clamp(te, 0, 1)) * (i % 2 ? 0.2 : -0.2));
      g.scale(clamp(te, 0, 1.2), clamp(te, 0, 1.2));
      g.translate(-tw2 / 2, -th / 2);
      roundRect(g, 0, 0, tw2, th, s * 1.8);
      g.fillStyle = T.bg;
      g.fill();
      const tpad = Math.min(s * 2.4, th * 0.14);
      font(g, MONO, 600, Math.min(s * 1.9, th * 0.13), s * 0.15);
      g.fillStyle = T.fga(0.75);
      g.fillText(label.toUpperCase(), tpad, tpad + Math.min(s * 1.9, th * 0.13));
      let size = Math.min(s * 7.5, th * 0.42);
      font(g, DISPLAY, 800, size, -size * 0.035);
      while (g.measureText(value).width > tw2 - tpad * 2 && size > s * 2.6) font(g, DISPLAY, 800, (size *= 0.92), -size * 0.035);
      g.fillStyle = T.fg;
      g.fillText(ellipsize(g, value, tw2 - tpad * 2), tpad, th - tpad);
      g.restore();
    });

    // month sparkline
    const sx = ip;
    const sw = m.landscape ? leftW : cw - ip * 2;
    const sy = m.landscape ? ch - ip - sparkH : ch - ip - sparkH;
    if (months.some((v) => v > 0)) {
      font(g, MONO, 600, s * 1.8, s * 0.15);
      g.fillStyle = theme.fga(0.5);
      g.fillText("YOUR YEAR BY MONTH", sx, sy);
      const bw = sw / 12;
      const top2 = sy + s * 2;
      const hh = sparkH - s * 4.6;
      months.forEach((v, i) => {
        const bp = easeOut(prog(f, 1.4 + i * 0.04, 0.5));
        const bh = Math.max(s * 0.4, (v / maxMonth) * hh) * bp;
        g.fillStyle = v === maxMonth ? theme.accent : theme.fga(0.35);
        g.fillRect(sx + i * bw + bw * 0.15, top2 + hh - bh, bw * 0.7, bh);
        font(g, MONO, 500, s * 1.4);
        g.fillStyle = theme.fga(0.45);
        g.textAlign = "center";
        g.fillText(MONTHS[i][0], sx + i * bw + bw / 2, top2 + hh + s * 2.2);
        g.textAlign = "left";
      });
    }

    // one shine sweep across the card
    const sp = prog(f, 1.9, 0.9);
    if (sp > 0 && sp < 1) {
      const bandX = -cw * 0.3 + sp * cw * 1.6;
      const grad = g.createLinearGradient(bandX - cw * 0.12, 0, bandX + cw * 0.12, 0);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.5, "rgba(255,255,255,0.14)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, cw, ch);
    }
    g.restore();
    // footer url on the card edge
    g.restore();
  };
}

// ---------------------------------------------------------------------------
// the story

/** "1 thread" / "2 threads" */
const one = (n: number, single: string, plural: string) => (Math.round(n) === 1 ? single : plural);
const pl = (n: number, single: string, plural: string) => `${fmt(n)} ${one(n, single, plural)}`;

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export function buildScenes(w: Wrapped, opts: SceneOptions): Scene[] {
  const t = w.totals;
  const hb = w.habits;
  const scenes: Scene[] = [];
  const add = (cond: unknown, s: Scene) => cond && scenes.push(s);
  const P = Math.max(1, t.prompts);
  const every = (n: number) => (n > 0 ? Math.max(1, Math.round(P / n)) : 0);

  add(true, { id: "intro", title: "Intro", theme: "ink", duration: 4.5, alt: `${w.year ?? "All time"}: your year in T3 Code.`, bg: { k: "rings" }, custom: introScene(w, opts) });

  add(t.prompts > 0, {
    id: "prompts",
    title: "Prompts",
    theme: "violet",
    duration: 5.5,
    alt: `You sent ${pl(t.prompts, "prompt", "prompts")} across ${pl(t.threads, "thread", "threads")}.`,
    bg: { k: "marquee", text: "PROMPT" },
    items: [
      { k: "kicker", text: "Prompts sent" },
      { k: "number", value: t.prompts, format: fmt, unit: one(t.prompts, "prompt", "prompts") },
      { k: "caption", text: `Across ${pl(t.threads, "thread", "threads")} on ${t.activeDays === 1 ? "a single day" : `${fmt(t.activeDays)} different days`}.` },
      ...(t.mobilePrompts > 0 ? [{ k: "note", text: `${fmt(t.mobilePrompts)} of them came from your phone. Prompting from the couch counts.` } as Item] : []),
    ],
  });

  add(hb.avgPromptWords > 0, {
    id: "prompt-length",
    title: "Prompt length",
    theme: "cyan",
    duration: 6,
    alt: `Your average prompt was ${Math.round(hb.avgPromptWords)} words.`,
    bg: { k: "stripes" },
    items: [
      { k: "kicker", text: "Average prompt" },
      { k: "number", value: hb.avgPromptWords, format: (n) => fmt(n), unit: "words" },
      {
        k: "caption",
        text:
          hb.avgPromptWords < 12
            ? "Short and sweet. Your agents learned to read between the lines."
            : hb.avgPromptWords > 60
              ? "You write essays. Your agents never had to guess."
              : "Not too long, not too short. The Goldilocks of prompting.",
      },
      ...(hb.tinyPrompts > 0 ? [{ k: "note", text: `${pl(hb.tinyPrompts, "prompt", "prompts")} were three words or less.${hb.continues ? ` ${fmt(hb.continues)} were just “continue”, “yes” or “do it”.` : ""}` } as Item] : []),
    ],
    visual: ranked(
      [
        { name: "Median prompt", count: hb.medianPromptWords },
        { name: "Average prompt", count: Math.round(hb.avgPromptWords) },
        { name: "Longest prompt", count: hb.longestPromptWords },
      ],
      "words",
      { log: true, fmt },
    ),
  });

  const bookN = t.agentWords / 47_094;
  add(t.agentWords > 0, {
    id: "agent-words",
    title: "Agent words",
    theme: "lime",
    duration: 6,
    alt: `Your agents wrote ${compact(t.agentWords)} words back. ${wordsComparison(t.agentWords)}`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: "Your agents wrote back" },
      { k: "number", value: t.agentWords, format: compact, unit: one(t.agentWords, "word", "words") },
      { k: "caption", text: bookN >= 1 ? `That's ${bookN >= 1.95 ? fmt(bookN) + " copies of" : "longer than"} The Great Gatsby.` : wordsComparison(t.agentWords) },
      ...(t.promptWords > 0 ? [{ k: "note", text: `About ${pl(Math.max(1, Math.round(t.agentWords / Math.max(1, t.promptWords))), "word", "words")} back for every word you typed.` } as Item] : []),
    ],
    visual: bookN >= 1 ? books(bookN) : undefined,
  });

  const hrs = hours(t.agentMs);
  add(t.agentMs > 60_000, {
    id: "time",
    title: "Agent hours",
    theme: "orange",
    duration: 6,
    alt: `Your agents worked for ${fmt(hrs)} hours.`,
    bg: { k: "rings" },
    items: [
      { k: "kicker", text: "Agent hours" },
      { k: "number", value: hrs, format: fmt, unit: one(hrs, "hour of agent work", "hours of agent work") },
      { k: "caption", text: `Across ${pl(t.runs, "run", "runs")}. Time you spent doing literally anything else.` },
      ...(w.longestRun ? [{ k: "note", text: `Longest single run: ${durationLabel(w.longestRun.ms)}, “${truncate(w.longestRun.title, 60)}”.` } as Item] : []),
    ],
    visual: hrs >= 24 ? clockViz(hrs / 24) : undefined,
  });

  add(w.topProjects.length > 0, {
    id: "projects",
    title: "Top projects",
    theme: "pink",
    duration: 6.5,
    alt: `Your top project was ${opts.hideProjects ? "a secret" : w.topProjects[0]?.name}.`,
    bg: { k: "rise", seed: 3 },
    items: [
      { k: "kicker", text: "Top projects" },
      { k: "big", text: opts.hideProjects ? maskName(0) : w.topProjects[0]?.name ?? "", maxLines: 2 },
      { k: "caption", text: `Your most-prompted project, out of ${fmt(t.projects)}.` },
    ],
    visual: ranked(
      w.topProjects.map((p, i) => ({ name: opts.hideProjects ? maskName(i) : p.name, count: p.count })),
      "prompts",
    ),
  });

  add(w.models.length > 0, {
    id: "models",
    title: "Top model",
    theme: "cyan",
    duration: 6.5,
    alt: `Your top model was ${prettyModel(w.models[0]?.name ?? "")}.`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: "Your most-played model" },
      { k: "big", text: prettyModel(w.models[0]?.name ?? ""), maxLines: 2 },
      { k: "caption", text: `${pct(w.models[0]?.count ?? 0, t.runs || 1)} of your runs. ${w.models.length >= 6 ? "6+" : w.models.length} models in rotation.` },
    ],
    visual:
      w.providers.length > 1
        ? stack([ranked(w.models.slice(0, 5).map((m) => ({ name: prettyModel(m.name), count: m.count })), "runs"), 5], [split(w.providers), 1])
        : ranked(w.models.slice(0, 5).map((m) => ({ name: prettyModel(m.name), count: m.count })), "runs"),
  });

  add(w.languages.length > 0, {
    id: "languages",
    title: "Languages",
    theme: "violet",
    duration: 6,
    alt: `Your agents' favourite language was ${w.languages[0]?.name}.`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: "Your agents' favourite language" },
      { k: "big", text: w.languages[0]?.name ?? "" },
      {
        k: "caption",
        text: w.languageCount > 1 ? `${pl(w.languages[0]?.count ?? 0, "file edit", "file edits")}. ${pl(w.languageCount, "language", "languages")} in total.` : `${pl(w.languages[0]?.count ?? 0, "file edit", "file edits")}.`,
      },
    ],
    visual: bubbles(w.languages.slice(0, 5)),
  });

  const peakHour = w.hours.indexOf(Math.max(...w.hours));
  const lateNight = w.hours.slice(0, 5).reduce((a, b) => a + b, 0);
  add(t.prompts > 0, {
    id: "clock",
    title: "Peak hour",
    theme: "blue",
    duration: 6,
    alt: `You prompted most at ${hourLabel(peakHour)}.`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: "Your golden hour" },
      { k: "big", text: hourLabel(peakHour), scale: 1.4 },
      {
        k: "caption",
        text:
          lateNight > P * 0.08
            ? `${pl(lateNight, "prompt", "prompts")} went out between midnight and 5 AM. Sleep is for people without agents.`
            : `Prime time. ${WEEKDAYS[w.weekdays.indexOf(Math.max(...w.weekdays))]}s were your busiest day of the week.`,
      },
    ],
    visual: barChart(w.hours, (i) => (i % 6 === 0 ? String(i).padStart(2, "0") : null), 2.1),
  });

  add(w.busiestDay, {
    id: "streak",
    title: "Busiest day",
    theme: "red",
    duration: 6,
    alt: `Your busiest day was ${w.busiestDay ? dayLabel(w.busiestDay.date) : ""}.`,
    bg: { k: "rise", seed: 11 },
    items: [
      { k: "kicker", text: "Your biggest day" },
      { k: "big", text: w.busiestDay ? dayLabel(w.busiestDay.date) : "" },
      { k: "caption", text: `${pl(w.busiestDay?.prompts ?? 0, "prompt", "prompts")} in one day. ${MONTHS_LONG[w.months.indexOf(Math.max(...w.months))]} was your biggest month.` },
      ...(w.longestStreak.days > 1
        ? [{ k: "note", text: `Longest streak: ${pl(w.longestStreak.days, "day", "days")} in a row, ${shortDate(w.longestStreak.start!)} to ${shortDate(w.longestStreak.end!)}.` } as Item]
        : []),
    ],
    visual: w.year ? barChart(w.months, (i) => MONTHS[i][0], 2.4) : undefined,
  });

  add(w.politeness.please > 0, {
    id: "please",
    title: "Please",
    theme: "pink",
    duration: 6,
    alt: `You said please ${pl(w.politeness.please, "time", "times")}.`,
    bg: { k: "marquee", text: "PLEASE" },
    items: [
      { k: "kicker", text: "Manners check" },
      { k: "number", value: w.politeness.please, format: fmt, unit: one(w.politeness.please, "time you said “please”", "times you said “please”") },
      { k: "caption", text: `About once every ${pl(every(w.politeness.please), "prompt", "prompts")}. When the robots take over, they'll remember this.` },
    ],
    visual: tally(w.politeness.please, Math.max(1, Math.ceil(w.politeness.please / 100))),
  });

  add(w.politeness.thanks > 0 || w.politeness.sorry > 0, {
    id: "thanks",
    title: "Thanks",
    theme: "lime",
    duration: 6,
    alt: `You thanked your agents ${pl(w.politeness.thanks, "time", "times")} and apologised ${pl(w.politeness.sorry, "time", "times")}.`,
    bg: { k: "marquee", text: "THANK YOU" },
    items: [
      { k: "kicker", text: "Gratitude" },
      { k: "number", value: w.politeness.thanks, format: fmt, unit: one(w.politeness.thanks, "thank-you", "thank-yous") },
      { k: "caption", text: w.politeness.thanks > 20 ? "Your agents feel appreciated. Probably." : "Room for improvement. They're doing their best." },
      ...(w.politeness.sorry > 0 ? [{ k: "note", text: `You also apologised to an AI ${pl(w.politeness.sorry, "time", "times")}. It's fine. It forgives you.` } as Item] : []),
    ],
  });

  add(hb.fixMentions > 0, {
    id: "fix",
    title: "Fix it",
    theme: "orange",
    duration: 6.5,
    alt: `You said "fix it" ${pl(hb.fixIt, "time", "times")}, and "fix" appeared in ${pl(hb.fixMentions, "prompt", "prompts")}.`,
    bg: { k: "marquee", text: "FIX IT" },
    items: [
      { k: "kicker", text: "Your catchphrase" },
      { k: "number", value: hb.fixIt || hb.fixMentions, format: fmt, unit: hb.fixIt ? "times you typed “fix it”" : "prompts asking for a fix" },
      { k: "caption", text: hb.fixIt ? `“Fix” showed up in ${pl(hb.fixMentions, "prompt", "prompts")} overall. That's ${pct(hb.fixMentions, P)} of everything you sent.` : `That's ${pct(hb.fixMentions, P)} of everything you sent.` },
    ],
    visual: terminal(hb.fixIt ? "fix it" : "fix", hb.fixIt || hb.fixMentions),
  });

  add(t.toolCalls > 0, {
    id: "tools",
    title: "Tool calls",
    theme: "ink",
    duration: 6,
    alt: `Your agents made ${compact(t.toolCalls)} tool calls.`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: "Behind the scenes" },
      { k: "number", value: t.toolCalls, format: compact, unit: one(t.toolCalls, "tool call", "tool calls"), accent: true },
      { k: "caption", text: w.topCommands.length ? `Including ${pl(t.commands, "shell command", "shell commands")}. Their favourite: ${w.topCommands[0].name}.` : "Reading, searching, running and editing for you." },
    ],
    visual: w.topCommands.length ? ranked(w.topCommands.map((c) => ({ name: `$ ${c.name}`, count: c.count })), "runs") : undefined,
  });

  add(t.linesAdded + t.linesRemoved > 0, {
    id: "code",
    title: "Lines changed",
    theme: "lime",
    duration: 6,
    alt: `${compact(t.linesAdded)} lines added and ${compact(t.linesRemoved)} removed.`,
    bg: { k: "stripes" },
    items: [
      { k: "kicker", text: "Code shipped" },
      { k: "number", value: t.linesAdded, format: compact, prefix: "+" },
      { k: "number", value: t.linesRemoved, format: compact, prefix: "−", dim: true },
      { k: "caption", text: `Lines changed across ${pl(t.fileEdits, "file edit", "file edits")}.${w.topFiles[0] && w.topFiles[0].count > 2 ? ` Most-edited file: ${w.topFiles[0].name}.` : ""}` },
    ],
  });

  add(w.peakParallel.count > 1 || t.subagents > 0, {
    id: "parallel",
    title: "Parallel agents",
    theme: "violet",
    duration: 6,
    alt: `At your peak you had ${w.peakParallel.count} agents running at once.`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: "At your peak" },
      { k: "number", value: Math.max(1, w.peakParallel.count), format: fmt, unit: one(Math.max(1, w.peakParallel.count), "agent running at once", "agents running at once") },
      { k: "caption", text: t.subagents > 0 ? `And they spawned ${pl(t.subagents, "subagent", "subagents")} of their own. It's agents all the way down.` : "Why wait for one agent when you can wait for several?" },
    ],
    visual: agentGrid(Math.max(w.peakParallel.count, 1)),
  });

  add(t.pullRequests > 0, {
    id: "prs",
    title: "Pull requests",
    theme: "blue",
    duration: 5.5,
    alt: `${pl(t.pullRequests, "thread", "threads")} ended in a pull request.`,
    bg: { k: "rings" },
    items: [
      { k: "kicker", text: "Shipped" },
      { k: "number", value: t.pullRequests, format: fmt, unit: t.pullRequests === 1 ? "thread became a pull request" : "threads became pull requests" },
      { k: "caption", text: `${pct(t.pullRequests, t.threads || 1)} of your threads made it all the way to a PR.` },
    ],
    visual: prGraph(t.pullRequests),
  });

  add(t.interrupts + t.usageLimitHits > 0, {
    id: "bumps",
    title: "Speed bumps",
    theme: "red",
    duration: 6,
    alt: `You stopped ${pl(t.interrupts, "run", "runs")} and hit usage limits ${pl(t.usageLimitHits, "time", "times")}.`,
    bg: { k: "stripes" },
    items: [
      { k: "kicker", text: "Speed bumps" },
      ...(t.usageLimitHits > 0
        ? ([
            { k: "number", value: t.usageLimitHits, format: fmt, unit: one(t.usageLimitHits, "time you hit the usage limit", "times you hit the usage limit") },
            { k: "caption", text: t.usageLimitHits > 20 ? "Your agents needed a breather. Did you?" : "Even agents need a break sometimes." },
          ] as Item[])
        : ([
            { k: "number", value: t.interrupts, format: fmt, unit: one(t.interrupts, "run you stopped mid-thought", "runs you stopped mid-thought") },
            { k: "caption", text: "Sometimes you just know it's going the wrong way." },
          ] as Item[])),
      ...(t.usageLimitHits > 0 && t.interrupts > 0 ? [{ k: "note", text: `You also hit the stop button ${pl(t.interrupts, "time", "times")}.` } as Item] : []),
    ],
  });

  const habitFacts: [string, string][] = [];
  if (hb.questions) habitFacts.push(["Questions asked", fmt(hb.questions)]);
  if (hb.exclamations) habitFacts.push(["Exclamation marks!", fmt(hb.exclamations)]);
  if (hb.shouting) habitFacts.push(["ALL-CAPS PROMPTS", fmt(hb.shouting)]);
  if (hb.praise) habitFacts.push(["Compliments paid", fmt(hb.praise)]);
  if (hb.frustration) habitFacts.push(["“Still broken”", fmt(hb.frustration)]);
  if (hb.ultrathink) habitFacts.push(["Ultrathinks", fmt(hb.ultrathink)]);
  if (t.webSearches) habitFacts.push(["Web searches", fmt(t.webSearches)]);
  if (w.biggestContext) habitFacts.push(["Biggest context", `${compact(w.biggestContext)} tok`]);
  if (w.longestThread) habitFacts.push(["Longest thread", `${pl(w.longestThread.prompts, "prompt", "prompts")}`]);
  if (hb.topOpener) habitFacts.push(["Favourite opener", `“${hb.topOpener.name}”`]);
  add(habitFacts.length >= 2, {
    id: "habits",
    title: "Habits",
    theme: "orange",
    duration: 7,
    alt: habitFacts.map(([k, v]) => `${k}: ${v}`).join(". "),
    bg: { k: "rise", seed: 17 },
    items: [{ k: "kicker", text: "Little habits" }, { k: "big", text: "The fine print.", scale: 0.85 }],
    visual: statGrid(habitFacts.slice(0, 8)),
  });

  add(w.topWords.length >= 3, {
    id: "words",
    title: "Top words",
    theme: "cyan",
    duration: 6,
    alt: `Your most-used word was ${w.topWords[0]?.name}.`,
    bg: { k: "marquee", text: (w.topWords[0]?.name ?? "").toUpperCase() },
    items: [
      { k: "kicker", text: "Words you couldn't stop typing" },
      { k: "big", text: `“${w.topWords[0]?.name}”`, scale: 1.2 },
      { k: "caption", text: `${pl(w.topWords[0]?.count ?? 0, "time", "times")}. (We skipped boring words like “the”.)` },
    ],
    visual: ranked(w.topWords.slice(1, 6), "times"),
  });

  add(w.firstPrompt, {
    id: "first",
    title: "First prompt",
    theme: "pink",
    duration: 7,
    alt: `Your first prompt of the year: ${w.firstPrompt?.text}`,
    bg: { k: "none" },
    items: [
      { k: "kicker", text: `It all started on ${w.firstPrompt ? new Date(w.firstPrompt.at).toLocaleDateString(undefined, { month: "long", day: "numeric" }) : ""}` },
      { k: "quote", text: `“${truncate(w.firstPrompt?.text ?? "", 170)}”`, typewriter: true },
      { k: "caption", text: "Look how far you've come." },
    ],
  });

  add(true, {
    id: "persona",
    title: "Personality",
    theme: "red",
    duration: 7,
    alt: `Your T3 Code personality: ${w.persona.title}. ${w.persona.blurb}`,
    bg: { k: "confetti", seed: 21 },
    custom: personaScene(w),
  });

  add(true, {
    id: "summary",
    title: "Summary card",
    theme: "ink",
    duration: 6,
    alt: summaryStats(w, opts.hideProjects)
      .map(([k, v]) => `${k}: ${v}`)
      .join(". "),
    bg: { k: "marquee", text: w.year ? String(w.year) : "WRAPPED" },
    custom: summaryScene(w, opts),
  });

  return scenes;
}
