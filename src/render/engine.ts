/**
 * Canvas rendering primitives shared by the live player and the exporters.
 * Everything is a pure function of (canvas size, scene time), so the same
 * scene renders identically on screen, in a PNG, or in a video frame.
 */

export const DISPLAY = '"Inter Tight Variable", "Inter Variable", system-ui, sans-serif';
export const BODY = '"Inter Variable", system-ui, -apple-system, sans-serif';
export const MONO = '"JetBrains Mono Variable", ui-monospace, Menlo, monospace';

export type ThemeName = "ink" | "violet" | "lime" | "pink" | "orange" | "cyan" | "blue" | "red";
export interface Theme {
  bg: string;
  fg: string;
  accent: string;
  /** rgba helper for the foreground colour */
  fga: (a: number) => string;
}

const rgba = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (a: number) => `rgba(${r},${g},${b},${a})`;
};
const theme = (bg: string, fg: string, accent: string): Theme => ({ bg, fg, accent, fga: rgba(fg) });

export const THEMES: Record<ThemeName, Theme> = {
  ink: theme("#111111", "#f2f2f2", "#d4ff3a"),
  violet: theme("#5a3cf0", "#ffffff", "#d4ff3a"),
  lime: theme("#d4ff3a", "#101010", "#5a3cf0"),
  pink: theme("#ff5fae", "#101010", "#101010"),
  orange: theme("#ff6a2b", "#101010", "#101010"),
  cyan: theme("#8be3ff", "#101010", "#1638ff"),
  blue: theme("#1638ff", "#ffffff", "#d4ff3a"),
  red: theme("#e8352b", "#ffffff", "#ffe14d"),
};
export const CONFETTI = ["#d4ff3a", "#5a3cf0", "#ff5fae", "#ff6a2b", "#8be3ff", "#1638ff", "#ffe14d", "#ffffff"];

export interface Frame {
  g: CanvasRenderingContext2D;
  W: number;
  H: number;
  /** seconds since this scene started */
  t: number;
  theme: Theme;
  /** false = render the settled end state with no motion */
  motion: boolean;
  /** true in the interactive player (reserves room for on-screen controls) */
  live: boolean;
  index: number;
  total: number;
  label: string;
  name: string;
  m: Metrics;
}

export interface Metrics {
  landscape: boolean;
  square: boolean;
  /** outer padding in px */
  pad: number;
  /** type unit: 1u ≈ 1% of the text column */
  u: number;
  /** top/bottom chrome height */
  chrome: number;
}

export function metrics(W: number, H: number): Metrics {
  const ratio = W / H;
  const landscape = ratio > 1.25;
  const square = !landscape && ratio > 0.8;
  const pad = Math.round(Math.min(W, H) * (landscape ? 0.07 : 0.075));
  const u = landscape ? Math.min((W * 0.46) / 100, H / 88) : square ? Math.min(W / 100, H / 128) : Math.min(W / 100, H / 150);
  const chrome = Math.max(Math.round(u * 9), 44);
  return { landscape, square, pad, u, chrome };
}

// ---------------------------------------------------------------------------
// easing & randomness

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
export const easeInOut = (x: number) => {
  x = clamp(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeBack = (x: number) => {
  x = clamp(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
/** Progress of an animation that starts at `delay` and lasts `dur` seconds. */
export const prog = (f: Frame, delay: number, dur = 0.6) => (f.motion ? clamp((f.t - delay) / dur) : 1);

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// text

export function font(g: CanvasRenderingContext2D, family: string, weight: number, size: number, spacing = 0) {
  g.font = `${weight} ${Math.round(size)}px ${family}`;
  try {
    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing}px`;
  } catch {
    /* older browsers */
  }
}

export function wrap(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (line && g.measureText(test).width > maxW) {
        lines.push(line);
        line = word;
      } else line = test;
      // hard-break very long tokens (paths, URLs)
      while (g.measureText(line).width > maxW && line.length > 4) {
        let cut = line.length - 1;
        while (cut > 1 && g.measureText(line.slice(0, cut)).width > maxW) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function ellipsize(g: CanvasRenderingContext2D, text: string, maxW: number) {
  if (g.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && g.measureText(s + "…").width > maxW) s = s.slice(0, -1);
  return s + "…";
}

// ---------------------------------------------------------------------------
// text blocks

export type Item =
  | { k: "kicker"; text: string }
  | { k: "big"; text: string; maxLines?: number; color?: string; scale?: number }
  | { k: "number"; value: number; format: (n: number) => string; unit?: string; prefix?: string; dim?: boolean; accent?: boolean }
  | { k: "caption"; text: string }
  | { k: "note"; text: string }
  | { k: "quote"; text: string; typewriter?: boolean }
  | { k: "chips"; items: string[] }
  | { k: "space"; size: number };

interface Laid {
  item: Item;
  h: number;
  lines?: string[];
  size: number;
}

const ITEM_GAP: Record<Item["k"], number> = { kicker: 3.2, big: 3, number: 1.5, caption: 3.6, note: 3.6, quote: 3, chips: 3.5, space: 0 };

function layoutItems(f: Frame, items: Item[], maxW: number): Laid[] {
  const { g } = f;
  const u = f.m.u;
  const out: Laid[] = [];
  for (const item of items) {
    switch (item.k) {
      case "kicker": {
        const size = Math.max(11, u * 2.5);
        out.push({ item, size, h: size * 1.2 });
        break;
      }
      case "big": {
        let size = u * 10.5 * (item.scale ?? 1);
        let lines: string[];
        const maxLines = item.maxLines ?? 3;
        for (;;) {
          font(g, DISPLAY, 700, size, -size * 0.04);
          lines = wrap(g, item.text, maxW);
          if (lines.length <= maxLines || size < u * 4) break;
          size *= 0.9;
        }
        out.push({ item, size, lines, h: lines.length * size * 0.98 });
        break;
      }
      case "number": {
        let size = u * 23;
        const text = (item.prefix ?? "") + item.format(item.value);
        for (;;) {
          font(g, DISPLAY, 700, size, -size * 0.055);
          if (g.measureText(text).width <= maxW || size < u * 8) break;
          size *= 0.94;
        }
        let h = size * 0.86;
        if (item.unit) {
          font(g, DISPLAY, 600, u * 6.4, -u * 0.15);
          const lines = wrap(g, item.unit, maxW);
          out.push({ item, size, lines, h: h + u * 2.4 + lines.length * u * 6.6 });
        } else out.push({ item, size, h });
        break;
      }
      case "caption":
      case "note": {
        const size = item.k === "caption" ? u * 4.1 : u * 3.3;
        font(g, BODY, item.k === "caption" ? 500 : 450, size);
        const lines = wrap(g, item.text, Math.min(maxW, u * 92));
        out.push({ item, size, lines, h: lines.length * size * 1.38 + (item.k === "note" ? u * 3 : 0) });
        break;
      }
      case "quote": {
        let size = u * 7.2;
        let lines: string[];
        for (;;) {
          font(g, DISPLAY, 600, size, -size * 0.025);
          lines = wrap(g, item.text, maxW);
          if (lines.length <= 7 || size < u * 3.5) break;
          size *= 0.9;
        }
        out.push({ item, size, lines, h: lines.length * size * 1.14 });
        break;
      }
      case "chips": {
        const size = u * 3;
        font(g, BODY, 600, size);
        let x = 0;
        let rows = 1;
        for (const c of item.items) {
          const w = g.measureText(c).width + size * 1.8;
          if (x + w > maxW && x > 0) {
            rows++;
            x = 0;
          }
          x += w + size * 0.6;
        }
        out.push({ item, size, h: rows * size * 2.4 + (rows - 1) * size * 0.6 });
        break;
      }
      case "space":
        out.push({ item, size: 0, h: item.size * u });
        break;
    }
  }
  return out;
}

export function measureItems(f: Frame, items: Item[], maxW: number) {
  const laid = layoutItems(f, items, maxW);
  const u = f.m.u;
  let h = 0;
  laid.forEach((l, i) => (h += l.h + (i < laid.length - 1 ? ITEM_GAP[laid[i + 1].item.k] * u : 0)));
  return { laid, h };
}

/** Draws laid-out items top-down from (x, y), each animating in with a stagger. */
export function drawItems(f: Frame, laid: Laid[], x: number, y: number, maxW: number, baseDelay = 0.1) {
  const { g, theme } = f;
  const u = f.m.u;
  let delay = baseDelay;
  laid.forEach((l, i) => {
    if (i > 0) y += ITEM_GAP[l.item.k] * u;
    const p = easeOut(prog(f, delay, 0.55));
    const dy = (1 - p) * u * 3;
    g.save();
    g.globalAlpha = p;
    g.textBaseline = "alphabetic";
    g.fillStyle = theme.fg;
    const item = l.item;
    switch (item.k) {
      case "kicker": {
        font(g, MONO, 500, l.size, l.size * 0.08);
        g.globalAlpha = p * 0.8;
        g.fillText(item.text.toUpperCase(), x, y + dy + l.size);
        break;
      }
      case "big": {
        font(g, DISPLAY, 700, l.size, -l.size * 0.04);
        g.fillStyle = item.color ?? theme.fg;
        l.lines!.forEach((line, j) => g.fillText(line, x, y + dy + l.size * 0.8 + j * l.size * 0.98));
        break;
      }
      case "number": {
        const cp = f.motion ? easeOut(clamp((f.t - delay) / 1.4)) : 1;
        font(g, DISPLAY, 700, l.size, -l.size * 0.055);
        g.fillStyle = item.dim ? theme.fga(0.45) : item.accent ? theme.accent : theme.fg;
        g.fillText((item.prefix ?? "") + item.format(item.value * cp), x, y + dy + l.size * 0.8);
        if (item.unit && l.lines) {
          font(g, DISPLAY, 600, u * 6.4, -u * 0.15);
          g.fillStyle = theme.fg;
          l.lines.forEach((line, j) => g.fillText(line, x, y + dy + l.size * 0.86 + u * 2.4 + u * 5.2 + j * u * 6.6));
        }
        break;
      }
      case "caption":
      case "note": {
        let yy = y + dy;
        if (item.k === "note") {
          g.fillStyle = theme.fga(0.28);
          g.fillRect(x, yy, Math.min(maxW, u * 92) * easeOut(prog(f, delay, 0.8)), Math.max(1, u * 0.2));
          g.fillStyle = theme.fg;
          yy += u * 3;
        }
        font(g, BODY, item.k === "caption" ? 500 : 450, l.size);
        l.lines!.forEach((line, j) => g.fillText(line, x, yy + l.size * 0.95 + j * l.size * 1.38));
        break;
      }
      case "quote": {
        font(g, DISPLAY, 600, l.size, -l.size * 0.025);
        // typewriter: reveal characters over ~2.5s
        const total = l.lines!.reduce((a, s) => a + s.length, 0);
        let budget = item.typewriter && f.motion ? Math.floor(clamp((f.t - delay) / 2.6) * total) : total;
        g.globalAlpha = 1;
        l.lines!.forEach((line, j) => {
          const shown = line.slice(0, Math.max(0, budget));
          budget -= line.length;
          g.fillText(shown, x, y + l.size * 0.85 + j * l.size * 1.14);
        });
        break;
      }
      case "chips": {
        font(g, BODY, 600, l.size);
        let cx = x;
        let cy = y + dy;
        item.items.forEach((c, j) => {
          const w = g.measureText(c).width + l.size * 1.8;
          if (cx + w > x + maxW && cx > x) {
            cx = x;
            cy += l.size * 3;
          }
          const cp = easeBack(prog(f, delay + 0.15 * j, 0.45));
          g.save();
          g.globalAlpha = clamp(cp);
          g.translate(cx + w / 2, cy + l.size * 1.2);
          g.scale(cp, cp);
          g.strokeStyle = theme.fg;
          g.lineWidth = Math.max(1, l.size * 0.09);
          roundRect(g, -w / 2, -l.size * 1.2, w, l.size * 2.4, l.size * 1.2);
          g.stroke();
          g.fillStyle = theme.fg;
          g.textAlign = "center";
          g.fillText(c, 0, l.size * 0.36);
          g.restore();
          cx += w + l.size * 0.6;
        });
        break;
      }
    }
    g.restore();
    y += l.h;
    delay += item.k === "kicker" ? 0.12 : item.k === "space" ? 0 : 0.22;
  });
  return { y, delay };
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---------------------------------------------------------------------------
// backgrounds (subtle, deterministic motion)

export type Background =
  | { k: "none" }
  | { k: "rings" }
  | { k: "marquee"; text: string }
  | { k: "dots" }
  | { k: "rise"; seed: number }
  | { k: "confetti"; seed: number }
  | { k: "orbit"; seed: number }
  | { k: "stripes" };

export function drawBackground(f: Frame, bg: Background) {
  const { g, W, H, theme } = f;
  const t = f.motion ? f.t : 2;
  const min = Math.min(W, H);
  g.save();
  switch (bg.k) {
    case "rings": {
      g.strokeStyle = theme.fga(0.1);
      g.lineWidth = Math.max(1, min * 0.004);
      const cx = W * 0.86;
      const cy = H * 0.14;
      for (let i = 0; i < 9; i++) {
        const r = ((i * min * 0.13 + t * min * 0.03) % (min * 1.2)) + min * 0.02;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      break;
    }
    case "marquee": {
      const size = min * 0.2;
      font(g, DISPLAY, 800, size, -size * 0.04);
      g.fillStyle = theme.fga(0.07);
      const phrase = `${bg.text} `.repeat(3);
      const w = g.measureText(phrase).width / 3;
      const rows = Math.ceil(H / (size * 0.95)) + 1;
      for (let r = 0; r < rows; r++) {
        const dir = r % 2 ? 1 : -1;
        const off = ((t * size * 0.35 * dir + r * w * 0.37) % w + w) % w;
        g.fillText(phrase, -off, r * size * 0.95 + size * 0.8);
      }
      break;
    }
    case "dots": {
      const step = min * 0.06;
      for (let y = step / 2; y < H; y += step) {
        for (let x = step / 2; x < W; x += step) {
          const wave = Math.sin(x / (step * 3) + y / (step * 4) - t * 1.6);
          g.fillStyle = theme.fga(0.06 + 0.06 * wave);
          g.beginPath();
          g.arc(x, y, step * (0.07 + 0.04 * wave), 0, Math.PI * 2);
          g.fill();
        }
      }
      break;
    }
    case "rise": {
      const r = rng(bg.seed);
      g.fillStyle = theme.fga(0.09);
      for (let i = 0; i < 18; i++) {
        const s = min * (0.03 + r() * 0.09);
        const x = r() * W;
        const speed = H * (0.05 + r() * 0.08);
        const y = H + s - ((r() * H * 1.4 + t * speed) % (H * 1.4 + s * 2));
        g.save();
        g.translate(x, y);
        g.rotate(r() * Math.PI + t * (r() - 0.5));
        g.fillRect(-s / 2, -s / 2, s, s);
        g.restore();
      }
      break;
    }
    case "confetti": {
      const r = rng(bg.seed);
      // one celebratory burst that falls through and clears, so it never
      // sits on top of the text for long (and stills/exports stay clean)
      for (let i = 0; i < 46; i++) {
        const w = min * (0.01 + r() * 0.012);
        const h = w * (1.6 + r());
        const x0 = r() * W;
        const fall = H * (0.32 + r() * 0.3);
        const delay = r() * 0.9;
        const tt = Math.max(0, t - delay);
        const y = -h * 2 - r() * H * 0.2 + tt * fall;
        const wobble = 1.5 + r() * 2;
        const spin = r() * 6 - 3;
        const colour = CONFETTI[Math.floor(r() * CONFETTI.length)];
        if (t < delay || y > H + h * 2) continue; // consume rng first so pieces stay stable
        const x = x0 + Math.sin(tt * wobble + i) * min * 0.03;
        g.save();
        g.translate(x, y);
        g.rotate(tt * spin + i);
        g.globalAlpha = 0.9;
        g.fillStyle = colour;
        g.fillRect(-w / 2, -h / 2, w, h);
        g.restore();
      }
      break;
    }
    case "orbit": {
      const r = rng(bg.seed);
      const cx = W * 0.5;
      const cy = H * 0.5;
      for (let i = 0; i < 14; i++) {
        const radius = min * (0.25 + r() * 0.5);
        const a = r() * Math.PI * 2 + t * (0.15 + r() * 0.25) * (i % 2 ? 1 : -1);
        const s = min * (0.008 + r() * 0.02);
        g.fillStyle = theme.fga(0.14);
        g.beginPath();
        g.arc(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius * 0.8, s, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "stripes": {
      const step = min * 0.045;
      g.translate(W / 2, H / 2);
      g.rotate(-Math.PI / 4);
      g.fillStyle = theme.fga(0.035);
      const off = (t * step * 0.35) % (step * 2);
      const span = Math.hypot(W, H);
      for (let x = -span - off; x < span; x += step * 2) g.fillRect(x, -span, step, span * 2);
      break;
    }
  }
  g.restore();
}

/** Brand row at the top and counter row at the bottom. */
export function drawChrome(f: Frame, footerRight: string) {
  const { g, W, H, theme, m } = f;
  const size = Math.max(10, m.u * 2.1);
  g.save();
  font(g, MONO, 500, size, size * 0.08);
  g.fillStyle = theme.fga(0.75);
  g.textBaseline = "middle";
  const top = f.live ? m.chrome * 0.5 + size * 2.4 : m.chrome * 0.6 + size;
  g.fillText(`T3 CODE WRAPPED · ${f.label.toUpperCase()}`, m.pad * 0.6, top);
  const bottom = H - m.chrome * 0.6;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  g.fillText(`${pad2(f.index + 1)} / ${pad2(f.total)}`, m.pad * 0.6, bottom);
  g.textAlign = "right";
  g.fillText(footerRight.toUpperCase(), W - m.pad * 0.6, bottom);
  g.restore();
}
