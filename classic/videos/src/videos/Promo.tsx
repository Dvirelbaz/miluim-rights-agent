import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { Background, Captions, Card, ease, H1, Kicker, Logo, Pill, Pop, Soundtrack, useSpring } from "../components/core";
import { BrowserFrame, Cursor, Footage, Focus, footageToFrame, Phone, Still } from "../components/media";
import { Scene, segmentsFor } from "../components/scene";
import { C, ltr, rubik, SITE_URL } from "../theme";
import { buildTimeline, lineAt, SceneT } from "../timeline";
import quickEv from "../../public/footage/quick/events.json";
import planEv from "../../public/footage/plan/events.json";
import docEv from "../../public/footage/doc/events.json";

export const promoTimeline = buildTimeline("promo", [
  { id: "hook", pre: 0.6, post: 0.6 },
  { id: "problem", post: 0.6 },
  { id: "intro", post: 0.8 },
  { id: "quick", pre: 0.6, post: 0.6 },
  { id: "plan", pre: 0.5, post: 0.6 },
  { id: "docs", pre: 0.5, post: 0.6 },
  { id: "privacy", post: 0.6 },
  { id: "cta", post: 4.5 },
]);

const evT = (ev: { events: { t: number; type: string; label?: string }[] }, type: string, label?: string) =>
  ev.events.find((e) => e.type === type && (!label || e.label === label))?.t ?? 0;

export const Promo: React.FC = () => {
  const tl = promoTimeline;
  const S = tl.scenes;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background />
      <Scene s={S.hook}>{(s) => <Hook s={s} />}</Scene>
      <Scene s={S.problem}>{(s) => <Problem s={s} />}</Scene>
      <Scene s={S.intro}>{(s) => <Intro s={s} />}</Scene>
      <Scene s={S.quick}>{(s) => <Quick s={s} />}</Scene>
      <Scene s={S.plan}>{(s) => <Plan s={s} />}</Scene>
      <Scene s={S.docs}>{(s) => <Docs s={s} />}</Scene>
      <Scene s={S.privacy}>{(s) => <Privacy s={s} />}</Scene>
      <Scene s={S.cta} fadeOut={20}>{(s) => <Cta s={s} />}</Scene>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.2} musicDuck={0.07} />
    </AbsoluteFill>
  );
};

// ───────── 1. hook ─────────
const BENEFITS = [
  "מענק משפחה מוגדל", "שובר נופש", "החזר בייביסיטר", "נקודות זיכוי במס", "תגמול נוסף",
  "הנחה בארנונה", "החזר טיפולים", "כרטיס Fighter", "מענק הוצאות אישיות", "השתתפות בקייטנות",
];

const Hook: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const titleUp = ease(f, l1 - 6, l1 + 10, 0, 1);
  const money = Math.round(ease(f, l1, l1 + 55, 0, 17385));
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <div style={{ transform: `translateY(${-titleUp * 300}px) scale(${1 - titleUp * 0.3})` }}>
        <Pop delay={lineAt(s, 0)}>
          <H1 size={130}>עשיתם מילואים השנה?</H1>
        </Pop>
      </div>
      {f >= l1 - 4 ? (
        <Pop delay={l1} style={{ position: "absolute", top: 380, textAlign: "center" }}>
          <div style={{ fontFamily: rubik, fontWeight: 800, fontSize: 190, color: C.amberLight, textShadow: "0 10px 50px rgba(245,158,11,.45)" }}>
            {ltr(`₪${money.toLocaleString("en-US")}`)}
          </div>
          <div style={{ fontSize: 34, color: "rgba(255,255,255,.75)", fontWeight: 500 }}>דוגמה: מה שנמצא לפרופיל בדיקה</div>
        </Pop>
      ) : null}
      {BENEFITS.map((b, i) => {
        const side = i % 2 ? -1 : 1;
        const row = Math.floor(i / 2);
        const x = 960 + side * (650 + (row % 2) * 90);
        const y = 200 + row * 150;
        const drift = Math.sin((f + i * 17) / 30) * 10;
        return (
          <Pop key={b} delay={l2 + i * 4} style={{ position: "absolute", left: x, top: y + drift, transform: "translate(-50%,-50%)" }}>
            <Pill size={30} bg={i % 3 === 0 ? "rgba(20,184,166,.85)" : i % 3 === 1 ? "rgba(255,255,255,.18)" : "rgba(245,158,11,.85)"}>
              <span>✓</span>
              {b}
            </Pill>
          </Pop>
        );
      })}
    </AbsoluteFill>
  );
};

// ───────── 2. problem ─────────
const TITLES = [
  "תגמול מילואים", "תגמול נוסף", "תגמול מיוחד", "מענק הוצאות אישיות", "מענק משפחה מוגדל", "מענק כלכלת הבית",
  "מענק להורה לילד עם צרכים מיוחדים", "מענק שנתי למפקדים", "כרטיס Fighter", "שובר נופש 2026", "נקודות זיכוי במס",
  "מענק לעצמאים", "החזר בייביסיטר", "החזר בעל מקצוע", "השתתפות בקייטנות", "אובדן הכנסה של בן/בת זוג",
  "הארכת חופשת לידה", "מעבר דירה", "פנסיון לבעלי חיים", "נזק לציוד אישי", "החזר מצבר / פנצ'ר", "החזר כביש 6",
  "טיסה שבוטלה", "מרכז חיים בחו\"ל", "טיפולים נפשיים", "משרתים בודדים", "שכר לימוד", "שיעורים פרטיים",
  "מענק 4,500 ₪ למשרת", "מענק 4,500 ₪ לבן/בת זוג", "בן/בת זוג עצמאי/ת", "סיוע רגשי וזוגי", "הגנה מפני פיטורים",
  "הנחה בארנונה",
];

const Problem: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const blur = ease(f, l1, l1 + 20, 0, 1);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ filter: `blur(${blur * 5}px)`, opacity: 1 - blur * 0.45 }}>
        {TITLES.map((t, i) => {
          const col = i % 6;
          const row = Math.floor(i / 6);
          const x = 120 + col * 290 + (row % 2) * 60;
          const y = 90 + row * 150;
          const wob = Math.sin((f + i * 11) / 22) * 3;
          return (
            <Pop key={t} delay={3 + i * 2} from={60} style={{ position: "absolute", left: x, top: y, transform: `rotate(${wob}deg)` }}>
              <div
                style={{
                  width: 260,
                  background: "rgba(255,255,255,.95)",
                  color: C.ink,
                  borderRadius: 18,
                  padding: "16px 18px",
                  fontSize: 25,
                  fontWeight: 700,
                  boxShadow: "0 14px 30px rgba(20,10,60,.25)",
                  direction: "rtl",
                  textAlign: "right",
                }}
              >
                {t}
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  {["תנאים", "טופס", "מועד"].map((x2, k) => (
                    <span
                      key={x2}
                      style={{
                        fontSize: 17,
                        padding: "2px 9px",
                        borderRadius: 99,
                        background: k === 2 ? "#ffedd5" : "#ebe8ff",
                        color: k === 2 ? "#c2410c" : C.indigo,
                      }}
                    >
                      {x2}
                    </span>
                  ))}
                </div>
              </div>
            </Pop>
          );
        })}
      </AbsoluteFill>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
        <Pop delay={lineAt(s, 0) + 20}>
          <div style={{ background: C.amber, color: "#1f1300", fontWeight: 800, fontSize: 92, padding: "18px 56px", borderRadius: 28, boxShadow: "0 24px 60px rgba(245,158,11,.45)", transform: "rotate(-3deg)" }}>
            {ltr(34)} זכויות
          </div>
        </Pop>
        {f > l1 ? (
          <Pop delay={l1 + 4} style={{ marginTop: 40 }}>
            <H1 size={88}>מי בכלל מספיק לבדוק? 🤯</H1>
          </Pop>
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ───────── 3. intro ─────────
const Intro: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const sp = useSpring(4, { damping: 11, stiffness: 110, mass: 0.9 });
  const draw = ease(f, 16, 40);
  const l1 = lineAt(s, 1);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 28 }}>
      <div style={{ transform: `scale(${sp}) rotate(${(1 - sp) * -20}deg)` }}>
        <Logo size={250} draw={draw} />
      </div>
      <Pop delay={14}>
        <H1 size={140}>זכויות במילואים</H1>
      </Pop>
      <Pop delay={22}>
        <div style={{ fontSize: 50, color: "rgba(255,255,255,.9)", fontWeight: 500 }}>
          עם <b style={{ color: C.amberLight }}>דיסקית</b>, העוזרת שלך לזכויות
        </div>
      </Pop>
      <div style={{ display: "flex", gap: 24, marginTop: 30, direction: "rtl" }}>
        {["💬 שיחה בעברית", "⏱️ כמה דקות", "📋 תוכנית פעולה", "🎁 בחינם"].map((t, i) => (
          <Pop key={t} delay={l1 + 8 + i * 7}>
            <Pill size={38}>{t}</Pill>
          </Pop>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// ───────── 4. quick check (real footage) ─────────
const Callout: React.FC<{ at: number; until?: number; children: React.ReactNode; style?: React.CSSProperties; color?: string }> = ({
  at,
  until = Infinity,
  children,
  style,
  color = C.teal,
}) => {
  const f = useCurrentFrame();
  if (f < at - 2 || f > until) return null;
  return (
    <Pop delay={at} style={{ position: "absolute", ...style }}>
      <Pill size={40} bg={color} style={{ border: "none", boxShadow: "0 18px 40px rgba(0,0,0,.25)" }}>
        {children}
      </Pill>
    </Pop>
  );
};

const Quick: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const seg = segmentsFor([
    [0.5, 0],
    [8.0, l1],
    [24.8, l2],
    [31.8, s.dur],
  ]);
  const ff = (t: number) => footageToFrame(t, seg) ?? 0;
  const typed1 = evT(quickEv, "type");
  const zoom: Focus[] = [
    { at: 0, x: 640, y: 360, scale: 1 },
    { at: ff(typed1) - 8, x: 640, y: 360, scale: 1 },
    { at: ff(typed1) + 6, x: 760, y: 560, scale: 1.55 },
    { at: ff(9.8), x: 760, y: 560, scale: 1.55 },
    { at: ff(11), x: 640, y: 360, scale: 1 },
    { at: l2 + 4, x: 640, y: 360, scale: 1 },
    { at: l2 + 22, x: 640, y: 40, scale: 1.7 },
    { at: s.dur, x: 640, y: 40, scale: 1.7 },
  ];
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 260, top: 36 }}>
        <Pop delay={0} from={80}>
          <BrowserFrame width={1400} zoom={zoom}>
            <Footage src="footage/quick.mp4" segments={seg} />
            <Cursor events={quickEv.events} segments={seg} />
          </BrowserFrame>
        </Pop>
      </div>
      <Callout at={ff(typed1)} until={ff(evT(quickEv, "click", "שכיר")) - 2} style={{ top: 150, right: 40 }}>✍️ כותבים חופשי</Callout>
      <Callout at={ff(evT(quickEv, "click", "שכיר"))} until={l2} style={{ top: 150, right: 40 }} color={C.violet}>
        👆 או לוחצים על תשובה
      </Callout>
      <Callout at={l2 + 18} style={{ top: 150, right: 40 }} color={C.amber}>
        ✨ הזכויות מתעדכנות חי
      </Callout>
      <QuickCounter at={4} />
    </AbsoluteFill>
  );
};

const QuickCounter: React.FC<{ at: number }> = ({ at }) => (
  <Pop delay={at} style={{ position: "absolute", top: 60, left: 40 }}>
    <Pill size={34} bg="rgba(19,16,58,.7)">7 שאלות · כמה דקות</Pill>
  </Pop>
);

// ───────── 5. action plan (real footage) ─────────
const Plan: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const l3 = lineAt(s, 3);
  const form = evT(planEv, "click", "הכנת הטופס");
  const done = evT(planEv, "click", "כבר הגשתי");
  const seg = segmentsFor([
    [0.4, 0],
    [form - 0.4, l2],
    [done - 1.3, l3],
    [planEv.duration - 0.2, s.dur],
  ]);
  const ff = (t: number) => footageToFrame(t, seg) ?? 0;
  const zoom: Focus[] = [
    { at: 0, x: 640, y: 360, scale: 1 },
    { at: ff(done) - 25, x: 640, y: 360, scale: 1 },
    { at: ff(done) - 8, x: 900, y: 600, scale: 1.45 },
    { at: ff(done) + 10, x: 900, y: 600, scale: 1.45 },
    { at: ff(done) + 26, x: 640, y: 360, scale: 1 },
    { at: s.dur, x: 640, y: 360, scale: 1 },
  ];
  const tags: [string, string][] = [
    ["⏰ דחוף: עד 31.12", C.amber],
    ["📝 בקשות להגיש", C.violet],
    ["💰 יגיע אליכם לבד", C.teal],
  ];
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 70, top: 130 }}>
        <Pop delay={0} from={80}>
          <BrowserFrame width={1340} zoom={zoom}>
            <Footage src="footage/plan.mp4" segments={seg} />
            <Cursor events={planEv.events} segments={seg} />
          </BrowserFrame>
        </Pop>
      </div>
      <div style={{ position: "absolute", right: 60, top: 150, display: "flex", flexDirection: "column", gap: 26, alignItems: "flex-start" }}>
        <Pop delay={lineAt(s, 0)}>
          <Kicker>התוכנית שלי</Kicker>
        </Pop>
        {tags.map(([t, c], i) => (
          <Pop key={t} delay={l1 + 10 + i * 34}>
            <Pill size={36} bg={c} style={{ border: "none" }}>
              {t}
            </Pill>
          </Pop>
        ))}
        <Pop delay={l2 + 6}>
          <Pill size={36} bg="rgba(255,255,255,.95)" color={C.indigo}>
            📝 טופס שדה-אחרי-שדה
          </Pill>
        </Pop>
        <Pop delay={l3 + 10}>
          <Pill size={36} bg="rgba(255,255,255,.95)" color={C.teal}>
            ✓ כבר הגשתי
          </Pill>
        </Pop>
      </div>
    </AbsoluteFill>
  );
};

// ───────── 6. documents ─────────
const Docs: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const upload = evT(docEv, "upload");
  const read = evT(docEv, "read-done");
  // The footage starts as soon as the browser shows up (no empty frame), and only after the
  // site's instant scroll to the uploaded file (~0.6 s after upload): sped up, that scroll
  // looked like a jump cut.
  const footStart = upload + 0.7;
  const seg = segmentsFor([
    [footStart, l1 - 12],
    [read - 0.3, l2],
    [read + 0.42, l2 + 12],
  ]);
  // then hold on the "עדכנתי אצלך" moment (doc-updated.png is that same frame)
  const holdAt = l2 + 12;
  // the photo of the form flies into the browser
  const fly = ease(f, l1 - 18, l1 + 4);
  const photoIn = useSpring(6);
  const browserIn = useSpring(l1 - 10);
  const speed = ((read - 0.3 - footStart) * 30) / Math.max(1, l2 - (l1 - 12));
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: 960 - 620,
          top: 120,
          width: 1240,
          transform: `translate(${fly * 380}px, ${fly * 160}px) scale(${1 - fly * 0.7}) rotate(${-4 + fly * 4}deg)`,
          opacity: (1 - fly) * Math.min(1, photoIn * 1.5),
        }}
      >
        <Img src={staticFile("stills/fake-3010-paper.jpg")} style={{ width: 1240, borderRadius: 16, boxShadow: "0 40px 90px rgba(0,0,0,.4)" }} />
        <div style={{ position: "absolute", top: 40, left: 40 }}>
          <Pill size={34} bg={C.violet}>📸 טופס 3010 · דוגמה</Pill>
        </div>
      </div>
      {f >= l1 - 12 ? (
        <div style={{ position: "absolute", left: 260, top: 36, opacity: Math.min(1, browserIn * 1.4), transform: `scale(${0.9 + 0.1 * browserIn})` }}>
          <BrowserFrame
            width={1400}
            zoom={[
              { at: 0, x: 640, y: 380, scale: 1.12 },
              { at: holdAt, x: 640, y: 380, scale: 1.12 },
              { at: holdAt + 20, x: 640, y: 210, scale: 1.45 },
            ]}
          >
            <Footage src="footage/doc.mp4" segments={seg} />
            {f >= holdAt ? <Still src="stills/doc-updated.png" /> : null}
          </BrowserFrame>
          {f >= l1 + 4 && f < l2 && speed >= 1.5 ? (
            <div style={{ position: "absolute", top: 80, left: 40 }}>
              <Pill size={30} bg="rgba(19,16,58,.8)">⏩ ×{ltr(Math.round(speed))}</Pill>
            </div>
          ) : null}
        </div>
      ) : null}
      <Callout at={l1 + 30} until={l2} style={{ top: 150, right: 40 }} color={C.ink}>
        🔒 מספר הזהות מוסתר לפני השליחה
      </Callout>
      <Callout at={l2 + 8} style={{ top: 150, right: 40 }} color={C.amber}>
        ✨ נפתחו זכויות חדשות
      </Callout>
    </AbsoluteFill>
  );
};

// ───────── 7. privacy ─────────
const Privacy: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  const lock = useSpring(4, { damping: 9, stiffness: 120, mass: 0.8 });
  const items = ["בלי הרשמה", "בלי תעודת זהות", "בחינם"];
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 200, top: 95, transform: `rotate(-4deg) translateY(${Math.sin(f / 30) * 8}px)` }}>
        <Pop delay={2} from={120}>
          <Phone src="stills/mobile-chat.png" height={820} />
        </Pop>
      </div>
      <div style={{ position: "absolute", right: 140, top: 200, width: 900, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 30 }}>
        <div style={{ fontSize: 150, transform: `scale(${lock})`, filter: "drop-shadow(0 20px 40px rgba(0,0,0,.3))" }}>🔒</div>
        <Pop delay={8}>
          <H1 size={84} style={{ textAlign: "right" }}>
            נשמר רק <span style={{ color: C.tealLight }}>בדפדפן שלכם</span>
          </H1>
        </Pop>
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
          {items.map((t, i) => (
            <Pop key={t} delay={l1 + 4 + i * 14}>
              <Pill size={40} bg="rgba(20,184,166,.9)" style={{ border: "none" }}>
                ✓ {t}
              </Pill>
            </Pop>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ───────── 8. call to action + end card ─────────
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
            <div style={{ background: C.amber, color: "#1f1300", fontWeight: 800, fontSize: 44, padding: "18px 0" }}>דצמבר 2026</div>
            <div style={{ fontWeight: 800, fontSize: 210, color: C.ink, lineHeight: 1.1, padding: "14px 0 0" }}>{ltr(31)}</div>
            <div style={{ fontSize: 34, color: C.muted, paddingBottom: 30 }}>על שנות המלחמה</div>
          </Card>
        </Pop>
        {f >= l1 - 2 ? (
          <Pop delay={l1}>
            <Card style={{ width: 520, textAlign: "center", background: C.teal, color: "#fff" }}>
              <div style={{ fontSize: 120 }}>⏱️</div>
              <div style={{ fontWeight: 800, fontSize: 80 }}>כמה דקות</div>
              <div style={{ fontSize: 40, opacity: 0.9 }}>שיכולות להיות שוות אלפי ₪</div>
            </Card>
          </Pop>
        ) : null}
      </AbsoluteFill>
      {f >= l2 - 8 ? <EndCard at={l2} /> : null}
    </AbsoluteFill>
  );
};

export const EndCard: React.FC<{ at: number; disclaimer?: boolean }> = ({ at, disclaimer = true }) => {
  const f = useCurrentFrame();
  const draw = ease(f, at + 10, at + 30);
  const glow = 0.5 + 0.5 * Math.sin((f - at) / 10);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 22 }}>
      <Pop delay={at}>
        <Logo size={200} draw={draw} />
      </Pop>
      <Pop delay={at + 6}>
        <H1 size={130}>זכויות במילואים</H1>
      </Pop>
      <Pop delay={at + 12}>
        <div style={{ fontSize: 50, fontWeight: 700, color: C.amberLight }}>נכנסים · בודקים · מגישים</div>
      </Pop>
      <Pop delay={at + 22}>
        <div
          style={{
            marginTop: 20,
            background: "#fff",
            color: C.indigo,
            fontWeight: 800,
            fontSize: 50,
            padding: "22px 56px",
            borderRadius: 999,
            direction: "ltr",
            boxShadow: `0 0 ${30 + glow * 40}px rgba(94,234,212,${0.35 + glow * 0.3}), 0 20px 50px rgba(0,0,0,.25)`,
          }}
        >
          {SITE_URL}
        </div>
      </Pop>
      {disclaimer ? (
        <Pop delay={at + 30}>
          <div style={{ marginTop: 26, fontSize: 25, color: "rgba(255,255,255,.7)", maxWidth: 1300, textAlign: "center", lineHeight: 1.5 }}>
            המידע מבוסס על מקורות רשמיים (אתר המילואים, קרן הסיוע, ביטוח לאומי, רשות המסים). זה לא ייעוץ משפטי והסכומים הם הערכה.
            האתר אינו אתר רשמי של צה"ל.
          </div>
        </Pop>
      ) : null}
    </AbsoluteFill>
  );
};

