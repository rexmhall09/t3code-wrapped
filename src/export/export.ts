import { renderScene, type RenderOptions, type Scene } from "../render/scenes";
import { drawAt, starts } from "../render/timeline";
import { renderSoundtrack } from "../audio";
import { zip } from "./zip";

export const FORMATS = {
  portrait: { label: "Story 9:16", w: 1080, h: 1920 },
  square: { label: "Square 1:1", w: 1080, h: 1080 },
  landscape: { label: "Landscape 16:9", w: 1920, h: 1080 },
} as const;
export type FormatKey = keyof typeof FORMATS;

type Base = Pick<RenderOptions, "label" | "name">;
export type Progress = (fraction: number, label: string) => void;

function canvasFor(format: FormatKey) {
  const { w, h } = FORMATS[format];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, g: canvas.getContext("2d", { alpha: false })!, w, h };
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not encode PNG"))), "image/png"));

/** One PNG per selected scene (settled end state). Returns a PNG or a ZIP. */
export async function exportImages(scenes: Scene[], indices: number[], format: FormatKey, base: Base, onProgress: Progress) {
  const { canvas, g, w, h } = canvasFor(format);
  const files: { name: string; blob: Blob }[] = [];
  for (const [n, i] of indices.entries()) {
    onProgress(n / indices.length, `Rendering ${scenes[i].title}`);
    renderScene(g, scenes[i], { ...base, W: w, H: h, t: 99, motion: false, live: false, index: i, total: scenes.length });
    files.push({ name: `t3code-wrapped-${String(i + 1).padStart(2, "0")}-${scenes[i].id}-${format}.png`, blob: await toBlob(canvas) });
    await new Promise((r) => setTimeout(r));
  }
  onProgress(1, "Done");
  if (files.length === 1) return { blob: files[0].blob, name: files[0].name };
  return { blob: await zip(files), name: `t3code-wrapped-${format}.zip` };
}

export class ExportUnsupportedError extends Error {}

/** Renders the full story to an MP4 (H.264/AAC where available) with WebCodecs. */
export async function exportVideo(scenes: Scene[], format: FormatKey, base: Base, opts: { audio: boolean; fps?: number }, onProgress: Progress, signal: AbortSignal) {
  if (typeof VideoEncoder === "undefined") throw new ExportUnsupportedError("This browser can't encode video. Try a recent Chrome, Edge, Safari or Firefox.");
  const mb = await import("mediabunny");
  const fps = opts.fps ?? 30;
  const { canvas, g, w, h } = canvasFor(format);
  const { starts: st, total } = starts(scenes);
  const duration = total + 0.5;

  const videoCodec = await mb.getFirstEncodableVideoCodec(["avc", "vp9", "av1", "hevc"], { width: w, height: h });
  if (!videoCodec) throw new ExportUnsupportedError("This browser can't encode MP4 video at this size.");
  const audioCodec = opts.audio ? await mb.getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: 48000 }) : null;

  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
  const video = new mb.CanvasSource(canvas, { codec: videoCodec, quality: mb.QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  let audio: InstanceType<typeof mb.AudioBufferSource> | null = null;
  if (audioCodec) {
    audio = new mb.AudioBufferSource({ codec: audioCodec, quality: mb.QUALITY_HIGH });
    output.addAudioTrack(audio);
  }
  const abort = () => void output.cancel();
  signal.addEventListener("abort", abort);
  try {
    await output.start();
    if (audio) {
      onProgress(0, "Mixing the soundtrack");
      const buffer = await renderSoundtrack(
        duration,
        scenes.map((s, i) => ({ time: st[i], index: i, celebrate: s.id === "persona" || s.id === "summary" })),
      );
      await audio.add(buffer);
      audio.close();
    }
    const frames = Math.ceil(duration * fps);
    const renderBase = { ...base, W: w, H: h, motion: true, live: false, total: scenes.length };
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");
      drawAt(g, scenes, Math.min(i / fps, total - 0.001), renderBase);
      await video.add(i / fps, 1 / fps);
      if (i % 10 === 0) {
        onProgress(i / frames, `Rendering frame ${i} of ${frames}`);
        await new Promise((r) => setTimeout(r));
      }
    }
    video.close();
    onProgress(0.99, "Finishing up");
    await output.finalize();
    const buf = output.target.buffer!;
    onProgress(1, "Done");
    return { blob: new Blob([buf], { type: "video/mp4" }), name: `t3code-wrapped-${format}.mp4` };
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
