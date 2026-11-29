import React from "react";
import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  random,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { C, display, rubik } from "../theme";
import { allLines, LineT, Timeline } from "../timeline";

// ───────── motion helpers ─────────
export const useSpring = (delay = 0, config = { damping: 14, stiffness: 120, mass: 0.8 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config });
};

export const fadeInOut = (frame: number, dur: number, inF = 12, outF = 12) =>
  interpolate(frame, [0, inF, dur - outF, dur], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

export const ease = (frame: number, from: number, to: number, a = 0, b = 1) =>
  interpolate(frame, [from, to], [a, b], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.33, 1, 0.68, 1),
  });

/** Pops children in (scale + fade + rise) at `delay` frames. */
export const Pop: React.FC<{ delay?: number; children: React.ReactNode; style?: React.CSSProperties; from?: number }> = ({
  delay = 0,
  children,
  style,
  from = 40,
}) => {
  const s = useSpring(delay);
  return (
    <div style={{ opacity: Math.min(1, s * 1.4), transform: `translateY(${(1 - s) * from}px) scale(${0.85 + 0.15 * s})`, ...style }}>
      {children}
    </div>
  );
};

// ───────── background: espresso gradient with drifting caramel glows ─────────
export const Background: React.FC<{ variant?: "brand" | "night" | "light" }> = ({ variant = "brand" }) => {
  const frame = useCurrentFrame();
  const base =
    variant === "light"
      ? `linear-gradient(135deg, ${C.cream} 0%, #fbf3e8 45%, ${C.creamDeep} 100%)`
      : variant === "night"
        ? `linear-gradient(135deg, #150d07 0%, #24150c 55%, #3a2214 100%)`
        : `linear-gradient(125deg, ${C.espresso} 0%, ${C.coffee} 50%, ${C.mocha} 100%)`;
  const blobs = [
    { c: C.caramelLight, x: 0.1, y: 0.18, r: 620, sp: 0.004 },
    { c: C.caramel, x: 0.86, y: 0.86, r: 540, sp: 0.005 },
    { c: C.honey, x: 0.82, y: 0.1, r: 480, sp: 0.003 },
    { c: "#a0623a", x: 0.3, y: 0.95, r: 520, sp: 0.006 },
  ];
  const op = variant === "light" ? 0.2 : 0.26;
  return (
    <AbsoluteFill style={{ background: base, overflow: "hidden" }}>
      {blobs.map((b, i) => {
        const x = b.x * 1920 + Math.sin(frame * b.sp * 2 + i) * 120;
        const y = b.y * 1080 + Math.cos(frame * b.sp * 2.4 + i * 2) * 90;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x - b.r,
              top: y - b.r,
              width: b.r * 2,
              height: b.r * 2,
              borderRadius: "50%",
              background: `radial-gradient(circle, ${b.c} 0%, transparent 65%)`,
              opacity: op,
            }}
          />
        );
      })}
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${variant === "light" ? "rgba(107,66,38,0.10)" : "rgba(255,236,210,0.07)"} 1.6px, transparent 1.6px)`,
          backgroundSize: "34px 34px",
          backgroundPosition: `${frame * 0.15}px ${frame * 0.3}px`,
        }}
      />
      <Sparkles light={variant === "light"} />
    </AbsoluteFill>
  );
};

const Sparkles: React.FC<{ light: boolean }> = ({ light }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      {new Array(22).fill(0).map((_, i) => {
        const x = random(`sx-${i}`) * 1920;
        const speed = 0.25 + random(`ss-${i}`) * 0.6;
        const y = (random(`sy-${i}`) * 1200 - frame * speed + 1200 * 4) % 1200 - 60;
        const size = 3 + random(`sr-${i}`) * 5;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(frame / (20 + random(`st-${i}`) * 30) + i));
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: "50%",
              background: light ? C.caramel : C.tag,
              opacity: (light ? 0.35 : 0.28) * tw,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};

// ───────── the product logo: the dog tag (דיסקית) on its chain, as on the site ─────────
// `draw` draws the three engraved lines; `swing` (degrees) lets it sway on the chain.
export const Logo: React.FC<{ size?: number; draw?: number; swing?: number }> = ({ size = 160, draw = 1, swing = 0 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{ filter: "drop-shadow(0 18px 30px rgba(20,8,0,.45))", overflow: "visible" }}>
    <g transform={`rotate(${swing} 32 3)`}>
      <path d="M32 3c-6 0-10 3-11 8" stroke="#fff" strokeOpacity=".8" strokeWidth="2" fill="none" strokeDasharray="2 3" strokeLinecap="round" />
      <g transform="rotate(-8 32 33)">
        <rect x="17" y="9" width="30" height="48" rx="12" fill={C.tag} />
        <rect x="17" y="9" width="30" height="48" rx="12" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="1.2" />
        <circle cx="32" cy="17" r="3.2" fill={C.espresso} />
        {[
          [24, 29, 16],
          [24, 36.5, 16],
          [24, 44, 10],
        ].map(([x, y, len], i) => {
          const part = Math.min(1, Math.max(0, draw * 3 - i));
          return <path key={i} d={`M${x} ${y}h${len * part}`} stroke={C.caramel} strokeWidth="3.4" strokeLinecap="round" opacity={part > 0 ? 1 : 0} />;
        })}
      </g>
    </g>
  </svg>
);

// ───────── text bits ─────────
export const H1: React.FC<{ children: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties }> = ({
  children,
  size = 96,
  color = C.white,
  style,
}) => (
  <div
    style={{
      fontFamily: display,
      fontWeight: 400,
      fontSize: size,
      lineHeight: 1.12,
      color,
      direction: "rtl",
      textAlign: "center",
      textShadow: color === C.white ? "0 6px 30px rgba(20,8,0,.4)" : undefined,
      ...style,
    }}
  >
    {children}
  </div>
);

export const Pill: React.FC<{
  children: React.ReactNode;
  bg?: string;
  color?: string;
  size?: number;
  style?: React.CSSProperties;
}> = ({ children, bg = "rgba(255,255,255,.16)", color = C.white, size = 34, style }) => (
  <div
    style={{
      fontFamily: rubik,
      fontWeight: 700,
      fontSize: size,
      color,
      background: bg,
      borderRadius: 999,
      padding: `${size * 0.32}px ${size * 0.75}px`,
      direction: "rtl",
      display: "inline-flex",
      alignItems: "center",
      gap: size * 0.35,
      whiteSpace: "nowrap",
      border: "1.5px solid rgba(255,255,255,.22)",
      backdropFilter: "blur(6px)",
      boxShadow: "0 10px 30px rgba(20,8,0,.2)",
      ...style,
    }}
  >
    {children}
  </div>
);

export const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; dark?: boolean }> = ({
  children,
  style,
  dark,
}) => (
  <div
    style={{
      background: dark ? "rgba(46,26,15,.78)" : "rgba(255,255,255,.96)",
      color: dark ? C.white : C.ink,
      borderRadius: 28,
      padding: 36,
      boxShadow: "0 30px 80px rgba(20,8,0,.3)",
      border: dark ? "1.5px solid rgba(255,255,255,.14)" : "1px solid rgba(255,255,255,.6)",
      fontFamily: rubik,
      direction: "rtl",
      ...style,
    }}
  >
    {children}
  </div>
);

/** A small label above a title, like the site's kicker. */
export const Kicker: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = C.caramelLight }) => (
  <div style={{ fontFamily: rubik, fontWeight: 700, fontSize: 34, color, letterSpacing: ".04em", direction: "rtl" }}>
    {children}
  </div>
);

// ───────── narration: voice clips, music with ducking, captions ─────────
export const Soundtrack: React.FC<{ tl: Timeline; music?: number; musicDuck?: number }> = ({
  tl,
  music = 0.16,
  musicDuck = 0.06,
}) => {
  const lines = allLines(tl);
  const fadeOut = 3 * 30;
  const musicVolume = (f: number) => {
    // duck under speech, ramping over ~0.4s
    let near = 0;
    for (const l of lines) {
      const d = f < l.from ? l.from - f : f > l.from + l.frames ? f - (l.from + l.frames) : 0;
      near = Math.max(near, interpolate(d, [0, 12], [1, 0], { extrapolateRight: "clamp" }));
    }
    const base = music - (music - musicDuck) * near;
    const fade = interpolate(f, [0, 20, tl.total - fadeOut, tl.total], [0, 1, 1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    return base * fade;
  };
  return (
    <>
      {music > 0 ? <Audio src={staticFile("audio/music.mp3")} volume={musicVolume} /> : null}
      {lines.map((l) => (
        <Sequence key={l.file} from={l.from} durationInFrames={l.frames + 2} layout="none">
          <Audio src={staticFile(l.file)} volume={1} />
        </Sequence>
      ))}
    </>
  );
};

export const Captions: React.FC<{ tl: Timeline; bottom?: number }> = ({ tl, bottom = 54 }) => (
  <>
    {allLines(tl).map((l) => (
      <Sequence key={l.file} from={l.from - 3} durationInFrames={l.frames + 9} layout="none">
        <CaptionLine line={l} bottom={bottom} />
      </Sequence>
    ))}
  </>
);

const CaptionLine: React.FC<{ line: LineT; bottom: number }> = ({ line, bottom }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = line.frames + 9;
  const op = interpolate(frame, [0, 5, dur - 5, dur], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const t = (frame - 3) / fps;
  const words = line.words;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", pointerEvents: "none" }}>
      <div
        style={{
          marginBottom: bottom,
          maxWidth: 1500,
          opacity: op,
          transform: `translateY(${(1 - op) * 10}px)`,
          background: "rgba(36,20,11,.82)",
          borderRadius: 22,
          padding: "16px 34px 18px",
          fontFamily: rubik,
          fontWeight: 500,
          fontSize: 42,
          lineHeight: 1.35,
          color: "#fff",
          direction: "rtl",
          textAlign: "center",
          boxShadow: "0 12px 40px rgba(0,0,0,.25)",
          border: "1px solid rgba(255,255,255,.12)",
        }}
      >
        {words.length ? (
          <HighlightedWords text={line.cap} words={words} t={t} />
        ) : (
          isolateLatin(line.cap)
        )}
      </div>
    </AbsoluteFill>
  );
};

// English names, commands and paths inside a Hebrew caption keep their own order.
const isolateLatin = (s: string) =>
  s.replace(/[A-Za-z](?:[\w./-]*[A-Za-z0-9])?(?:\s+[A-Za-z0-9](?:[\w./-]*[A-Za-z0-9])?)*/g, (m) => `⁦${m}⁩`);

// Highlights the word being spoken. Words in `text` are matched in order to the TTS word list.
const HighlightedWords: React.FC<{ text: string; words: { w: string; s: number; e: number }[]; t: number }> = ({
  text,
  words,
  t,
}) => {
  const tokens = text.split(/(\s+)/);
  let wi = 0;
  return (
    <>
      {tokens.map((tok, i) => {
        if (/^\s+$/.test(tok) || !tok) return <React.Fragment key={i}>{tok}</React.Fragment>;
        const bare = tok.replace(/[.,:?!"'()]/g, "");
        let timing: { s: number; e: number } | undefined;
        for (let k = wi; k < words.length; k++) {
          if (words[k].w === bare || bare.includes(words[k].w)) {
            timing = words[k];
            wi = k + 1;
            break;
          }
        }
        const active = timing ? t >= timing.s - 0.05 : false;
        const current = timing ? t >= timing.s - 0.05 && t < timing.e + 0.12 : false;
        return (
          <span
            key={i}
            style={{
              color: current ? C.honey : active ? "#fff" : "rgba(255,255,255,.62)",
            }}
          >
            {tok}
          </span>
        );
      })}
    </>
  );
};
