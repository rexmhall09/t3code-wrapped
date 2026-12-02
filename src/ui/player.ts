import type { Wrapped } from "../data/stats";
import { LiveAudio } from "../audio";
import { buildScenes, renderScene, type Scene } from "../render/scenes";
import { drawTransition, TRANSITION } from "../render/timeline";
import { hours, fmt, prettyModel } from "./format";
import { h, svg, reducedMotion } from "./dom";
import { openExportDialog } from "./exportDialog";

const icon = (d: string[], filled = false) =>
  svg(
    "svg",
    { viewBox: "0 0 16 16", fill: filled ? "currentColor" : "none", stroke: filled ? "none" : "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    ...d.map((p) => svg("path", { d: p })),
  );
const ICONS = {
  pause: () => icon(["M5.5 3.5v9", "M10.5 3.5v9"]),
  play: () => icon(["M5 3.2v9.6L12.6 8z"], true),
  close: () => icon(["M4 4l8 8", "M12 4l-8 8"]),
  sound: () => icon(["M2.5 6v4h2.5l3.5 3V3L5 6z", "M11 5.5a3.5 3.5 0 0 1 0 5", "M12.8 3.6a6 6 0 0 1 0 8.8"]),
  muted: () => icon(["M2.5 6v4h2.5l3.5 3V3L5 6z", "M11 6l4 4", "M15 6l-4 4"]),
  download: () => icon(["M8 2.5v8", "M4.5 7.5L8 11l3.5-3.5", "M3 13.5h10"]),
};

export interface PlayerOptions {
  name: string;
  hideProjects: boolean;
}

export class Player {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private scenes: Scene[];
  private index = 0;
  private t = 0;
  private paused = false;
  private raf = 0;
  private last = 0;
  private trans: { from: number; fromT: number; start: number; origin?: [number, number] } | null = null;
  private bars: HTMLElement[] = [];
  private segWrap: HTMLElement;
  private live: HTMLElement;
  private actions: HTMLElement;
  private pauseBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;
  private audio = new LiveAudio();
  private motion = !reducedMotion();
  private holdTimer = 0;
  private held = false;
  private dialogOpen = false;
  private ro: ResizeObserver;
  private dpr = 1;

  constructor(
    private w: Wrapped,
    private opts: PlayerOptions,
    private onClose: () => void,
  ) {
    this.scenes = buildScenes(w, opts);
    this.canvas = h("canvas", { class: "player-canvas", attrs: { role: "img", "aria-label": "Your T3 Code Wrapped story" } });
    this.g = this.canvas.getContext("2d")!;
    this.segWrap = h("div", { class: "segments" });
    this.live = h("p", { class: "sr-only", attrs: { "aria-live": "polite" } });
    this.pauseBtn = this.button("Pause", ICONS.pause(), () => this.setPaused(!this.paused));
    this.muteBtn = this.button("Mute", ICONS.sound(), () => this.setMuted(!this.audio.muted));
    const hide = h("input", { attrs: { type: "checkbox" } });
    hide.checked = opts.hideProjects;
    hide.addEventListener("change", () => this.setHideProjects(hide.checked));
    this.actions = h(
      "div",
      { class: "player-actions" },
      h("button", { class: "btn btn-primary", attrs: { type: "button" }, on: { click: () => this.openExport() } }, ICONS.download(), "Export video or images"),
      h("button", { class: "btn btn-secondary", attrs: { type: "button" }, on: { click: () => this.shareOnX() } }, "Share on X"),
      h("button", { class: "btn btn-secondary", attrs: { type: "button" }, on: { click: () => this.go(0) } }, "Replay"),
      h("label", { class: "toggle" }, hide, "Hide project names"),
    );
    this.el = h(
      "section",
      { class: "player", attrs: { "aria-roledescription": "story", "aria-label": "Your T3 Code Wrapped", tabindex: "-1" } },
      this.canvas,
      h(
        "div",
        { class: "player-top" },
        this.segWrap,
        h("div", { class: "player-controls" }, this.muteBtn, this.pauseBtn, this.button("Export", ICONS.download(), () => this.openExport()), this.button("Close", ICONS.close(), () => this.close())),
      ),
      this.actions,
      this.live,
    );
    this.buildSegments();
    this.bindPointer();
    this.onKey = this.onKey.bind(this);
    this.onVisibility = this.onVisibility.bind(this);
    this.ro = new ResizeObserver(() => this.resize());
  }

  private button(label: string, iconEl: SVGElement, onClick: () => void) {
    const b = h("button", { class: "icon-btn", attrs: { type: "button", "aria-label": label, title: label } }, iconEl);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  private buildSegments() {
    this.bars = this.scenes.map(() => h("span", { class: "seg" }, h("i")));
    this.segWrap.replaceChildren(...this.bars);
  }

  private get label() {
    return this.w.year ? String(this.w.year) : "All time";
  }

  start() {
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.ro.observe(this.el);
    this.resize();
    this.audio.start();
    this.go(0, true);
    this.el.focus();
    this.last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.paused && !this.dialogOpen) {
        this.t += dt;
        const scene = this.scenes[this.index];
        const isLast = this.index === this.scenes.length - 1;
        if (!isLast) {
          const f = Math.min(1, this.t / scene.duration);
          this.bars[this.index].style.setProperty("--p", String(f));
          if (f >= 1) this.go(this.index + 1);
        }
      }
      this.draw(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.el.getBoundingClientRect();
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  private draw(now: number) {
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    if (!W || !H) return;
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const base = { W, H, motion: this.motion, live: true, total: this.scenes.length, label: this.label, name: this.opts.name };
    const scene = this.scenes[this.index];
    if (this.trans && this.motion) {
      const p = (now - this.trans.start) / 1000 / TRANSITION;
      if (p < 1) {
        drawTransition(
          g,
          { scene: this.scenes[this.trans.from], t: this.trans.fromT, index: this.trans.from },
          { scene, t: this.t, index: this.index },
          p,
          base,
          this.trans.origin,
        );
        return;
      }
      this.trans = null;
    }
    renderScene(g, scene, { ...base, t: this.t, index: this.index });
  }

  go(i: number, instant = false, origin?: [number, number]) {
    if (i < 0 || i >= this.scenes.length) return;
    if (i === this.index && !instant) return;
    if (!instant) this.trans = { from: this.index, fromT: this.t, start: performance.now(), origin };
    this.index = i;
    this.t = 0;
    this.bars.forEach((b, j) => b.style.setProperty("--p", j < i ? "1" : j === i && i === this.scenes.length - 1 ? "1" : "0"));
    const scene = this.scenes[i];
    const last = i === this.scenes.length - 1;
    this.el.classList.toggle("at-end", last);
    this.live.textContent = `Slide ${i + 1} of ${this.scenes.length}. ${scene.alt}`;
    if (!instant) this.audio.transition(i, scene.id === "persona" || scene.id === "summary");
  }

  private bindPointer() {
    const c = this.canvas;
    c.addEventListener("pointerdown", () => {
      this.audio.unlock();
      this.held = false;
      this.holdTimer = window.setTimeout(() => {
        this.held = true;
        this.setPaused(true);
      }, 230);
    });
    const end = () => {
      clearTimeout(this.holdTimer);
      if (this.held) this.setPaused(false);
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointerleave", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("click", (e) => {
      if (this.held) {
        this.held = false;
        return;
      }
      const r = c.getBoundingClientRect();
      const x = e.clientX - r.left;
      const origin: [number, number] = [x, e.clientY - r.top];
      if (x < r.width * 0.3) this.go(this.index - 1, false, origin);
      else this.go(this.index + 1, false, origin);
    });
  }

  private setPaused(p: boolean) {
    this.paused = p;
    this.el.classList.toggle("paused", p);
    this.pauseBtn.replaceChildren(p ? ICONS.play() : ICONS.pause());
    this.pauseBtn.setAttribute("aria-label", p ? "Play" : "Pause");
    if (p) this.audio.pause();
    else this.audio.resume();
  }

  private setMuted(m: boolean) {
    this.audio.unlock();
    this.audio.setMuted(m);
    this.muteBtn.replaceChildren(m ? ICONS.muted() : ICONS.sound());
    this.muteBtn.setAttribute("aria-label", m ? "Unmute" : "Mute");
  }

  private setHideProjects(hide: boolean) {
    this.opts.hideProjects = hide;
    this.scenes = buildScenes(this.w, this.opts);
    this.index = Math.min(this.index, this.scenes.length - 1);
  }

  private async openExport() {
    this.dialogOpen = true;
    this.audio.pause();
    await openExportDialog({
      scenes: () => this.scenes,
      base: { label: this.label, name: this.opts.name },
      hideProjects: this.opts.hideProjects,
      onHideProjects: (v) => {
        this.setHideProjects(v);
        const box = this.actions.querySelector<HTMLInputElement>("input[type=checkbox]");
        if (box) box.checked = v;
      },
      current: this.index,
    });
    this.dialogOpen = false;
    if (!this.paused) this.audio.resume();
    this.el.focus();
  }

  private shareOnX() {
    const w = this.w;
    const t = w.totals;
    const year = w.year ?? "all-time";
    const lines = [
      `My ${year} in T3 Code:`,
      `${fmt(t.prompts)} prompts`,
      `${fmt(hours(t.agentMs))} agent hours`,
      w.models[0] ? `Top model: ${prettyModel(w.models[0].name)}` : "",
      w.politeness.please ? `Said "please" ${fmt(w.politeness.please)} times` : "",
      `Personality: ${w.persona.title}`,
      "",
      "Get yours:",
    ].filter((l, i, a) => l || a[i - 1]);
    const url = `https://x.com/intent/post?text=${encodeURIComponent(lines.join("\n"))}&url=${encodeURIComponent("https://rexmhall09.github.io/t3code-wrapped/")}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  private onKey(e: KeyboardEvent) {
    if (this.dialogOpen) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("input, select, textarea")) return;
    if (e.key === "ArrowRight" || (e.key === " " && !target?.closest?.("button"))) {
      e.preventDefault();
      this.go(this.index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      this.go(this.index - 1);
    } else if (e.key === "Escape") {
      this.close();
    } else if (e.key.toLowerCase() === "p") {
      this.setPaused(!this.paused);
    } else if (e.key.toLowerCase() === "m") {
      this.setMuted(!this.audio.muted);
    }
  }

  private onVisibility() {
    if (document.hidden) this.setPaused(true);
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.audio.stop();
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.el.remove();
    this.onClose();
  }
}
