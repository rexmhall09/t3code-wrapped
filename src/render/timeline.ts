import { easeInOut } from "./engine";
import { renderScene, type RenderOptions, type Scene } from "./scenes";

export const TRANSITION = 0.55;

type Base = Omit<RenderOptions, "t" | "index">;

/**
 * Draws `to` revealing itself over `from` with an expanding circle.
 * p = 0 shows only `from`, p = 1 only `to`.
 */
export function drawTransition(g: CanvasRenderingContext2D, from: { scene: Scene; t: number; index: number }, to: { scene: Scene; t: number; index: number }, p: number, base: Base, origin?: [number, number]) {
  const e = easeInOut(p);
  if (e < 1) renderScene(g, from.scene, { ...base, t: from.t, index: from.index });
  if (e <= 0) return;
  const [ox, oy] = origin ?? [base.W / 2, base.H / 2];
  const r = Math.hypot(Math.max(ox, base.W - ox), Math.max(oy, base.H - oy)) * e;
  g.save();
  g.beginPath();
  g.arc(ox, oy, r, 0, Math.PI * 2);
  g.clip();
  renderScene(g, to.scene, { ...base, t: to.t, index: to.index });
  g.restore();
}

export function starts(scenes: Scene[]) {
  const out: number[] = [];
  let acc = 0;
  for (const s of scenes) {
    out.push(acc);
    acc += s.duration;
  }
  return { starts: out, total: acc };
}

/** Renders the whole story at global time T (used for video export). */
export function drawAt(g: CanvasRenderingContext2D, scenes: Scene[], T: number, base: Base) {
  const { starts: st } = starts(scenes);
  let i = st.length - 1;
  while (i > 0 && st[i] > T) i--;
  const t = T - st[i];
  if (i > 0 && t < TRANSITION) {
    drawTransition(g, { scene: scenes[i - 1], t: scenes[i - 1].duration, index: i - 1 }, { scene: scenes[i], t, index: i }, t / TRANSITION, base);
  } else {
    renderScene(g, scenes[i], { ...base, t, index: i });
  }
}
