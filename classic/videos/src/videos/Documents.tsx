import React from "react";
import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Background, Captions, ease, Pill, Pop, Soundtrack } from "../components/core";
import { ExplainerBadge, OutroCard, StepList, TitleCard } from "../components/explainer";
import { BrowserFrame, Cursor, Footage, Still } from "../components/media";
import { Scene, segmentsFor } from "../components/scene";
import { C, ltr, mono, rubik } from "../theme";
import { buildTimeline, lineAt, SceneT } from "../timeline";
import docEv from "../../public/footage/doc/events.json";

export const documentsTimeline = buildTimeline("documents", [
  { id: "intro", pre: 0.5, post: 0.6 },
  { id: "upload", post: 0.5 },
  { id: "vision", post: 0.5 },
  { id: "compute", post: 0.6 },
  { id: "update", post: 0.6 },
  { id: "followup", post: 3.2 },
]);

const tEv = (type: string) => docEv.events.find((e) => e.type === type)?.t ?? 0;
const UPLOAD = tEv("upload");
const READ = tEv("read-done");
const FOLLOW = tEv("followups");

const BROWSER = { left: 50, top: 150, width: 1220 };

export const Documents: React.FC = () => {
  const tl = documentsTimeline;
  const S = tl.scenes;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background />
      <Scene s={S.intro}>{(s) => <Intro s={s} />}</Scene>
      {[S.upload, S.vision, S.compute, S.update, S.followup].map((s) => (
        <Sequence key={s.id} from={s.from} durationInFrames={s.dur} layout="none">
          <ExplainerBadge n="ג'" title="קריאת מסמכים" />
        </Sequence>
      ))}
      {/* one continuous browser across the middle scenes */}
      <Sequence from={S.upload.from} durationInFrames={S.followup.from + S.followup.dur - S.upload.from - 75} name="browser">
        <BrowserTrack />
      </Sequence>
      <Scene s={S.upload}>{(s) => <Upload s={s} />}</Scene>
      <Scene s={S.vision}>{(s) => <Vision s={s} />}</Scene>
      <Scene s={S.compute}>{(s) => <Compute s={s} />}</Scene>
      <Scene s={S.update}>{(s) => <Update s={s} />}</Scene>
      <Scene s={S.followup} fadeOut={20}>{(s) => <Followup s={s} />}</Scene>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.11} musicDuck={0.045} />
    </AbsoluteFill>
  );
};

// The browser runs through upload → vision → compute → update → follow-up.
const BrowserTrack: React.FC = () => {
  const S = documentsTimeline.scenes;
  const base = S.upload.from;
  const r = (x: number) => x - base;
  const computeAt = r(S.compute.from);
  const updateAt = r(S.update.from);
  const seg = segmentsFor([
    [UPLOAD - 1.0, 0],
    [UPLOAD + 9, r(S.vision.from)], // reading the file, masking, classifying
    [READ - 0.3, computeAt], // the vision model (sped up)
  ]);
  const seg2 = segmentsFor([
    [READ + 0.6, updateAt],
    [FOLLOW, r(S.followup.from)],
    [docEv.duration - 0.3, r(S.followup.from + S.followup.dur - 75)],
  ]);
  const f = useCurrentFrame();
  const speed0 = ((READ - 0.3 - UPLOAD - 9) * 30) / (computeAt - r(S.vision.from));
  const fast = speed0 >= 1.5 && f >= r(S.vision.from) && f < computeAt;
  const speed = Math.round(speed0);
  const zoom = [
    { at: 0, x: 640, y: 360, scale: 1 },
    { at: 40, x: 640, y: 420, scale: 1.25 },
    { at: computeAt - 10, x: 640, y: 420, scale: 1.25 },
    { at: computeAt + 15, x: 640, y: 200, scale: 1.5 },
    { at: updateAt - 10, x: 640, y: 200, scale: 1.5 },
    { at: updateAt + 15, x: 640, y: 360, scale: 1 },
  ];
  return (
    <div style={{ position: "absolute", left: BROWSER.left, top: BROWSER.top }}>
      <BrowserFrame width={BROWSER.width} zoom={zoom}>
        <Footage src="footage/doc.mp4" segments={seg} />
        <Sequence from={computeAt} durationInFrames={updateAt - computeAt} layout="none">
          <Still src="stills/doc-updated.png" />
        </Sequence>
        <Footage src="footage/doc.mp4" segments={seg2} />
        <Cursor events={docEv.events} segments={seg2} />
      </BrowserFrame>
      {fast ? (
        <div style={{ position: "absolute", top: 70, left: 24 }}>
          <Pill size={28} bg="rgba(19,16,58,.85)">⏩ מואץ ×{ltr(speed)}</Pill>
        </div>
      ) : null}
    </div>
  );
};

const Side: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: "absolute", right: 48, top: 160, width: 580 }}>{children}</div>
);

// The fake form, with the ID numbers blacked out and an optional scan over the table.
const PAPER = { w: 625, h: 318 };
const Paper: React.FC<{ width: number; maskAt?: number; scanAt?: number; scanEnd?: number }> = ({ width, maskAt, scanAt, scanEnd }) => {
  const f = useCurrentFrame();
  const k = width / PAPER.w;
  const bars = [
    { x: 330, y: 105, w: 56, h: 17 }, // ID number
    { x: 124, y: 104, w: 56, h: 18 }, // personal number
  ];
  const m = maskAt === undefined ? 0 : ease(f, maskAt, maskAt + 18);
  const scan = scanAt === undefined ? -1 : interpolate(f, [scanAt, scanEnd ?? scanAt + 90], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cols = [
    { x: 405, w: 108, label: "מתאריך" },
    { x: 298, w: 107, label: "עד תאריך" },
    { x: 190, w: 108, label: "מספר ימים" },
  ];
  return (
    <div style={{ position: "relative", width, height: PAPER.h * k, borderRadius: 14, overflow: "hidden", boxShadow: "0 30px 70px rgba(0,0,0,.35)" }}>
      <Img src={staticFile("stills/fake-3010-paper.jpg")} style={{ width, height: PAPER.h * k }} />
      {bars.map((b, i) => (
        <div key={i} style={{ position: "absolute", left: b.x * k, top: b.y * k, width: b.w * k * m, height: b.h * k, background: "#111", borderRadius: 3 }} />
      ))}
      {scan >= 0 && scan < 1 ? (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: (133 + scan * 100) * k,
            height: 6,
            background: C.tealLight,
            boxShadow: `0 0 24px 8px ${C.tealLight}`,
            opacity: 0.85,
          }}
        />
      ) : null}
      {scan >= 0
        ? cols.map((c, i) => (
            <div
              key={c.label}
              style={{
                position: "absolute",
                left: c.x * k,
                top: 133 * k,
                width: c.w * k,
                height: 100 * k,
                border: `3px solid ${C.violet}`,
                background: "rgba(124,58,237,.12)",
                borderRadius: 6,
                opacity: ease(f, (scanAt ?? 0) + 20 + i * 15, (scanAt ?? 0) + 30 + i * 15),
              }}
            />
          ))
        : null}
    </div>
  );
};

// ───────── scenes ─────────
const Intro: React.FC<{ s: SceneT }> = () => {
  const f = useCurrentFrame();
  const swap = ease(f, 70, 90);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: 1 - swap }}>
        <TitleCard n="ג'" title="קריאת מסמכים" subtitle="מטופס 3010 לזכויות, לבד" chips={[]} chipsAt={0} />
      </AbsoluteFill>
      {f > 65 ? (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 30, opacity: swap }}>
          <div style={{ transform: `rotate(-3deg) scale(${0.9 + 0.1 * swap})` }}>
            <Paper width={1180} />
          </div>
          <Pop delay={80}>
            <Pill size={38} bg={C.violet}>📄 טופס 3010 · אישור על שירות מילואים (דוגמה עם פרטים בדויים)</Pill>
          </Pop>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

const Upload: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  return (
    <Side>
      <StepList
        title="מעלים את הטופס"
        size={30}
        items={[
          { text: "📎 לוחצים על האטב", sub: "תמונה, סריקה או PDF", at: 10, doneAt: 50 },
          { text: "הקובץ נקרא בדפדפן", sub: "לא נשלח שום דבר עדיין", at: l1, doneAt: l1 + 50 },
          { text: "מספרי זהות מושחרים", sub: "בתמונה עצמה, לפני השליחה", at: l1 + 60, doneAt: l1 + 110 },
        ]}
      />
      <div style={{ marginTop: 26 }}>
        <Pop delay={l1 + 55}>
          <Paper width={580} maskAt={l1 + 80} />
        </Pop>
      </div>
    </Side>
  );
};

const Vision: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  return (
    <Side>
      <StepList
        title="מודל ראייה קורא את הטבלה"
        size={30}
        items={[
          { text: "מזהה את סוג המסמך", sub: "\"נראה כמו: מסמך ביטוח לאומי\"", at: 6, doneAt: 60 },
          { text: "שולח את התמונה המושחרת", sub: "ל-Workers AI, מודל עם ראייה", at: 40, doneAt: l1 },
          { text: "קורא כל שורה", sub: "מתאריך · עד תאריך · מספר ימים", at: l1, icon: "👁️" },
        ]}
      />
      <div style={{ marginTop: 26 }}>
        <Pop delay={l1 - 10}>
          <Paper width={580} maskAt={-30} scanAt={l1 + 5} scanEnd={l1 + 110} />
        </Pop>
      </div>
    </Side>
  );
};

const Compute: React.FC<{ s: SceneT }> = ({ s }) => {
  const f = useCurrentFrame();
  const l1 = lineAt(s, 1);
  return (
    <Side>
      <StepList
        title="החישוב: בדפדפן, לא במודל"
        size={29}
        items={[
          { text: "ימים בכל שנה", at: 20, icon: "📅" },
          { text: "הרצף הארוך ביותר", at: 60, icon: "📏" },
          { text: "ימי צו 8 במלחמה", sub: "7.10.23 עד 31.12.25", at: 100, icon: "8" },
        ]}
      />
      {f >= l1 - 4 ? (
        <Pop delay={l1} style={{ marginTop: 22 }}>
          <div style={{ background: "rgba(255,255,255,.95)", borderRadius: 22, padding: "18px 22px", color: C.ink, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
            <div style={{ fontSize: 22, color: C.muted, fontWeight: 600 }}>שורת סיכום / טווח כולל</div>
            <div style={{ fontFamily: mono, fontSize: 28, direction: "ltr", textAlign: "right", fontWeight: 700, margin: "6px 0" }}>
              <span style={{ textDecoration: "line-through", textDecorationColor: C.red, textDecorationThickness: 3 }}>7.10.23 → 16.11.26</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 700 }}>✗ לא נספר כשירות רצוף</div>
            <div style={{ fontSize: 26, fontWeight: 700, color: C.teal, marginTop: 4 }}>💬 דיסקית שואלת כמה ימים היו בכל שנה</div>
          </div>
        </Pop>
      ) : null}
    </Side>
  );
};

const Update: React.FC<{ s: SceneT }> = () => (
  <Side>
    <StepList
      title="הפרטים מתעדכנים לבד"
      size={30}
      items={[
        { text: "עדכנתי אצלך", sub: "ימי שמ\"פ, רצף, צו 8", at: 4, doneAt: 30 },
        { text: "✨ זכויות חדשות נפתחו", sub: "בזכות המסמך", at: 40, doneAt: 70 },
      ]}
    />
  </Side>
);

const Followup: React.FC<{ s: SceneT }> = ({ s }) => {
  const end = s.dur - 75;
  return (
    <AbsoluteFill>
      <Sequence durationInFrames={end} layout="none">
        <Side>
          <StepList
            title="ואז: רק מה שחסר"
            size={30}
            items={[
              { text: "\"צריכה עוד כמה פרטים קצרים\"", sub: "בלי לשאול שוב מה שכבר ידוע", at: 4 },
              { text: "התוכנית מושלמת", at: end - 50, doneAt: end - 30 },
            ]}
          />
        </Side>
      </Sequence>
      <Sequence from={end} layout="none">
        <OutroCard at={0} text="מעלים · קוראים · מתעדכן" />
      </Sequence>
    </AbsoluteFill>
  );
};
