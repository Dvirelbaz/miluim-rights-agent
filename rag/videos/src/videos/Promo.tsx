import React from "react";
import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Background, Captions, Card, ease, H1, Kicker, Logo, Pill, Pop, Soundtrack, useSpring } from "../components/core";
import { BrowserFrame, Cursor, Focus, Footage, footageToFrame, Phone, Segment, Still } from "../components/media";
import { Scene, segmentsFor } from "../components/scene";
import { C, display, ltr, rubik, SITE_URL } from "../theme";
import { buildTimeline, lineAt, SceneT } from "../timeline";
import quickEv from "../../public/footage/quick/events.json";
import planEv from "../../public/footage/plan/events.json";
import printEv from "../../public/footage/print/events.json";
import askEv from "../../public/footage/ask/events.json";
import docEv from "../../public/footage/doc/events.json";

export const promoTimeline = buildTimeline("promo", [
  { id: "hook", pre: 0.6, post: 0.5 },
  { id: "intro", post: 0.8 },
  { id: "quick", pre: 0.6, post: 1.2 },
  { id: "plan", pre: 0.5, post: 0.8 },
  { id: "doc", pre: 0.5, post: 1.0 },
  { id: "ask", pre: 0.4, post: 1.4 },
  { id: "inside", pre: 0.5, post: 0.8 },
  { id: "privacy", post: 0.8 },
  { id: "cta", post: 4.8 },
]);

type Ev = { duration: number; events: { t: number; type: string; label?: string }[] };
const evT = (ev: Ev, type: string, label?: string, fallback = 0) =>
  ev.events.find((e) => e.type === type && (!label || e.label === label))?.t ?? fallback;

export const Promo: React.FC = () => {
  const tl = promoTimeline;
  const S = tl.scenes;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background />
      <Scene s={S.hook}>{(s) => <Hook s={s} />}</Scene>
      <Scene s={S.intro}>{(s) => <Intro s={s} />}</Scene>
      <Scene s={S.quick}>{(s) => <Quick s={s} />}</Scene>
      <Scene s={S.plan}>{(s) => <Plan s={s} />}</Scene>
      <Scene s={S.doc}>{(s) => <Doc s={s} />}</Scene>
      <Scene s={S.ask}>{(s) => <Ask s={s} />}</Scene>
      <Scene s={S.inside}>{(s) => <Inside s={s} />}</Scene>
      <Scene s={S.privacy}>{(s) => <Privacy s={s} />}</Scene>
      <Scene s={S.cta} fadeOut={20}>{(s) => <Cta s={s} />}</Scene>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.2} musicDuck={0.07} />
    </AbsoluteFill>
  );
};

// ───────── shared bits ─────────
const Callout: React.FC<{ at: number; until?: number; children: React.ReactNode; style?: React.CSSProperties; color?: string; size?: number }> = ({
  at,
  until = Infinity,
  children,
  style,
  color = C.caramel,
  size = 40,
}) => {
  const f = useCurrentFrame();
  if (f < at - 2 || f > until) return null;
  return (
    <Pop delay={at} style={{ position: "absolute", ...style }}>
      <Pill size={size} bg={color} style={{ border: "none", boxShadow: "0 18px 40px rgba(20,8,0,.35)" }}>
        {children}
      </Pill>
    </Pop>
  );
};

/** "⏩ ×4" while a part of the footage plays fast. */
const SpeedTag: React.FC<{ seg: Segment[]; style?: React.CSSProperties }> = ({ seg, style }) => {
  const f = useCurrentFrame();
  const cur = seg.find((g) => f >= g.at && f < g.at + g.len);
  if (!cur) return null;
  const rate = ((cur.to - cur.from) * 30) / cur.len;
  if (rate < 1.8) return null;
  return (
    <div style={{ position: "absolute", ...style }}>
      <Pill size={28} bg="rgba(46,26,15,.82)">⏩ ×{ltr(Math.round(rate))}</Pill>
    </div>
  );
};

/** The browser frame at the usual spot (centre-left), popping in. */
const Browser: React.FC<{ children: React.ReactNode; zoom?: Focus[]; width?: number; left?: number; top?: number; url?: string }> = ({
  children,
  zoom,
  width = 1400,
  left = 110,
  top = 40,
  url,
}) => (
  <div style={{ position: "absolute", left, top }}>
    <Pop delay={0} from={80}>
      <BrowserFrame width={width} zoom={zoom} url={url}>
        {children}
      </BrowserFrame>
    </Pop>
  </div>
);

// ───────── 1. hook ─────────
const RIGHTS = [
  "מענק משפחה מוגדל", "שובר נופש", "החזר בייביסיטר", "נקודות זיכוי במס", "תגמול מיוחד",
  "כרטיס Fighter", "מענק הוצאות אישיות", "החזר טיפול רגשי", "מענק כלכלת הבית", "הגנה מפני פיטורים",
];

const Hook: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const away = ease(f, l1 - 8, l1 + 10);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: 1 - away, transform: `scale(${1 + away * 0.15})`, filter: `blur(${away * 8}px)` }}>
        <Pop delay={lineAt(s, 0)}>
          <H1 size={150}>עשיתם מילואים?</H1>
        </Pop>
        {RIGHTS.map((b, i) => {
          const row = Math.floor(i / 2);
          const x = 960 + (i % 5 - 2) * 370 + (row % 2) * 60;
          const y = i < 5 ? 150 + (i % 2) * 90 : 760 + (i % 2) * 90;
          const drift = Math.sin((f + i * 17) / 30) * 10;
          return (
            <Pop key={b} delay={30 + i * 6} style={{ position: "absolute", left: x, top: y + drift, transform: "translate(-50%,-50%)" }}>
              <Pill size={32} bg={i % 3 === 0 ? "rgba(207,116,54,.92)" : i % 3 === 1 ? "rgba(255,240,220,.16)" : "rgba(79,138,74,.9)"}>
                <span>✓</span>
                {b}
              </Pill>
            </Pop>
          );
        })}
      </AbsoluteFill>
      {f >= l1 - 4 ? (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 60 }}>
          <Pop delay={l1}>
            <H1 size={110}>אז מאיפה מתחילים? 🤔</H1>
          </Pop>
          <div style={{ display: "flex", gap: 40 }}>
            {[
              ["🎁", "מה מגיע לי?"],
              ["📝", "מה להגיש?"],
              ["⏰", "עד מתי?"],
            ].map(([icon, t], i) => (
              <Pop key={t} delay={l1 + 26 + i * 18}>
                <Card style={{ width: 400, textAlign: "center", padding: "34px 20px", transform: `rotate(${(i - 1) * 3}deg)` }}>
                  <div style={{ fontSize: 90 }}>{icon}</div>
                  <div style={{ fontFamily: display, fontSize: 60, color: C.brand }}>{t}</div>
                </Card>
              </Pop>
            ))}
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// ───────── 2. intro: the dog tag, then the site ─────────
const Intro: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const sp = useSpring(2, { damping: 9, stiffness: 90, mass: 0.9 });
  const swing = Math.sin(f / 9) * 14 * Math.exp(-f / 45);
  const l1 = lineAt(s, 1);
  const toSite = ease(f, l1 - 10, l1 + 14);
  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          gap: 18,
          transform: `translateX(${toSite * 560}px) scale(${1 - toSite * 0.32})`,
        }}
      >
        <div style={{ transform: `translateY(${(1 - sp) * -300}px)` }}>
          <Logo size={270} draw={ease(f, 14, 40)} swing={swing} />
        </div>
        <Pop delay={10}>
          <H1 size={190}>דיסקית</H1>
        </Pop>
        <Pop delay={20}>
          <div style={{ fontSize: 52, color: C.tag, fontWeight: 500 }}>הזכויות שלך במילואים, בשיחה אחת</div>
        </Pop>
        <div style={{ display: "flex", gap: 22, marginTop: 30, opacity: 1 - toSite }}>
          {["💬 בעברית", "🤖 בינה מלאכותית", "🎁 בחינם"].map((t, i) => (
            <Pop key={t} delay={34 + i * 7}>
              <Pill size={36}>{t}</Pill>
            </Pop>
          ))}
        </div>
      </AbsoluteFill>
      {f >= l1 - 12 ? (
        <div style={{ position: "absolute", left: 70, top: 150, opacity: Math.min(1, toSite * 1.3), transform: `translateY(${(1 - toSite) * 120}px) rotate(${(1 - toSite) * -3}deg)` }}>
          <BrowserFrame width={1180} zoom={[{ at: 0, x: 640, y: 360, scale: 1 }]}>
            <Still src="stills/home.png" />
          </BrowserFrame>
          <div style={{ position: "absolute", right: -330, top: 120, display: "flex", flexDirection: "column", gap: 24, alignItems: "flex-start" }}>
            <Pop delay={l1 + 26}>
              <Pill size={36} bg={C.green}>📚 רק ממקורות רשמיים</Pill>
            </Pop>
            <Pop delay={l1 + 70}>
              <Pill size={36} bg={C.caramel}>📋 תכנית עבודה אישית</Pill>
            </Pop>
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// ───────── 3. the quick check (real footage) ─────────
const Quick: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const l3 = lineAt(s, 3);
  const q1 = evT(quickEv, "question", undefined, 4.2);
  const q2 = quickEv.events.filter((e) => e.type === "question")[1]?.t ?? 8;
  const back = evT(quickEv, "click", "חזרה לשאלה הקודמת", 13.3);
  const q4 = quickEv.events.filter((e) => e.type === "question")[3]?.t ?? 17.8;
  const summary = evT(quickEv, "summary", undefined, 38);
  const seg = segmentsFor([
    [0.6, 0],
    [q1 - 0.1, l1 - 4],
    [q2, l2],
    [q4, l3],
    [summary + 0.3, l3 + 80],
    [quickEv.duration - 0.1, s.dur],
  ]);
  const ff = (t: number) => footageToFrame(t, seg) ?? 0;
  const typing = evT(quickEv, "type", undefined, 4.6);
  const zoom: Focus[] = [
    { at: 0, x: 640, y: 360, scale: 1 },
    { at: ff(typing) - 10, x: 640, y: 360, scale: 1 },
    { at: ff(typing) + 6, x: 760, y: 610, scale: 1.65 },
    { at: ff(q2) - 6, x: 760, y: 610, scale: 1.65 },
    { at: ff(q2) + 10, x: 640, y: 360, scale: 1 },
    { at: ff(back) - 22, x: 640, y: 360, scale: 1 },
    { at: ff(back) - 6, x: 560, y: 470, scale: 1.5 },
    { at: ff(back) + 50, x: 560, y: 470, scale: 1.5 },
    { at: ff(back) + 66, x: 640, y: 360, scale: 1 },
    { at: ff(summary) + 4, x: 640, y: 360, scale: 1 },
    { at: ff(summary) + 26, x: 880, y: 470, scale: 1.4 },
    { at: s.dur, x: 880, y: 470, scale: 1.4 },
  ];
  return (
    <AbsoluteFill>
      <Browser zoom={zoom}>
        <Footage src="footage/quick.mp4" segments={seg} />
        <Cursor events={quickEv.events} segments={seg} />
      </Browser>
      <SpeedTag seg={seg} style={{ top: 110, left: 140 }} />
      <Pop delay={8} style={{ position: "absolute", top: 64, right: 40 }}>
        <Pill size={34} bg="rgba(46,26,15,.75)">⏱️ {ltr(10)} שאלות · אחת בכל פעם</Pill>
      </Pop>
      <Callout at={ff(typing)} until={l2 - 4} style={{ top: 160, right: 40 }}>✍️ כותבים במילים שלכם</Callout>
      <Callout at={l2 + 6} until={ff(back) - 4} style={{ top: 160, right: 40 }} color={C.brand}>👆 או לוחצים על תשובה</Callout>
      <Callout at={ff(back) - 2} until={l3 - 4} style={{ top: 160, right: 40 }} color={C.green}>↩️ חזרה לשאלה הקודמת</Callout>
      <Callout at={ff(summary) + 20} style={{ top: 160, right: 40 }} color={C.caramel}>💰 כ-{ltr("24,123")} ₪ עוד בדרך</Callout>
    </AbsoluteFill>
  );
};

// ───────── 4. the work plan + PDF (real footage) ─────────
const Plan: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const l3 = lineAt(s, 3);
  const open = evT(planEv, "plan-open", undefined, 1.3);
  const doing = evT(planEv, "click", "doing", 4.6);
  const auto = evT(planEv, "auto", undefined, 13.5);
  // l0: the plan opens · l1: a still of its top, panned · l2: "בתהליך" + scrolling to what arrives by itself
  const seg = segmentsFor([
    [0.3, 0],
    [open + 2.4, l1],
  ]);
  const seg2 = segmentsFor([
    [doing - 0.9, 0],
    [auto + 3.0, l3 - 6 - l2],
  ]);
  const ff2 = (t: number) => footageToFrame(t, seg2) ?? 0;
  const zoomStill: Focus[] = [
    { at: 0, x: 640, y: 300, scale: 1.0 },
    { at: 16, x: 800, y: 315, scale: 1.55 },
    { at: 60, x: 820, y: 330, scale: 1.55 },
    { at: 80, x: 830, y: 355, scale: 1.55 },
    { at: 112, x: 780, y: 430, scale: 1.45 },
    { at: 150, x: 780, y: 430, scale: 1.45 },
  ];
  const zoomFoot: Focus[] = [
    { at: -40, x: 640, y: 360, scale: 1 },
    { at: ff2(doing) - 12, x: 640, y: 360, scale: 1 },
    { at: ff2(doing) - 2, x: 420, y: 280, scale: 1.6 },
    { at: ff2(doing) + 26, x: 420, y: 280, scale: 1.6 },
    { at: ff2(doing) + 42, x: 640, y: 360, scale: 1 },
    { at: ff2(auto) + 10, x: 640, y: 360, scale: 1 },
    { at: ff2(auto) + 30, x: 800, y: 330, scale: 1.3 },
    { at: 999, x: 800, y: 330, scale: 1.3 },
  ];
  const printIn = ease(f, l3 - 10, l3 + 10);
  const pseg = segmentsFor([
    [0.6, 0],
    [printEv.duration - 0.2, s.dur - l3],
  ]);
  return (
    <AbsoluteFill>
      <div style={{ opacity: 1 - printIn, transform: `scale(${1 - printIn * 0.08})` }}>
        <Browser zoom={f < l1 ? [{ at: 0, x: 640, y: 360, scale: 1 }] : f < l2 ? zoomStill.map((z) => ({ ...z, at: z.at + l1 })) : zoomFoot.map((z) => ({ ...z, at: z.at + l2 }))}>
          <Footage src="footage/plan.mp4" segments={seg} />
          <Cursor events={planEv.events} segments={seg} />
          <Sequence from={l1} durationInFrames={l2 - l1} layout="none">
            <Still src="stills/plan-top.png" />
          </Sequence>
          <Sequence from={l2} layout="none">
            <Footage src="footage/plan.mp4" segments={seg2} />
            <Cursor events={planEv.events} segments={seg2} />
          </Sequence>
        </Browser>
      </div>
      {f < l2 ? null : <SpeedTag seg={seg2.map((g) => ({ ...g, at: g.at + l2 }))} style={{ top: 110, left: 140 }} />}
      <div style={{ opacity: 1 - printIn }}><Pop delay={lineAt(s, 0) + 4} style={{ position: "absolute", top: 64, right: 40 }}>
        <Pill size={34} bg="rgba(46,26,15,.75)">📋 תכנית העבודה שלי</Pill>
      </Pop></div>
      <div style={{ position: "absolute", top: 160, right: 40, display: "flex", flexDirection: "column", gap: 18, alignItems: "flex-start" }}>
        {f >= l1 && f < l2
          ? ([
              ["💰 סכום", 18],
              ["⏰ מועד אחרון", 56],
              ["🔗 קישור לטופס הרשמי", 82],
              ["📎 מסמכים להכין", 114],
            ] as const).map(([t, d]) => (
              <Pop key={t} delay={l1 + d}>
                <Pill size={34} bg={C.caramel} style={{ border: "none" }}>{t}</Pill>
              </Pop>
            ))
          : null}
      </div>
      <Callout at={l2 + ff2(doing)} until={l2 + ff2(auto)} style={{ top: 160, right: 40 }} color={C.brand}>⏳ סימנתי: בתהליך</Callout>
      <Callout at={l2 + ff2(auto) + 10} until={l3 - 6} style={{ top: 160, right: 40 }} color={C.green}>💰 מגיע לבד, בלי להגיש</Callout>
      {f >= l3 - 12 ? (
        <AbsoluteFill style={{ opacity: printIn }}>
          <div style={{ position: "absolute", left: 300, top: 60, transform: `translateY(${(1 - printIn) * 80}px) rotate(${(1 - printIn) * 3 - 1.2}deg)` }}>
            <BrowserFrame width={1320} url={`${SITE_URL}/print.html`}>
              <Sequence from={l3} layout="none">
                <Footage src="footage/print.mp4" segments={pseg} />
              </Sequence>
            </BrowserFrame>
          </div>
          <Pop delay={l3 + 10} style={{ position: "absolute", top: 120, right: 50 }}>
            <div style={{ background: C.red, color: "#fff", fontFamily: display, fontSize: 70, padding: "16px 34px", borderRadius: 22, boxShadow: "0 20px 50px rgba(20,8,0,.4)", transform: "rotate(6deg)" }}>
              {ltr("PDF")} ⬇️
            </div>
          </Pop>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// ───────── 5. form 3010 (fake form, real footage) ─────────
const Doc: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const upload = evT(docEv, "upload", undefined, 2);
  const preview = evT(docEv, "preview", undefined, upload + 6);
  const sentClick = evT(docEv, "click", "send-image", preview + 4);
  const table = evT(docEv, "table", undefined, sentClick + 8);
  const confirm = evT(docEv, "click", "confirm", table + 3.5);
  // l0: the paper flies in, then the upload and the blacking out (fast) · l1: the preview ·
  // l2: the vision model reads the table (fast), then the table to confirm
  const start = 84;
  const seg = segmentsFor([
    [upload - 0.4, start],
    [9.4, l1 + 6],
    [sentClick - 0.1, l2 - 4],
    [table + 0.3, l2 + 34],
    [confirm + 0.4, s.dur],
  ]);
  const ff = (t: number) => footageToFrame(t, seg) ?? 0;
  const fly = ease(f, 62, start + 6);
  const photoIn = useSpring(2);
  const browserIn = useSpring(start - 6);
  const zoom: Focus[] = [
    { at: 0, x: 640, y: 380, scale: 1.0 },
    { at: l1 - 2, x: 640, y: 380, scale: 1.0 },
    { at: l1 + 14, x: 640, y: 335, scale: 1.6 },
    { at: l2 - 8, x: 640, y: 335, scale: 1.6 },
    { at: l2 + 4, x: 640, y: 360, scale: 1.0 },
    { at: ff(table) + 4, x: 640, y: 360, scale: 1.0 },
    { at: ff(table) + 22, x: 640, y: 420, scale: 1.3 },
    { at: s.dur, x: 640, y: 420, scale: 1.3 },
  ];
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: 960 - 560,
          top: 150,
          width: 1120,
          transform: `translate(${fly * 420}px, ${fly * 330}px) scale(${1 - fly * 0.75}) rotate(${-5 + fly * 5}deg)`,
          opacity: (1 - fly) * Math.min(1, photoIn * 1.5),
        }}
      >
        <Img src={staticFile("stills/fake-3010-paper.jpg")} style={{ width: 1120, borderRadius: 14, boxShadow: "0 40px 90px rgba(20,8,0,.5)" }} />
        <div style={{ position: "absolute", top: -30, left: 30 }}>
          <Pill size={34} bg={C.caramel}>📄 טופס {ltr(3010)} · דוגמה בדויה</Pill>
        </div>
      </div>
      {f >= start - 8 ? (
        <div style={{ position: "absolute", left: 110, top: 40, opacity: Math.min(1, browserIn * 1.4), transform: `scale(${0.9 + 0.1 * browserIn})` }}>
          <BrowserFrame width={1400} zoom={zoom}>
            <Footage src="footage/doc.mp4" segments={seg} />
            <Cursor events={docEv.events} segments={seg} />
          </BrowserFrame>
        </div>
      ) : null}
      <SpeedTag seg={seg} style={{ top: 110, left: 140 }} />
      <Callout at={l1 + 4} until={l2 - 4} style={{ top: 160, right: 40 }} color={C.ink}>🔒 שם, ת"ז ומספר אישי מושחרים</Callout>
      <Callout at={l1 + 40} until={l2 - 4} style={{ top: 250, right: 40 }} color={C.brand} size={34}>👀 רואים מה יישלח, לפני השליחה</Callout>
      <Callout at={ff(table) + 10} style={{ top: 160, right: 40 }} color={C.green}>✓ הטבלה נקראה, רק לאשר</Callout>
    </AbsoluteFill>
  );
};

// ───────── 6. a free question, answered from the sources (real footage) ─────────
const Ask: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const send = evT(askEv, "click", "send", 4);
  const answered = evT(askEv, "answered", undefined, send + 8);
  const sources = evT(askEv, "sources", undefined, answered + 4);
  const seg = segmentsFor([
    [0.8, 0],
    [send + 0.3, l1 + 4],
    [answered + 0.2, l1 + 70],
    [askEv.duration - 0.2, s.dur],
  ]);
  const ff = (t: number) => footageToFrame(t, seg) ?? 0;
  const zoom: Focus[] = [
    { at: 0, x: 640, y: 360, scale: 1 },
    { at: 4, x: 760, y: 640, scale: 1.55 },
    { at: l1 - 2, x: 760, y: 640, scale: 1.55 },
    { at: l1 + 12, x: 640, y: 360, scale: 1 },
    { at: ff(sources) + 6, x: 640, y: 360, scale: 1 },
    { at: ff(sources) + 30, x: 860, y: 520, scale: 1.45 },
    { at: s.dur, x: 860, y: 520, scale: 1.45 },
  ];
  return (
    <AbsoluteFill>
      <Browser zoom={zoom}>
        <Footage src="footage/ask.mp4" segments={seg} />
        <Cursor events={askEv.events} segments={seg} />
      </Browser>
      <SpeedTag seg={seg} style={{ top: 110, left: 140 }} />
      <Callout at={6} until={l1 + 30} style={{ top: 160, right: 40 }} color={C.brand}>💬 שואלים חופשי</Callout>
      <Callout at={l1 + 40} style={{ top: 160, right: 40 }} color={C.green}>📚 מקור רשמי לכל עובדה</Callout>
      <Callout at={ff(sources) + 24} style={{ top: 250, right: 40 }} color={C.caramel} size={34}>🔗 קישור למקור</Callout>
    </AbsoluteFill>
  );
};

// ───────── 7. behind the scenes: a drawn flow ─────────
const Node: React.FC<{ at: number; icon: string; title: string; sub: string; x: number; y: number; w?: number; color?: string }> = ({
  at,
  icon,
  title,
  sub,
  x,
  y,
  w = 380,
  color = C.surface,
}) => (
  <Pop delay={at} style={{ position: "absolute", left: x - w / 2, top: y - 110, width: w }}>
    <Card style={{ textAlign: "center", padding: "26px 20px", background: color, height: 220 }}>
      <div style={{ fontSize: 64, lineHeight: 1 }}>{icon}</div>
      <div style={{ fontFamily: display, fontSize: 44, color: C.brand, marginTop: 10 }}>{title}</div>
      <div style={{ fontSize: 25, color: C.muted, marginTop: 4, whiteSpace: "nowrap" }}>{sub}</div>
    </Card>
  </Pop>
);

const Arrow: React.FC<{ at: number; x1: number; x2: number; y: number }> = ({ at, x1, x2, y }) => {
  const f = useCurrentFrame();
  const p = ease(f, at, at + 14);
  const len = Math.abs(x2 - x1);
  return (
    <svg style={{ position: "absolute", left: Math.min(x1, x2), top: y - 20, overflow: "visible" }} width={len} height={40}>
      <line x1={len} y1={20} x2={len - len * p} y2={20} stroke={C.tag} strokeWidth={6} strokeLinecap="round" strokeDasharray="2 14" />
      {p > 0.9 ? <path d="M 16 6 L 0 20 L 16 34" stroke={C.tag} strokeWidth={6} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </svg>
  );
};

const Inside: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const y = 430;
  const xs = [1640, 1180, 720, 260];
  const engineGlow = 0.5 + 0.5 * Math.sin(f / 8);
  const spin = (f - l2) * 3;
  return (
    <AbsoluteFill>
      <Pop delay={2} style={{ position: "absolute", top: 70, width: "100%", textAlign: "center" }}>
        <Kicker>מאחורי הקלעים</Kicker>
        <H1 size={84}>איך דיסקית עונה</H1>
      </Pop>
      <Node at={10} icon="❓" title="השאלה שלך" sub="או תשובה לשאלון" x={xs[0]} y={y} w={340} />
      <Arrow at={26} x1={xs[0] - 175} x2={xs[1] + 195} y={y} />
      <Node at={30} icon="🤖" title="בינה מלאכותית" sub="מבינה ומחפשת" x={xs[1]} y={y} />
      <Arrow at={46} x1={xs[1] - 195} x2={xs[2] + 195} y={y} />
      <Node at={50} icon="📚" title="המקורות" sub={`${ltr("1,185")} קטעים · ${ltr(133)} עמודים`} x={xs[2]} y={y} />
      {f >= l1 - 4 ? (
        <>
          <Arrow at={l1 + 4} x1={xs[2] - 195} x2={xs[3] + 185} y={y} />
          <div style={{ position: "absolute", left: xs[3] - 185 - 8, top: y - 118, width: 386, height: 236, borderRadius: 34, boxShadow: `0 0 ${20 + engineGlow * 40}px rgba(233,168,90,${0.4 + engineGlow * 0.35})` }} />
          <Node at={l1 + 8} icon="⚙️" title="מנוע כללים" sub="זכאות · סכומים · תאריכים" x={xs[3]} y={y} w={370} color="#fff1dc" />
          <Pop delay={l1 + 40} style={{ position: "absolute", left: xs[3] - 160, top: y + 140 }}>
            <Pill size={30} bg={C.green}>✓ בקוד, בלי ניחושים</Pill>
          </Pop>
        </>
      ) : null}
      <div style={{ position: "absolute", top: 740, width: "100%", display: "flex", justifyContent: "center", gap: 26 }}>
        {[
          ["ביטוח לאומי", 64],
          ["כל זכות", 72],
          ["אתר המילואים", 80],
          ["קרן הסיוע", 88],
        ].map(([t, d]) => (
          <Pop key={t} delay={Number(d)}>
            <Pill size={32} bg="rgba(255,240,220,.14)">🔗 {t}</Pill>
          </Pop>
        ))}
      </div>
      {f >= l2 - 2 ? (
        <Pop delay={l2} style={{ position: "absolute", left: xs[2] - 175, top: y + 140 }}>
          <Pill size={32} bg={C.caramel} style={{ border: "none" }}>
            <span style={{ display: "inline-block", transform: `rotate(${spin}deg)` }}>🔄</span> מתעדכן כל הזמן
          </Pill>
        </Pop>
      ) : null}
    </AbsoluteFill>
  );
};

// ───────── 8. privacy ─────────
const Privacy: React.FC<{ s: SceneT }> = () => {
  const f = useCurrentFrame();
  const lock = useSpring(4, { damping: 9, stiffness: 120, mass: 0.8 });
  const items: [string, number][] = [
    ["בלי הרשמה", 18],
    ["בלי תעודת זהות", 40],
    ["השיחה נמחקת אחרי יום", 62],
    ["בחינם", 112],
  ];
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 220, top: 95, transform: `rotate(-4deg) translateY(${Math.sin(f / 30) * 8}px)` }}>
        <Pop delay={2} from={120}>
          <Phone src="stills/mobile-home.png" height={860} />
        </Pop>
      </div>
      <div style={{ position: "absolute", right: 140, top: 190, width: 900, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 30 }}>
        <div style={{ fontSize: 140, transform: `scale(${lock})`, filter: "drop-shadow(0 20px 40px rgba(0,0,0,.3))" }}>🔒</div>
        <Pop delay={6}>
          <H1 size={84} style={{ textAlign: "right" }}>
            הפרטים <span style={{ color: C.caramelLight }}>נשארים אצלכם</span>
          </H1>
        </Pop>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", maxWidth: 900 }}>
          {items.map(([t, d], i) => (
            <Pop key={t} delay={d}>
              <Pill size={38} bg={i === 3 ? C.caramel : "rgba(79,138,74,.92)"} style={{ border: "none" }}>
                ✓ {t}
              </Pill>
            </Pop>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ───────── 9. call to action + end card ─────────
const Cta: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const endIn = ease(f, l2 - 6, l2 + 12);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 50, flexDirection: "row", opacity: 1 - endIn, transform: `scale(${1 - endIn * 0.1})` }}>
        <Pop delay={lineAt(s, 0)}>
          <Card style={{ width: 520, textAlign: "center", padding: 0, overflow: "hidden" }}>
            <div style={{ background: C.caramel, color: "#fff", fontFamily: display, fontSize: 48, padding: "18px 0" }}>דצמבר {ltr(2026)}</div>
            <div style={{ fontFamily: display, fontSize: 220, color: C.ink, lineHeight: 1.1, padding: "14px 0 0" }}>{ltr(31)}</div>
            <div style={{ fontSize: 34, color: C.muted, paddingBottom: 30 }}>הגשה על שנות המלחמה</div>
          </Card>
        </Pop>
        {f >= l1 - 2 ? (
          <Pop delay={l1}>
            <Card style={{ width: 520, textAlign: "center", background: C.green, color: "#fff" }}>
              <div style={{ fontSize: 120 }}>⏱️</div>
              <div style={{ fontFamily: display, fontSize: 84 }}>כמה דקות</div>
              <div style={{ fontSize: 40, opacity: 0.92 }}>שיכולות להיות שוות אלפי ₪</div>
            </Card>
          </Pop>
        ) : null}
      </AbsoluteFill>
      {f >= l2 - 8 ? <EndCard at={l2} /> : null}
    </AbsoluteFill>
  );
};

const EndCard: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  const draw = ease(f, at + 8, at + 30);
  const glow = 0.5 + 0.5 * Math.sin((f - at) / 10);
  const swing = Math.sin((f - at) / 10) * 10 * Math.exp(-(f - at) / 40);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 18 }}>
      <Pop delay={at}>
        <Logo size={210} draw={draw} swing={swing} />
      </Pop>
      <Pop delay={at + 6}>
        <H1 size={170}>דיסקית</H1>
      </Pop>
      <Pop delay={at + 12}>
        <div style={{ fontSize: 50, fontWeight: 700, color: C.caramelLight }}>הזכויות שלך במילואים, בשיחה אחת</div>
      </Pop>
      <Pop delay={at + 22}>
        <div
          style={{
            marginTop: 20,
            background: C.surface,
            color: C.brand,
            fontWeight: 800,
            fontSize: 54,
            padding: "22px 60px",
            borderRadius: 999,
            direction: "ltr",
            boxShadow: `0 0 ${30 + glow * 40}px rgba(233,168,90,${0.35 + glow * 0.3}), 0 20px 50px rgba(0,0,0,.3)`,
          }}
        >
          {SITE_URL}
        </div>
      </Pop>
      <Pop delay={at + 30}>
        <div style={{ marginTop: 26, fontSize: 25, color: "rgba(255,240,220,.7)", maxWidth: 1300, textAlign: "center", lineHeight: 1.5 }}>
          המידע מבוסס על מקורות רשמיים (ביטוח לאומי, כל זכות, אתר המילואים). זה לא ייעוץ משפטי, והסכומים הם הערכה. האתר אינו אתר רשמי של צה"ל.
        </div>
      </Pop>
    </AbsoluteFill>
  );
};
