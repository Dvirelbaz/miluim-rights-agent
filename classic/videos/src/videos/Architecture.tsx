import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { Background, Captions, ease, H1, Pop, Soundtrack } from "../components/core";
import { ExplainerBadge, OutroCard, TitleCard } from "../components/explainer";
import { C, ltr, mono, rubik } from "../theme";
import { buildTimeline, Timeline } from "../timeline";

export const architectureTimeline = buildTimeline("architecture", [
  { id: "intro", pre: 0.5, post: 0.8 },
  { id: "browser", post: 0.6 },
  { id: "kb", post: 0.6 },
  { id: "rule", post: 0.8 },
  { id: "privacy", post: 0.6 },
  { id: "worker", post: 0.6 },
  { id: "ai", post: 0.6 },
  { id: "mask", post: 3.5 },
]);

// world coordinates (1920×1080); RTL reading order: browser (right) → worker → AI (left)
const BOX = {
  browser: { x: 1170, y: 150, w: 680, h: 690 },
  worker: { x: 650, y: 290, w: 430, h: 520 },
  ai: { x: 80, y: 290, w: 480, h: 520 },
};
const centre = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

export const Architecture: React.FC = () => {
  const tl = architectureTimeline;
  const S = tl.scenes;
  const introEnd = S.intro.from + S.intro.dur;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background variant="night" />
      <Sequence durationInFrames={S.intro.lines[0].from + 40} layout="none">
        <TitleCard n="ב'" title="איך זה בנוי" subtitle="דפדפן · Worker · Workers AI · פרטיות" chips={[]} chipsAt={0} />
      </Sequence>
      <Sequence from={S.intro.lines[0].from + 30} layout="none">
        <Diagram tl={tl} />
      </Sequence>
      <Sequence from={introEnd} layout="none">
        <ExplainerBadge n="ב'" title="איך זה בנוי" />
      </Sequence>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.1} musicDuck={0.04} />
    </AbsoluteFill>
  );
};

const Diagram: React.FC<{ tl: Timeline }> = ({ tl }) => {
  const local = useCurrentFrame();
  const S = tl.scenes;
  const off = S.intro.lines[0].from + 30;
  const f = local + off; // global frame
  const st = (id: string) => S[id].from;
  const ln = (id: string, i: number) => S[id].lines[i]?.from ?? S[id].from;
  const end = (id: string) => S[id].from + S[id].dur;
  const intro = S.intro.lines[0];

  // camera keyframes
  const b = centre(BOX.browser);
  const w = centre(BOX.worker);
  const a = centre(BOX.ai);
  const cam = [
    { at: off, x: 960, y: 560, s: 0.92 },
    { at: st("browser"), x: 960, y: 560, s: 0.92 },
    { at: st("browser") + 25, x: b.x - 60, y: b.y, s: 1.25 },
    { at: end("kb") - 10, x: b.x - 60, y: b.y, s: 1.25 },
    { at: st("rule") + 15, x: 960, y: 560, s: 0.92 },
    { at: end("rule") - 10, x: 960, y: 560, s: 0.92 },
    { at: st("privacy") + 20, x: b.x - 60, y: b.y, s: 1.25 },
    { at: ln("privacy", 1) - 5, x: b.x - 60, y: b.y, s: 1.25 },
    { at: ln("privacy", 1) + 20, x: 1400, y: 600, s: 1.0 },
    { at: end("privacy") - 10, x: 1400, y: 600, s: 1.0 },
    { at: st("worker") + 20, x: w.x, y: w.y + 50, s: 1.45 },
    { at: end("worker") - 10, x: w.x, y: w.y + 50, s: 1.45 },
    { at: st("ai") + 20, x: a.x + 30, y: a.y + 50, s: 1.45 },
    { at: end("ai") - 10, x: a.x + 30, y: a.y + 50, s: 1.45 },
    { at: st("mask") + 20, x: 960, y: 560, s: 0.92 },
  ];
  const k = (key: "x" | "y" | "s") =>
    interpolate(f, cam.map((c) => c.at), cam.map((c) => c[key]), {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: (t) => t * t * (3 - 2 * t),
    });
  const cx = k("x");
  const cy = k("y");
  const cs = k("s");

  const ruleOn = ease(f, st("rule"), st("rule") + 15) * (1 - ease(f, end("rule") - 15, end("rule")));
  const outroAt = end("mask") - 80;

  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          transformOrigin: "0 0",
          transform: `translate(${960 - cx * cs}px, ${540 - cy * cs}px) scale(${cs})`,
          opacity: (1 - ruleOn * 0.75) * (1 - ease(f, outroAt - 10, outroAt + 5)),
        }}
      >
        <Arrows f={f} from={intro.from + intro.frames * 0.55} mask={ln("mask", 0)} maskEnd={ln("mask", 1)} />
        <Box
          box={BOX.browser}
          at={intro.from + intro.frames * 0.25 - off}
          icon="🖥️"
          title="הדפדפן של המשתמש"
          sub={`רוב העבודה קורית כאן · ${ltr("public/")}`}
          color={C.violet}
        >
          <Chip at={ln("browser", 1) - off} file="app.js" text="מנהל את השיחה והתוכנית" />
          <Chip at={ln("browser", 1) + 70 - off} file="nlu.js" text="מבין תשובות חופשיות בעברית" />
          <Chip at={ln("browser", 1) + 140 - off} file="engine.js" text="מנוע הזכאות: מריץ את החוקים" accent={C.amber} />
          <Chip at={ln("kb", 0) - off} file="kb/rights.js" text={`${ltr(34)} זכויות: תנאים, סכום, שלבים, מקור`} accent={C.teal} />
          <Chip at={ln("kb", 1) - off} file="kb/forms.js" text="כל שדה בטפסי קרן הסיוע" accent={C.teal} />
          <Vault at={ln("privacy", 0) - off} />
        </Box>
        <Box box={BOX.worker} at={intro.from + intro.frames * 0.5 - off} icon="☁️" title="Cloudflare Worker" sub={ltr("src/worker.js")} color={C.cyan}>
          <Endpoint at={ln("worker", 0) + 20 - off} path="/*" text="קבצי האתר" />
          <Endpoint at={ln("worker", 0) + 100 - off} path="/api/ask" text="שאלה חופשית" />
          <Endpoint at={ln("worker", 0) + 145 - off} path="/api/analyze" text="ניתוח מסמך" />
          <Endpoint at={ln("worker", 0) + 190 - off} path="/api/read-service" text="תקופות שירות מתמונה" />
        </Box>
        <Box box={BOX.ai} at={intro.from + intro.frames * 0.78 - off} icon="🤖" title="Workers AI" sub="מודלים חינמיים" color={C.teal}>
          <Model at={ln("ai", 0) + 60 - off} name="Gemma 4 · 26B" tag="ראשון" first />
          <Model at={ln("ai", 0) + 150 - off} name="Mistral Small 3.1" tag="גיבוי" />
          <Model at={ln("ai", 0) + 175 - off} name="Llama 4 Scout" tag="גיבוי" />
          <FreeBadge at={ln("ai", 0) + 215 - off} />
        </Box>
        <NoServer at={ln("privacy", 1) - off} />
        <Quota at={ln("mask", 1) - off} />
      </AbsoluteFill>
      {ruleOn > 0.01 ? <Rule o={ruleOn} start={st("rule") - off} at={ln("rule", 1) - off} /> : null}
      {f >= outroAt ? (
        <Sequence from={outroAt - off} layout="none">
          <OutroCard at={0} text="דפדפן · Worker · Workers AI" />
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};

const Box: React.FC<{
  box: { x: number; y: number; w: number; h: number };
  at: number;
  icon: string;
  title: string;
  sub: React.ReactNode;
  color: string;
  children?: React.ReactNode;
}> = ({ box, at, icon, title, sub, color, children }) => (
  <div style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h }}>
    <Pop delay={at} from={50} style={{ width: "100%", height: "100%" }}>
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 30,
          background: "rgba(255,255,255,.07)",
          border: `2.5px solid ${color}`,
          boxShadow: `0 0 60px ${color}44, inset 0 0 40px ${color}22`,
          padding: 26,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: 14,
          direction: "rtl",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ fontSize: 52 }}>{icon}</div>
          <div>
            <div style={{ fontSize: 36, fontWeight: 800, color: "#fff", whiteSpace: "nowrap" }}>{title}</div>
            <div style={{ fontSize: 22, color: "rgba(255,255,255,.65)", direction: "rtl" }}>{sub}</div>
          </div>
        </div>
        {children}
      </div>
    </Pop>
  </div>
);

const Chip: React.FC<{ at: number; file: string; text: string; accent?: string }> = ({ at, file, text, accent = C.violetSoft }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  return (
    <Pop delay={at} from={20}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          background: "rgba(255,255,255,.1)",
          borderRadius: 16,
          padding: "10px 16px",
          borderInlineStart: `6px solid ${accent}`,
        }}
      >
        <div style={{ fontFamily: mono, fontSize: 24, color: accent, direction: "ltr", fontWeight: 700, minWidth: 160 }}>{file}</div>
        <div style={{ fontSize: 25, color: "#fff" }}>{text}</div>
      </div>
    </Pop>
  );
};

const Vault: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  const pulse = 0.5 + 0.5 * Math.sin((f - at) / 8);
  return (
    <Pop delay={at} from={20}>
      <div
        style={{
          marginTop: 6,
          display: "flex",
          alignItems: "center",
          gap: 16,
          background: "rgba(20,184,166,.18)",
          border: `2px solid ${C.tealLight}`,
          borderRadius: 18,
          padding: "12px 18px",
          boxShadow: `0 0 ${20 + pulse * 25}px rgba(94,234,212,.35)`,
        }}
      >
        <div style={{ fontSize: 40 }}>🔒</div>
        <div>
          <div style={{ fontFamily: mono, fontSize: 24, color: C.tealLight, direction: "ltr", textAlign: "right" }}>localStorage</div>
          <div style={{ fontSize: 25, color: "#fff" }}>הפרופיל, המסמכים והמעקב: רק במכשיר הזה</div>
        </div>
      </div>
    </Pop>
  );
};

const Endpoint: React.FC<{ at: number; path: string; text: string }> = ({ at, path, text }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  return (
    <Pop delay={at} from={16}>
      <div style={{ background: "rgba(8,145,178,.22)", borderRadius: 14, padding: "8px 14px" }}>
        <div style={{ fontFamily: mono, fontSize: 24, color: "#67e8f9", direction: "ltr", textAlign: "right", fontWeight: 700 }}>{path}</div>
        <div style={{ fontSize: 23, color: "#fff" }}>{text}</div>
      </div>
    </Pop>
  );
};

const Model: React.FC<{ at: number; name: string; tag: string; first?: boolean }> = ({ at, name, tag, first }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  return (
    <Pop delay={at} from={16}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: first ? "rgba(20,184,166,.28)" : "rgba(255,255,255,.08)",
          border: first ? `2px solid ${C.tealLight}` : "1.5px solid rgba(255,255,255,.15)",
          borderRadius: 14,
          padding: "12px 16px",
        }}
      >
        <div style={{ fontSize: 22, color: first ? C.tealLight : "rgba(255,255,255,.7)", fontWeight: 700 }}>{tag}</div>
        <div style={{ fontFamily: mono, fontSize: 25, color: "#fff", direction: "ltr", fontWeight: 700 }}>{name}</div>
      </div>
    </Pop>
  );
};

const FreeBadge: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  return (
    <Pop delay={at}>
      <div style={{ alignSelf: "flex-start", marginTop: 8, background: C.amber, color: "#1f1300", fontWeight: 800, fontSize: 26, borderRadius: 999, padding: "8px 20px", display: "inline-block" }}>
        Free plan · בלי תשלום
      </div>
    </Pop>
  );
};

const NoServer: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  const items = ["שרת נתונים", "חשבון משתמש", "מספר זהות"];
  return (
    <div style={{ position: "absolute", left: 1175, top: 862, display: "flex", gap: 14, direction: "rtl" }}>
      {items.map((t, i) => (
        <Pop key={t} delay={at + i * 22}>
          <div style={{ background: "rgba(248,113,113,.2)", border: `2px solid ${C.red}`, color: "#fff", borderRadius: 999, padding: "8px 18px", fontSize: 26, fontWeight: 700 }}>
            ✗ <span style={{ textDecoration: "line-through", textDecorationColor: C.red }}>{t}</span>
          </div>
        </Pop>
      ))}
    </div>
  );
};

const Quota: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  if (f < at - 2) return null;
  const n = Math.round(ease(f, at, at + 40, 0, 20));
  return (
    <div style={{ position: "absolute", left: 120, top: 840 }}>
      <Pop delay={at}>
        <div style={{ background: C.amber, color: "#1f1300", borderRadius: 999, padding: "10px 26px", fontSize: 32, fontWeight: 800 }}>
          {ltr(n)} שאלות ביום לכל דפדפן
        </div>
      </Pop>
    </div>
  );
};

// Dashed arrows, plus a "packet" that travels and gets its ID number masked.
const Arrows: React.FC<{ f: number; from: number; mask: number; maskEnd: number }> = ({ f, from, mask, maskEnd }) => {
  const o = ease(f, from, from + 20);
  const dash = -(f * 1.6) % 40;
  const y1 = 470;
  const y2 = 560;
  const x = (p: number, x0: number, x1: number) => x0 + (x1 - x0) * p;
  const p = ease(f, mask + 20, maskEnd - 30);
  // packet path: browser (1170) → worker (865) → AI (560)
  const px = p < 0.5 ? x(p * 2, 1190, 865) : x((p - 0.5) * 2, 865, 560);
  const masked = p > 0.08;
  return (
    <>
      <svg width={1920} height={1080} style={{ position: "absolute", opacity: o }}>
        <defs>
          <marker id="ah" markerWidth="12" markerHeight="12" refX="9" refY="6" orient="auto">
            <path d="M0,0 L12,6 L0,12 z" fill="#fff" />
          </marker>
        </defs>
        {[
          [1160, 1090, y1],
          [640, 570, y1],
          [1090, 1160, y2],
          [570, 640, y2],
        ].map(([a, b2, y], i) => (
          <line key={i} x1={a} y1={y} x2={b2} y2={y} stroke="#fff" strokeOpacity={0.75} strokeWidth={4} strokeDasharray="14 12" strokeDashoffset={dash} markerEnd="url(#ah)" />
        ))}
      </svg>
      {f >= mask + 18 && f < maskEnd ? (
        <div
          style={{
            position: "absolute",
            left: px - 150,
            top: 150,
            width: 300,
            background: "#fff",
            color: C.ink,
            borderRadius: 16,
            padding: "10px 14px",
            fontSize: 24,
            boxShadow: "0 16px 40px rgba(0,0,0,.35)",
            direction: "rtl",
            fontWeight: 600,
          }}
        >
          <div style={{ fontSize: 18, color: C.muted }}>נשלח לניתוח</div>
          ת"ז:{" "}
          {masked ? (
            <span style={{ background: "#111", color: "#111", borderRadius: 4 }}>{ltr("000000000")}</span>
          ) : (
            <span style={{ fontFamily: mono }}>{ltr("012345678")}</span>
          )}
          <div style={{ fontSize: 18, color: C.teal }}>{masked ? "✓ הוסתר בדפדפן" : ""}</div>
        </div>
      ) : null}
    </>
  );
};

const Rule: React.FC<{ o: number; start: number; at: number }> = ({ o, start, at }) => (
  <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: o, gap: 40 }}>
    <H1 size={78}>מי מחליט מי זכאי?</H1>
    <div style={{ display: "flex", gap: 50, direction: "rtl" }}>
      <Pop delay={start + 10}>
        <div style={{ width: 560, borderRadius: 30, background: C.amber, color: "#1f1300", padding: 36, textAlign: "center", boxShadow: "0 30px 70px rgba(0,0,0,.35)" }}>
          <div style={{ fontSize: 90 }}>⚖️</div>
          <div style={{ fontFamily: mono, fontSize: 34, fontWeight: 700, direction: "ltr" }}>engine.js</div>
          <div style={{ fontSize: 46, fontWeight: 800 }}>קובע, לפי חוקים קבועים</div>
        </div>
      </Pop>
      <Pop delay={at}>
        <div style={{ width: 560, borderRadius: 30, background: "rgba(255,255,255,.95)", color: C.ink, padding: 36, textAlign: "center", boxShadow: "0 30px 70px rgba(0,0,0,.35)" }}>
          <div style={{ fontSize: 90 }}>💬</div>
          <div style={{ fontFamily: mono, fontSize: 34, fontWeight: 700, direction: "ltr", color: C.teal }}>Workers AI</div>
          <div style={{ fontSize: 46, fontWeight: 800 }}>רק מסביר</div>
        </div>
      </Pop>
    </div>
  </AbsoluteFill>
);
