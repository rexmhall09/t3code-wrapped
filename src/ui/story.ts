import { animateCounts, type Slide, type SlideContext } from "./slides";
import { h, svg, reducedMotion } from "./dom";

const icon = (paths: string[]) =>
  svg(
    "svg",
    { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "aria-hidden": "true" },
    ...paths.map((d) => svg("path", { d })),
  );
const ICONS = {
  pause: () => icon(["M5.5 3.5v9", "M10.5 3.5v9"]),
  play: () => svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M5 3.2v9.6L12.6 8z", fill: "currentColor" })),
  close: () => icon(["M4 4l8 8", "M12 4l-8 8"]),
};

/**
 * Story player: tap right/left (or ←/→, space) to navigate, press and hold to
 * pause, auto-advance with progress segments.
 */
export class Story {
  private index = -1;
  private elapsed = 0;
  private lastTick = 0;
  private paused = false;
  private raf = 0;
  private holdTimer = 0;
  private held = false;
  readonly el: HTMLElement;
  private stage: HTMLElement;
  private bars: HTMLElement[];
  private live: HTMLElement;
  private counter: HTMLElement;
  private pauseBtn: HTMLButtonElement;

  constructor(
    private slides: Slide[],
    private ctx: SlideContext,
    label: string,
    private onClose: () => void,
  ) {
    this.bars = slides.map(() => h("span", { class: "seg" }, h("i")));
    this.stage = h("div", { class: "stage" });
    this.live = h("p", { class: "sr-only", attrs: { "aria-live": "polite" } });
    this.counter = h("span");
    this.pauseBtn = h("button", { class: "icon-btn", attrs: { type: "button", "aria-label": "Pause" } }, ICONS.pause());
    this.pauseBtn.addEventListener("click", () => this.setPaused(!this.paused));
    const prev = h("button", { class: "nav-zone prev", attrs: { type: "button", "aria-label": "Previous slide" } });
    const next = h("button", { class: "nav-zone next", attrs: { type: "button", "aria-label": "Next slide" } });

    this.el = h(
      "section",
      { class: "story", attrs: { "aria-roledescription": "story", "aria-label": "Your T3 Code Wrapped", tabindex: "-1" } },
      h(
        "div",
        { class: "story-card" },
        this.stage,
        prev,
        next,
        h(
          "div",
          { class: "story-top" },
          h("div", { class: "segments" }, ...this.bars),
          h(
            "div",
            { class: "story-meta" },
            h("span", { text: `T3 Code Wrapped · ${label}` }),
            h(
              "span",
              { class: "controls" },
              this.pauseBtn,
              h("button", { class: "icon-btn", attrs: { type: "button", "aria-label": "Close" }, on: { click: () => this.close() } }, ICONS.close()),
            ),
          ),
        ),
        h("div", { class: "story-foot" }, this.counter, h("span", { text: ctx.name })),
      ),
      this.live,
    );

    for (const [zone, go] of [
      [prev, () => this.go(this.index - 1)],
      [next, () => this.go(this.index + 1)],
    ] as const) {
      zone.addEventListener("pointerdown", () => {
        this.held = false;
        this.holdTimer = window.setTimeout(() => {
          this.held = true;
          this.setPaused(true);
        }, 220);
      });
      const end = () => {
        clearTimeout(this.holdTimer);
        if (this.held) this.setPaused(false);
      };
      zone.addEventListener("pointerup", end);
      zone.addEventListener("pointerleave", end);
      zone.addEventListener("pointercancel", end);
      zone.addEventListener("click", () => {
        if (!this.held) go();
        this.held = false;
      });
    }
    this.onKey = this.onKey.bind(this);
    this.onVisibility = this.onVisibility.bind(this);
  }

  start() {
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.go(0);
    this.el.focus();
    this.lastTick = performance.now();
    const loop = (now: number) => {
      const dt = now - this.lastTick;
      this.lastTick = now;
      const slide = this.slides[this.index];
      if (!this.paused && slide?.duration) {
        this.elapsed += dt;
        const f = Math.min(1, this.elapsed / slide.duration);
        this.bars[this.index].style.setProperty("--p", String(f));
        if (f >= 1) this.go(this.index + 1);
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Re-render the current slide (e.g. after toggling "hide project names"). */
  refresh() {
    const i = this.index;
    this.index = -1;
    this.go(i, true);
  }

  go(i: number, instant = false) {
    if (i < 0) i = 0;
    if (i >= this.slides.length) return;
    if (i === this.index) return;
    this.index = i;
    this.elapsed = 0;
    this.bars.forEach((b, j) => b.style.setProperty("--p", j < i ? "1" : "0"));
    const slide = this.slides[i];
    this.el.dataset.theme = slide.theme;
    const content = slide.render(this.ctx);
    content.classList.add("slide", `slide-${slide.id}`);
    if (instant || reducedMotion()) content.classList.add("instant");
    this.stage.replaceChildren(content);
    animateCounts(content);
    const pad = (n: number) => String(n).padStart(2, "0");
    this.counter.textContent = `${pad(i + 1)} / ${pad(this.slides.length)}`;
    this.live.textContent = `Slide ${i + 1} of ${this.slides.length}`;
    const last = i === this.slides.length - 1;
    this.el.classList.toggle("at-end", last);
    if (last) this.bars[i].style.setProperty("--p", "1");
  }

  private setPaused(p: boolean) {
    this.paused = p;
    this.el.classList.toggle("paused", p);
    this.pauseBtn.replaceChildren(p ? ICONS.play() : ICONS.pause());
    this.pauseBtn.setAttribute("aria-label", p ? "Play" : "Pause");
  }

  private onKey(e: KeyboardEvent) {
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
    }
  }

  private onVisibility() {
    if (document.hidden) this.setPaused(true);
  }

  close() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.el.remove();
    this.onClose();
  }
}
