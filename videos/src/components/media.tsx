import React from "react";
import { Video } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, rubik, SITE_URL } from "../theme";

// Footage was captured at 1280×720 CSS pixels; all coordinates below are in that space.
export const SRC_W = 1280;
export const SRC_H = 720;

export type Focus = { at: number; x: number; y: number; scale: number };

/** Interpolated zoom: keyframes in scene frames, focus point in source pixels. */
const zoomAt = (frame: number, keys: Focus[]) => {
  if (!keys.length) return { x: SRC_W / 2, y: SRC_H / 2, scale: 1 };
  const at = keys.map((k) => k.at);
  const opt = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const ez = (vals: number[]) => (keys.length === 1 ? vals[0] : interpolate(frame, at, vals, { ...opt, easing: (t) => t * t * (3 - 2 * t) }));
  return { x: ez(keys.map((k) => k.x)), y: ez(keys.map((k) => k.y)), scale: ez(keys.map((k) => k.scale)) };
};

export const BrowserFrame: React.FC<{
  width: number;
  children: React.ReactNode;
  zoom?: Focus[];
  url?: string;
  style?: React.CSSProperties;
}> = ({ width, children, zoom = [], url = SITE_URL, style }) => {
  const frame = useCurrentFrame();
  const h = (width * SRC_H) / SRC_W;
  const k = width / SRC_W;
  const z = zoomAt(frame, zoom);
  const s = z.scale;
  // keep the zoomed view inside the page
  const fx = Math.min(Math.max(z.x, SRC_W / 2 / s), SRC_W - SRC_W / 2 / s);
  const fy = Math.min(Math.max(z.y, SRC_H / 2 / s), SRC_H - SRC_H / 2 / s);
  const tx = width / 2 - fx * k * s;
  const ty = h / 2 - fy * k * s;
  const bar = Math.round(width * 0.036);
  return (
    <div
      style={{
        width,
        borderRadius: 22,
        overflow: "hidden",
        background: "#fff",
        boxShadow: "0 40px 100px rgba(15,10,50,.45), 0 0 0 1.5px rgba(255,255,255,.35)",
        ...style,
      }}
    >
      <div
        style={{
          height: bar,
          background: "linear-gradient(#f3f4fb, #e9eaf5)",
          display: "flex",
          alignItems: "center",
          padding: `0 ${bar * 0.5}px`,
          gap: bar * 0.22,
          direction: "ltr",
        }}
      >
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <div key={c} style={{ width: bar * 0.26, height: bar * 0.26, borderRadius: "50%", background: c }} />
        ))}
        <div
          style={{
            marginInline: "auto",
            background: "#fff",
            borderRadius: 999,
            padding: `${bar * 0.1}px ${bar * 0.6}px`,
            fontFamily: rubik,
            fontSize: bar * 0.38,
            color: C.muted,
            display: "flex",
            alignItems: "center",
            gap: 8,
            boxShadow: "inset 0 0 0 1px #e1e3ef",
          }}
        >
          <span style={{ fontSize: bar * 0.32 }}>🔒</span>
          {url}
        </div>
        <div style={{ width: bar * 1.2 }} />
      </div>
      <div style={{ width, height: h, position: "relative", overflow: "hidden", background: C.paper }}>
        <div
          style={{
            position: "absolute",
            width: SRC_W,
            height: SRC_H,
            transformOrigin: "0 0",
            transform: `translate(${tx}px, ${ty}px) scale(${k * s})`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

export type Segment = { from: number; to: number; at: number; len: number };

/** Plays parts of a footage clip; each part is stretched to fit its slot (in scene frames). */
export const Footage: React.FC<{ src: string; segments: Segment[] }> = ({ src, segments }) => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      {segments.map((sg, i) => {
        const rate = ((sg.to - sg.from) * fps) / sg.len;
        return (
          <Sequence key={i} from={sg.at} durationInFrames={sg.len} layout="none">
            <Video
              src={staticFile(src)}
              trimBefore={Math.round(sg.from * fps)}
              playbackRate={Math.max(0.25, rate)}
              muted
              style={{ position: "absolute", width: SRC_W, height: SRC_H }}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

/** Converts a footage time (s) to a scene frame using the segments. */
export const footageToFrame = (t: number, segments: Segment[], fps = 30) => {
  for (const sg of segments) {
    if (t >= sg.from && t <= sg.to) return sg.at + ((t - sg.from) / (sg.to - sg.from)) * sg.len;
  }
  return null;
};

export type ClickEvent = { t: number; type: string; x?: number; y?: number; label?: string };

/** A mouse pointer gliding between the recorded clicks, with a ripple on each click. */
export const Cursor: React.FC<{ events: ClickEvent[]; segments: Segment[] }> = ({ events, segments }) => {
  const frame = useCurrentFrame();
  const clicks = events
    .filter((e) => e.type === "click" && e.x !== undefined)
    .map((e) => ({ f: footageToFrame(e.t, segments), x: e.x as number, y: e.y as number }))
    .filter((c): c is { f: number; x: number; y: number } => c.f !== null);
  if (!clicks.length) return null;
  const travel = 14;
  let x = clicks[0].x + 120;
  let y = clicks[0].y + 160;
  let ripple: { x: number; y: number; age: number } | null = null;
  for (let i = 0; i < clicks.length; i++) {
    const c = clicks[i];
    const prev = i ? clicks[i - 1] : { x: c.x + 120, y: c.y + 160, f: c.f - travel * 2 };
    const start = Math.max(prev.f + 4, c.f - travel);
    if (frame >= start) {
      const p = interpolate(frame, [start, c.f], [0, 1], { extrapolateRight: "clamp", easing: (t) => 1 - (1 - t) ** 3 });
      x = prev.x + (c.x - prev.x) * p;
      y = prev.y + (c.y - prev.y) * p;
    }
    if (frame >= c.f && frame < c.f + 18) ripple = { x: c.x, y: c.y, age: frame - c.f };
  }
  const press = ripple && ripple.age < 5 ? 0.85 : 1;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {ripple ? (
        <div
          style={{
            position: "absolute",
            left: ripple.x - 30,
            top: ripple.y - 30,
            width: 60,
            height: 60,
            borderRadius: "50%",
            border: `4px solid ${C.violet}`,
            opacity: 1 - ripple.age / 18,
            transform: `scale(${0.4 + ripple.age / 12})`,
          }}
        />
      ) : null}
      <svg
        width={30}
        height={38}
        viewBox="0 0 24 30"
        style={{ position: "absolute", left: x - 3, top: y - 2, transform: `scale(${press})`, filter: "drop-shadow(0 3px 4px rgba(0,0,0,.35))" }}
      >
        <path d="M2 2 L2 24 L8 18.5 L12 28 L16 26.3 L12 17 L20 17 Z" fill="#111" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </AbsoluteFill>
  );
};

/** A still screenshot inside the browser frame (screenshots are 1920×1080 = 1.5× the CSS size). */
export const Still: React.FC<{ src: string; scroll?: number }> = ({ src, scroll = 0 }) => (
  <Img src={staticFile(src)} style={{ position: "absolute", width: SRC_W, top: -scroll }} />
);

export const Phone: React.FC<{ src: string; height?: number; scroll?: number; style?: React.CSSProperties }> = ({
  src,
  height = 820,
  scroll = 0,
  style,
}) => {
  const w = height * (390 / 844);
  const pad = height * 0.022;
  return (
    <div
      style={{
        width: w + pad * 2,
        height: height + pad * 2,
        borderRadius: height * 0.075,
        background: "#0f0d24",
        padding: pad,
        boxShadow: "0 40px 90px rgba(10,5,40,.5), inset 0 0 0 2px rgba(255,255,255,.12)",
        ...style,
      }}
    >
      <div style={{ width: w, height, borderRadius: height * 0.06, overflow: "hidden", position: "relative", background: "#fff" }}>
        <Img src={staticFile(src)} style={{ position: "absolute", width: w, top: -scroll }} />
        <div
          style={{
            position: "absolute",
            top: height * 0.012,
            left: "50%",
            width: w * 0.3,
            height: height * 0.032,
            marginLeft: -w * 0.15,
            borderRadius: 99,
            background: "#0f0d24",
          }}
        />
      </div>
    </div>
  );
};
