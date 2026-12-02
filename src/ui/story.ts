import { animateCounts, type Slide, type SlideContext } from "./slides";
import { h, reducedMotion } from "./dom";

/**
 * Instagram/Wrapped-style story player: tap right/left (or ←/→, space) to
 * navigate, press and hold to pause, auto-advance with progress segments.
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

  constructor(
    private slides: Slide[],
    private ctx: SlideContext,
    private onClose: () => void,
  ) {
    this.bars = slides.map(() => h("span", { class: "seg" }, h("i")));
    this.stage = h("div", { class: "stage" });
    this.live = h("p", { class: "sr-only", attrs: { "aria-live": "polite" } });
    const pauseBtn = h("button", { class: "icon-btn", attrs: { type: "button", "aria-label": "Pause", "data-no-advance": "" }, text: "❚❚" });
    pauseBtn.addEventListener("click", () => {
      this.setPaused(!this.paused);
      pauseBtn.textContent = this.paused ? "▶" : "❚❚";
      pauseBtn.setAttribute("aria-label", this.paused ? "Play" : "Pause");
    });
    this.el = h(
      "section",
      { class: "story", attrs: { "aria-roledescription": "story", "aria-label": "Your T3 Code Wrapped", tabindex: "-1" } },
      h("div", { class: "story-top" }, h("div", { class: "segments" }, ...this.bars)),
      h(
        "div",
        { class: "story-controls" },
        pauseBtn,
        h("button", { class: "icon-btn", attrs: { type: "button", "aria-label": "Close", "data-no-advance": "" }, on: { click: () => this.close() }, text: "✕" }),
      ),
      this.stage,
      h("button", { class: "nav-zone prev", attrs: { type: "button", "aria-label": "Previous slide" } }),
      h("button", { class: "nav-zone next", attrs: { type: "button", "aria-label": "Next slide" } }),
      this.live,
    );

    const prev = this.el.querySelector<HTMLElement>(".nav-zone.prev")!;
    const next = this.el.querySelector<HTMLElement>(".nav-zone.next")!;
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
    this.live.textContent = `Slide ${i + 1} of ${this.slides.length}`;
    const last = i === this.slides.length - 1;
    this.el.classList.toggle("at-end", last);
    if (last) this.bars[i].style.setProperty("--p", "1");
  }

  private setPaused(p: boolean) {
    this.paused = p;
    this.el.classList.toggle("paused", p);
  }

  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
    if (e.key === "ArrowRight" || (e.key === " " && !(e.target as HTMLElement)?.closest?.("button"))) {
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
