import narration from "./generated/narration.json";
import { FPS } from "./theme";

export type Word = { w: string; s: number; e: number };
export type NarrLine = { file: string; dur: number; say: string; cap: string; words: Word[] };
export type LineT = NarrLine & { from: number; frames: number }; // `from` = absolute frame
export type SceneT = { id: string; from: number; dur: number; lines: LineT[] };
export type Timeline = { scenes: Record<string, SceneT>; order: SceneT[]; total: number };

const N = narration as unknown as Record<string, Record<string, NarrLine[]>>;

export type SceneSpec = {
  id: string;
  /** seconds of picture before the first line */
  pre?: number;
  /** seconds of picture after the last line */
  post?: number;
  /** minimum scene length in seconds (for scenes without narration) */
  min?: number;
  /** seconds between lines */
  gap?: number;
};

// Lays the scenes end to end; each scene lasts as long as its narration (+ padding).
export function buildTimeline(video: string, specs: SceneSpec[]): Timeline {
  const scenes: Record<string, SceneT> = {};
  const order: SceneT[] = [];
  let at = 0;
  for (const spec of specs) {
    const lines = N[video]?.[spec.id] ?? [];
    const pre = Math.round((spec.pre ?? 0.5) * FPS);
    const gap = Math.round((spec.gap ?? 0.35) * FPS);
    let t = at + pre;
    const lt: LineT[] = lines.map((l) => {
      const frames = Math.ceil(l.dur * FPS);
      const line = { ...l, from: t, frames };
      t += frames + gap;
      return line;
    });
    const speechEnd = lines.length ? t - gap : at + pre;
    let end = speechEnd + Math.round((spec.post ?? 0.7) * FPS);
    end = Math.max(end, at + Math.round((spec.min ?? 0) * FPS));
    const s = { id: spec.id, from: at, dur: end - at, lines: lt };
    scenes[spec.id] = s;
    order.push(s);
    at = end;
  }
  return { scenes, order, total: at };
}

export const allLines = (tl: Timeline) => tl.order.flatMap((s) => s.lines);

/** Frame (relative to the scene) where line `i` of the scene starts. */
export const lineAt = (s: SceneT, i: number) => (s.lines[i] ? s.lines[i].from - s.from : 0);
