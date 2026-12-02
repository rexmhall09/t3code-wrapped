import { renderScene, type Scene } from "../render/scenes";
import { starts } from "../render/timeline";
import { download, exportImages, exportVideo, ExportUnsupportedError, FORMATS, type FormatKey } from "../export/export";
import { h } from "./dom";

export interface ExportDialogOptions {
  scenes: () => Scene[];
  base: { label: string; name: string };
  hideProjects: boolean;
  onHideProjects(v: boolean): void;
  current: number;
}

type Kind = "video" | "images";

/** Modal export UI. Resolves when the dialog closes. */
export function openExportDialog(o: ExportDialogOptions): Promise<void> {
  return new Promise((resolve) => {
    let kind: Kind = "video";
    let format: FormatKey = innerWidth > innerHeight * 1.2 ? "landscape" : "portrait";
    let audio = true;
    const selected = new Set<number>([o.current, o.scenes().length - 1]);
    let busy: AbortController | null = null;

    const dialog = h("dialog", { class: "export-dialog", attrs: { "aria-labelledby": "export-title" } });
    const preview = h("canvas", { class: "export-preview", attrs: { "aria-hidden": "true" } });
    const status = h("p", { class: "export-status", attrs: { role: "status" } });
    const bar = h("span");
    const progress = h("div", { class: "export-progress", attrs: { hidden: "" } }, bar);
    const go = h("button", { class: "btn btn-primary", attrs: { type: "button" } }, "Export");
    const cancel = h("button", { class: "btn btn-secondary", attrs: { type: "button" } }, "Close");

    const seg = <T extends string>(name: string, options: [T, string][], get: () => T, set: (v: T) => void) => {
      const wrap = h("div", { class: "seg-control", attrs: { role: "radiogroup", "aria-label": name } });
      const render = () =>
        wrap.replaceChildren(
          ...options.map(([v, label]) => {
            const b = h("button", { class: "seg-btn", attrs: { type: "button", role: "radio", "aria-checked": String(get() === v) } }, label);
            b.addEventListener("click", () => {
              set(v);
              render();
              update();
            });
            return b;
          }),
        );
      render();
      return wrap;
    };

    const formatCards = h("div", { class: "format-cards", attrs: { role: "radiogroup", "aria-label": "Format" } });
    const renderFormats = () =>
      formatCards.replaceChildren(
        ...(Object.keys(FORMATS) as FormatKey[]).map((k) => {
          const f = FORMATS[k];
          const shape = h("span", { class: "format-shape" });
          shape.style.setProperty("--ar", String(f.w / f.h));
          const b = h(
            "button",
            { class: "format-card", attrs: { type: "button", role: "radio", "aria-checked": String(format === k) } },
            shape,
            h("span", { class: "format-name", text: f.label }),
            h("span", { class: "format-size", text: `${f.w}×${f.h}` }),
          );
          b.addEventListener("click", () => {
            format = k;
            renderFormats();
            update();
          });
          return b;
        }),
      );
    renderFormats();

    const audioBox = h("input", { attrs: { type: "checkbox" } });
    audioBox.checked = audio;
    audioBox.addEventListener("change", () => (audio = audioBox.checked));
    const hideBox = h("input", { attrs: { type: "checkbox" } });
    hideBox.checked = o.hideProjects;
    hideBox.addEventListener("change", () => {
      o.onHideProjects(hideBox.checked);
      update();
    });

    const videoOpts = h("div", { class: "export-section" }, h("label", { class: "toggle" }, audioBox, "Include music"), h("p", { class: "export-hint", attrs: { id: "video-hint" } }));
    const slideList = h("div", { class: "slide-list" });
    const imageOpts = h(
      "div",
      { class: "export-section" },
      h(
        "div",
        { class: "slide-list-head" },
        h("span", { text: "Slides" }),
        h(
          "span",
          {},
          h("button", { class: "link-btn", attrs: { type: "button" }, on: { click: () => (o.scenes().forEach((_, i) => selected.add(i)), update()) } }, "All"),
          " · ",
          h("button", { class: "link-btn", attrs: { type: "button" }, on: { click: () => (selected.clear(), update()) } }, "None"),
        ),
      ),
      slideList,
    );

    const renderSlides = () => {
      slideList.replaceChildren(
        ...o.scenes().map((s, i) => {
          const box = h("input", { attrs: { type: "checkbox" } });
          box.checked = selected.has(i);
          box.addEventListener("change", () => {
            if (box.checked) selected.add(i);
            else selected.delete(i);
            update();
          });
          return h("label", { class: "slide-item" }, box, h("span", { class: "slide-num", text: String(i + 1).padStart(2, "0") }), s.title);
        }),
      );
    };

    function drawPreview() {
      const scenes = o.scenes();
      const f = FORMATS[format];
      const maxW = 240;
      const maxH = 300;
      const scale = Math.min(maxW / f.w, maxH / f.h);
      const W = Math.round(f.w * scale);
      const H = Math.round(f.h * scale);
      const dpr = Math.min(2, devicePixelRatio || 1);
      preview.width = W * dpr;
      preview.height = H * dpr;
      preview.style.setProperty("width", `${W}px`);
      preview.style.setProperty("height", `${H}px`);
      const g = preview.getContext("2d")!;
      // render at full resolution then scale down so type matches the export
      g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
      const idx = kind === "images" ? ([...selected].sort((a, b) => a - b)[0] ?? scenes.length - 1) : scenes.length - 1;
      renderScene(g, scenes[idx], { ...o.base, W: f.w, H: f.h, t: 99, motion: false, live: false, index: idx, total: scenes.length });
    }

    function update() {
      videoOpts.hidden = kind !== "video";
      imageOpts.hidden = kind !== "images";
      renderSlides();
      const { total } = starts(o.scenes());
      videoOpts.querySelector("#video-hint")!.textContent = `${Math.round(total)} seconds, ${o.scenes().length} slides. Rendered on your device; usually takes under a minute.`;
      go.textContent = kind === "video" ? "Export video" : selected.size > 1 ? `Export ${selected.size} images (.zip)` : "Export image";
      (go as HTMLButtonElement).disabled = kind === "images" && selected.size === 0;
      drawPreview();
    }

    const close = () => {
      busy?.abort();
      dialog.close();
    };
    cancel.addEventListener("click", () => (busy ? busy.abort() : close()));
    dialog.addEventListener("close", () => {
      busy?.abort();
      dialog.remove();
      resolve();
    });
    dialog.addEventListener("cancel", (e) => {
      if (busy) {
        e.preventDefault();
        busy.abort();
      }
    });

    go.addEventListener("click", async () => {
      busy = new AbortController();
      const signal = busy.signal;
      dialog.classList.add("busy");
      progress.hidden = false;
      cancel.textContent = "Cancel";
      (go as HTMLButtonElement).disabled = true;
      const onProgress = (f: number, label: string) => {
        bar.style.setProperty("--p", String(f));
        status.textContent = `${label}… ${Math.round(f * 100)}%`;
      };
      try {
        const scenes = o.scenes();
        const result =
          kind === "video"
            ? await exportVideo(scenes, format, o.base, { audio }, onProgress, signal)
            : await exportImages(scenes, [...selected].sort((a, b) => a - b), format, o.base, onProgress);
        download(result.blob, result.name);
        status.textContent = `Saved ${result.name} (${(result.blob.size / 1048576).toFixed(1)} MB).`;
      } catch (e) {
        const err = e as Error;
        if (err.name === "AbortError" || signal.aborted) status.textContent = "Export cancelled.";
        else if (err instanceof ExportUnsupportedError) status.textContent = err.message;
        else status.textContent = `Export failed: ${err.message}`;
      } finally {
        busy = null;
        dialog.classList.remove("busy");
        progress.hidden = true;
        cancel.textContent = "Close";
        (go as HTMLButtonElement).disabled = false;
      }
    });

    dialog.append(
      h(
        "div",
        { class: "export-body" },
        h(
          "div",
          { class: "export-controls" },
          h("h2", { attrs: { id: "export-title" }, text: "Export" }),
          seg<Kind>("What to export", [["video", "Video"], ["images", "Images"]], () => kind, (v) => (kind = v)),
          h("p", { class: "export-label", text: "Format" }),
          formatCards,
          videoOpts,
          imageOpts,
          h("label", { class: "toggle" }, hideBox, "Hide project names"),
        ),
        h("div", { class: "export-side" }, h("div", { class: "preview-frame" }, preview), h("p", { class: "export-hint", text: "Preview" })),
      ),
      h("div", { class: "export-footer" }, h("div", { class: "export-feedback" }, progress, status), h("div", { class: "export-buttons" }, cancel, go)),
    );
    document.body.append(dialog);
    update();
    dialog.showModal();
  });
}
