import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { SceneT, Timeline } from "../timeline";
import { Segment } from "./media";

/** Places a scene on the timeline and fades it in/out over the shared background. */
export const Scene: React.FC<{
  s: SceneT;
  children: (s: SceneT) => React.ReactNode;
  fadeIn?: number;
  fadeOut?: number;
}> = ({ s, children, fadeIn = 12, fadeOut = 10 }) => (
  <Sequence from={s.from} durationInFrames={s.dur} premountFor={45} name={s.id}>
    <Fader dur={s.dur} fadeIn={fadeIn} fadeOut={fadeOut}>
      {children(s)}
    </Fader>
  </Sequence>
);

const Fader: React.FC<{ dur: number; fadeIn: number; fadeOut: number; children: React.ReactNode }> = ({
  dur,
  fadeIn,
  fadeOut,
  children,
}) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, fadeIn, dur - fadeOut, dur], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const sc = interpolate(f, [0, fadeIn], [1.02, 1], { extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ opacity: fadeIn === 0 && f < 1 ? 1 : o, transform: `scale(${sc})` }}>{children}</AbsoluteFill>;
};

/**
 * Cuts a footage clip into segments that line up with the scene's narration:
 * `marks` are footage times (s) that should land on scene frames `at`.
 * The first mark lands on frame 0, the last one on the end of the scene.
 */
export const segmentsFor = (marks: [footageSec: number, sceneFrame: number][]): Segment[] => {
  const out: Segment[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const [from, at] = marks[i];
    const [to, next] = marks[i + 1];
    if (next > at) out.push({ from, to, at, len: next - at });
  }
  return out;
};

export const sceneById = (tl: Timeline, id: string) => tl.scenes[id];
