import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { Background, Captions, Soundtrack } from "../components/core";
import { ExplainerBadge, OutroCard, StepList, TitleCard } from "../components/explainer";
import { BrowserFrame, Cursor, Footage, footageToFrame, Still } from "../components/media";
import { Scene, segmentsFor } from "../components/scene";
import { rubik } from "../theme";
import { buildTimeline, lineAt, SceneT } from "../timeline";
import quickEv from "../../public/footage/quick/events.json";
import planEv from "../../public/footage/plan/events.json";

export const howItWorksTimeline = buildTimeline("howItWorks", [
  { id: "intro", pre: 0.4, post: 1.0 },
  { id: "home", post: 0.5 },
  { id: "quick", post: 0.6 },
  { id: "plan", post: 0.6 },
  { id: "done", post: 0.6 },
  { id: "outro", post: 3.2 },
]);

type Ev = { t: number; type: string; label?: string; value?: string; q?: string };
const t = (ev: { events: Ev[] }, type: string, label?: string) => ev.events.find((e) => e.type === type && (!label || e.label === label))?.t ?? 0;

const BROWSER = { left: 50, top: 150, width: 1220 };

export const HowItWorks: React.FC = () => {
  const tl = howItWorksTimeline;
  const S = tl.scenes;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background />
      <Scene s={S.intro}>
        {(s) => (
          <TitleCard
            n="א'"
            title="איך זה עובד למשתמש"
            subtitle="מהכניסה לאתר ועד תוכנית פעולה"
            chips={["בדיקה מהירה: 7 שאלות", "התוכנית שלי", "כבר הגשתי"]}
            chipsAt={lineAt(s, 0) + 75}
          />
        )}
      </Scene>
      {[S.home, S.quick, S.plan, S.done, S.outro].map((s) => (
        <Sequence key={s.id} from={s.from} durationInFrames={s.dur} layout="none">
          <ExplainerBadge n="א'" title="איך זה עובד למשתמש" />
        </Sequence>
      ))}
      <Scene s={S.home}>{(s) => <Home s={s} />}</Scene>
      <Scene s={S.quick}>{(s) => <Quick s={s} />}</Scene>
      <Scene s={S.plan}>{(s) => <Plan s={s} />}</Scene>
      <Scene s={S.done}>{(s) => <Done s={s} />}</Scene>
      <Scene s={S.outro} fadeOut={20}>{(s) => <Outro s={s} />}</Scene>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.11} musicDuck={0.045} />
    </AbsoluteFill>
  );
};

const Frame: React.FC<{ children: React.ReactNode; zoom?: React.ComponentProps<typeof BrowserFrame>["zoom"] }> = ({ children, zoom }) => (
  <div style={{ position: "absolute", left: BROWSER.left, top: BROWSER.top }}>
    <BrowserFrame width={BROWSER.width} zoom={zoom}>
      {children}
    </BrowserFrame>
  </div>
);

const Side: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: "absolute", right: 48, top: 160, width: 580 }}>{children}</div>
);

// ───────── home screen ─────────
const Home: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const seg = segmentsFor([
    [0.3, l1],
    [3.4, s.dur],
  ]);
  return (
    <AbsoluteFill>
      <Frame
        zoom={[
          { at: 0, x: 640, y: 360, scale: 1 },
          { at: 30, x: 645, y: 430, scale: 1.7 },
          { at: l1 - 20, x: 645, y: 430, scale: 1.7 },
          { at: l1 + 5, x: 760, y: 500, scale: 1.25 },
          { at: s.dur, x: 760, y: 500, scale: 1.25 },
        ]}
      >
        <Still src="stills/home.png" />
        <Footage src="footage/quick.mp4" segments={seg} />
        <Cursor events={quickEv.events} segments={seg} />
      </Frame>
      <Side>
        <StepList
          title="מסך הפתיחה"
          items={[
            { text: "34 זכויות במאגר", sub: "עם מקור רשמי לכל אחת", at: lineAt(s, 0) + 40, icon: "📚" },
            { text: "6 גופים", sub: "קרן הסיוע, ביטוח לאומי, רשות המסים ועוד", at: lineAt(s, 0) + 85, icon: "🏛️" },
            { text: "\"בואו נתחיל\"", sub: "פותח את הבדיקה המהירה", at: l1 + 10, icon: "🚀" },
          ]}
        />
      </Side>
    </AbsoluteFill>
  );
};

// ───────── the 7-question quick check ─────────
const QUESTIONS: [string, string][] = [
  ["ימי מילואים ב-2026", "\"בערך 45 יום\" ← 45"],
  ["מדרג היחידה", "\"גדוד לוחם\" ← מדרג א'+"],
  ["מה עושים ביום-יום", "שכיר/ה"],
  ["מצב משפחתי", "נשוי/אה"],
  ["ילדים עד גיל 14", "2"],
  ["לומדים השנה?", "לא"],
  ["ימי צו 8 במלחמה", "\"בערך 120\" ← 120"],
];

const Quick: React.FC<{ s: SceneT }> = ({ s }) => {
  const seg = segmentsFor([
    [3.2, 0],
    [quickEv.duration - 0.2, s.dur],
  ]);
  const ff = (x: number) => footageToFrame(x, seg) ?? 0;
  const evs = quickEv.events as Ev[];
  const answers = evs.filter((e) => e.type === "answer");
  // each question is "done" at the click that submits it
  const doneAt = answers.map((a) => {
    const submit = evs.find((e) => e.t > a.t && e.type === "click" && e.label !== "msg");
    return ff(submit ? submit.t : a.t) + 6;
  });
  const statusZoom = lineAt(s, 2);
  return (
    <AbsoluteFill>
      <Frame
        zoom={[
          { at: 0, x: 640, y: 360, scale: 1 },
          { at: doneAt[0] - 40, x: 640, y: 360, scale: 1 },
          { at: doneAt[0] - 25, x: 700, y: 540, scale: 1.45 },
          { at: doneAt[1] + 10, x: 700, y: 540, scale: 1.45 },
          { at: doneAt[1] + 30, x: 640, y: 360, scale: 1 },
          { at: statusZoom, x: 640, y: 360, scale: 1 },
          { at: statusZoom + 20, x: 640, y: 40, scale: 1.6 },
          { at: s.dur, x: 640, y: 40, scale: 1.6 },
        ]}
      >
        <Footage src="footage/quick.mp4" segments={seg} />
        <Cursor events={quickEv.events} segments={seg} />
      </Frame>
      <Side>
        <StepList
          title="בדיקה מהירה · 7 שאלות"
          size={28}
          items={QUESTIONS.map(([q, a], i) => ({
            text: q,
            sub: answers[i] ? a : undefined,
            at: answers[i] ? ff(answers[i].t) - 20 : s.dur,
            doneAt: doneAt[i],
          }))}
        />
      </Side>
    </AbsoluteFill>
  );
};

// ───────── the action plan ─────────
const Plan: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const l2 = lineAt(s, 2);
  const form = t(planEv, "click", "הכנת הטופס");
  const seg = segmentsFor([
    [0.4, 0],
    [form - 0.5, l2],
    [form + 9.5, s.dur],
  ]);
  return (
    <AbsoluteFill>
      <Frame>
        <Footage src="footage/plan.mp4" segments={seg} />
        <Cursor events={planEv.events} segments={seg} />
      </Frame>
      <Side>
        <StepList
          title="התוכנית שלי"
          items={[
            { text: "⏰ דחוף", sub: "נסגר ב-31.12.2026", at: l1 + 10, icon: "1" },
            { text: "📝 בקשות להגיש", sub: "כל אחת עם טופס מוכן", at: l1 + 70, icon: "2" },
            { text: "💰 יגיע לבד", sub: "רק לוודא שחשבון הבנק מעודכן", at: l1 + 130, icon: "3" },
            { text: "ℹ️ טוב לדעת", sub: "זכויות לפי חוק", at: l1 + 190, icon: "4" },
            { text: "📝 הכנת הטופס", sub: "הטופס של קרן הסיוע, שדה אחרי שדה, עם ערכים להעתקה", at: l2 + 10, icon: "✍️" },
          ]}
        />
      </Side>
    </AbsoluteFill>
  );
};

// ───────── "כבר הגשתי" ─────────
const Done: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const done = t(planEv, "click", "כבר הגשתי");
  const seg = segmentsFor([
    [done - 1.6, 0],
    [planEv.duration - 0.3, l1 + 40],
  ]);
  const ff = (x: number) => footageToFrame(x, seg) ?? 0;
  return (
    <AbsoluteFill>
      <Frame
        zoom={[
          { at: 0, x: 640, y: 360, scale: 1 },
          { at: ff(done) - 22, x: 760, y: 560, scale: 1.5 },
          { at: ff(done) + 8, x: 760, y: 560, scale: 1.5 },
          { at: ff(done) + 30, x: 640, y: 420, scale: 1.1 },
          { at: l1 + 40, x: 640, y: 420, scale: 1.1 },
          { at: l1 + 60, x: 900, y: 412, scale: 1.7 },
          { at: s.dur, x: 900, y: 412, scale: 1.7 },
        ]}
      >
        <Footage src="footage/plan.mp4" segments={seg} />
        <Cursor events={planEv.events} segments={seg} />
        <Sequence from={l1 + 40} layout="none">
          <Still src="stills/plan-after-done.png" />
        </Sequence>
      </Frame>
      <Side>
        <StepList
          title="כבר הגשתי"
          items={[
            { text: "✓ כבר הגשתי", sub: "לחיצה אחת", at: 8, doneAt: ff(done) + 4 },
            { text: "יוצא מהתוכנית", sub: "עם הודעה קטנה למטה", at: l1, doneAt: l1 + 20 },
            { text: "עובר ל\"כבר טיפלת\"", sub: "אפשר להחזיר בכל רגע", at: l1 + 60, doneAt: l1 + 80 },
          ]}
        />
      </Side>
    </AbsoluteFill>
  );
};

// ───────── extended check + close ─────────
const Outro: React.FC<{ s: SceneT }> = ({ s }) => {
  const end = s.dur - 75;
  return (
    <AbsoluteFill>
      <Sequence durationInFrames={end} layout="none">
        <Frame
          zoom={[
            { at: 0, x: 900, y: 412, scale: 1.7 },
            { at: 30, x: 640, y: 560, scale: 1.6 },
            { at: end, x: 640, y: 560, scale: 1.75 },
          ]}
        >
          <Still src="stills/plan-after-done.png" />
        </Frame>
        <Side>
          <StepList
            title="ומה הלאה?"
            items={[{ text: "🔍 בדיקה מורחבת", sub: "עוד 12 שאלות, כולל החזרים על הוצאות", at: 20 }]}
          />
        </Side>
      </Sequence>
      <Sequence from={end} layout="none">
        <OutroCard at={0} text="בדיקה · תוכנית · כבר הגשתי" />
      </Sequence>
    </AbsoluteFill>
  );
};

