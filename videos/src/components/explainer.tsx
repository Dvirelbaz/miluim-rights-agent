import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, rubik } from "../theme";
import { ease, H1, Kicker, Logo, Pop } from "./core";

/** Title for the top-right corner of every explainer. */
export const ExplainerBadge: React.FC<{ n: string; title: string }> = ({ n, title }) => (
  <div style={{ position: "absolute", top: 34, right: 48, display: "flex", alignItems: "center", gap: 16, direction: "rtl" }}>
    <Logo size={58} />
    <div style={{ fontFamily: rubik, color: "#fff", direction: "rtl" }}>
      <div style={{ fontSize: 20, opacity: 0.75, fontWeight: 500 }}>זכויות במילואים · הסבר {n}</div>
      <div style={{ fontSize: 30, fontWeight: 800 }}>{title}</div>
    </div>
  </div>
);

export type Item = { text: React.ReactNode; at: number; doneAt?: number; icon?: string; sub?: React.ReactNode };

/** A list on the right that reveals items and ticks them off. */
export const StepList: React.FC<{
  title?: React.ReactNode;
  items: Item[];
  width?: number;
  style?: React.CSSProperties;
  size?: number;
}> = ({ title, items, width = 560, style, size = 34 }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ width, display: "flex", flexDirection: "column", gap: 14, direction: "rtl", fontFamily: rubik, ...style }}>
      {title ? <Kicker>{title}</Kicker> : null}
      {items.map((it, i) => {
        if (f < it.at - 2) return null;
        const done = it.doneAt !== undefined && f >= it.doneAt;
        const active = !done && (i === items.length - 1 || f < (items[i + 1]?.at ?? Infinity) || it.doneAt !== undefined);
        const tick = it.doneAt !== undefined ? ease(f, it.doneAt, it.doneAt + 8) : 0;
        return (
          <Pop key={i} delay={it.at} from={20}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                background: done ? "rgba(20,184,166,.22)" : active ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.1)",
                border: `1.5px solid ${done ? "rgba(94,234,212,.6)" : "rgba(255,255,255,.18)"}`,
                borderRadius: 18,
                padding: "14px 20px",
                color: "#fff",
              }}
            >
              <div
                style={{
                  width: size * 1.25,
                  height: size * 1.25,
                  flex: "none",
                  borderRadius: "50%",
                  background: done ? C.teal : "rgba(255,255,255,.2)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: size * 0.72,
                  fontWeight: 800,
                  transform: `scale(${1 + Math.sin(tick * Math.PI) * 0.25})`,
                }}
              >
                {done ? "✓" : it.icon ?? i + 1}
              </div>
              <div>
                <div style={{ fontSize: size, fontWeight: 700, lineHeight: 1.2 }}>{it.text}</div>
                {it.sub ? <div style={{ fontSize: size * 0.68, opacity: 0.8, marginTop: 4 }}>{it.sub}</div> : null}
              </div>
            </div>
          </Pop>
        );
      })}
    </div>
  );
};

/** Opening card: number, title and the chapter list. */
export const TitleCard: React.FC<{ n: string; title: string; subtitle: string; chips: string[]; chipsAt: number }> = ({
  n,
  title,
  subtitle,
  chips,
  chipsAt,
}) => {
  const f = useCurrentFrame();
  const draw = ease(f, 6, 26);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 26 }}>
      <Pop delay={0}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <Logo size={110} draw={draw} />
          <div style={{ fontFamily: rubik, fontSize: 36, color: "rgba(255,255,255,.8)", fontWeight: 700 }}>הסבר {n}</div>
        </div>
      </Pop>
      <Pop delay={6}>
        <H1 size={118}>{title}</H1>
      </Pop>
      <Pop delay={12}>
        <div style={{ fontFamily: rubik, fontSize: 42, color: C.amberLight, fontWeight: 600, direction: "rtl" }}>{subtitle}</div>
      </Pop>
      <div style={{ display: "flex", gap: 22, marginTop: 30, direction: "rtl" }}>
        {chips.map((c, i) => (
          <Pop key={c} delay={chipsAt + i * 9}>
            <div
              style={{
                fontFamily: rubik,
                fontSize: 36,
                fontWeight: 700,
                color: "#fff",
                background: "rgba(255,255,255,.14)",
                border: "1.5px solid rgba(255,255,255,.25)",
                borderRadius: 22,
                padding: "16px 28px",
                display: "flex",
                gap: 14,
                alignItems: "center",
              }}
            >
              <span
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: "50%",
                  background: [C.teal, C.violet, C.amber, C.cyan][i % 4],
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 26,
                }}
              >
                {i + 1}
              </span>
              {c}
            </div>
          </Pop>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** Short closing card for the explainers. */
export const OutroCard: React.FC<{ at: number; text: string }> = ({ at, text }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [at, at + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 20, opacity: o }}>
      <Logo size={150} draw={ease(f, at + 4, at + 22)} />
      <H1 size={90}>{text}</H1>
    </AbsoluteFill>
  );
};
