// Explainer E: the architecture document, section by section, narrated by Dorian (ElevenLabs).
// Each section = a numbered title + key points that appear with the narration (right, RTL)
// + one visual for that section (left).
import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { Background, Captions, ease, H1, Kicker, Logo, Pill, Pop, Soundtrack } from "../components/core";
import { ExplainerBadge, OutroCard, StepList } from "../components/explainer";
import { C, ltr, mono, rubik, SITE_URL } from "../theme";
import { buildTimeline, lineAt, SceneT } from "../timeline";

export const archDocTimeline = buildTimeline("archDoc", [
  { id: "intro", pre: 1.2, post: 0.8 },
  { id: "overview", post: 0.8 },
  { id: "picture", post: 0.8 },
  { id: "browser", post: 0.8 },
  { id: "server", post: 0.8 },
  { id: "ai", post: 0.8 },
  { id: "docs", post: 0.8 },
  { id: "privacy", post: 0.8 },
  { id: "kb", post: 0.8 },
  { id: "dev", post: 0.8 },
  { id: "limits", post: 0.8 },
  { id: "outro", post: 3.5 },
]);

const SECTIONS: { id: string; title: string; points: string[] }[] = [
  { id: "overview", title: "סקירה", points: ["סוכנת בשיחה קצרה", "7 שאלות ← תוכנית פעולה", "ארבעה עקרונות", "זכאות = כללים בקוד", "הפרטים אצל המשתמש", "חינם · מקור לכל זכות"] },
  { id: "picture", title: "תמונה כללית", points: ["שלוש שכבות", "דפדפן", "Worker של Cloudflare", "Workers AI", "ההגשה – בידי המשרת"] },
  { id: "browser", title: "צד הדפדפן", points: ["בלי framework, בלי build", "שיחה, תוכנית וכללים", "השאלה שפותחת הכי הרבה", "עברית חופשית – בלי AI", "localStorage בלבד"] },
  { id: "server", title: "השרת", points: ["Worker אחד, לא שומר כלום", "שלוש נקודות קצה", "הפרומפט נבנה בשרת", "סינון קלט ופלט"] },
  { id: "ai", title: "AI", points: ["Gemma 4 – נבחר מתוך 11", "Mistral ו-Llama כגיבוי", "עונה רק מתוך העובדות", "כ-200 שאלות ביום", "בלי AI – הכל ממשיך לעבוד"] },
  { id: "docs", title: "קריאת מסמכים", points: ["טופס 3010", "השחרה בדפדפן", "מודל ראייה קורא את הטבלה", "בדיקת עקביות", "החישוב – בקוד", "תאריך לא מושחר לעולם"] },
  { id: "privacy", title: "פרטיות", points: ["הקובץ נשאר בדפדפן", "רק אחרי הסתרה · בלי ת\"ז", "הגשה מודרכת"] },
  { id: "kb", title: "מאגר הידע", points: ["34 זכויות בקוד", "חסר מידע ← \"ייתכן\"", "עדכון: קוד, תאריך, בדיקות"] },
  { id: "dev", title: "פיתוח ופריסה", points: ["29 בדיקות + שרת מקומי", "GitHub ← אישור ← אוויר"] },
  { id: "limits", title: "מגבלות והמשך", points: ["המידע מתיישן", "AI קצר · דפדפן אחד", "קישור אישי · תזכורות"] },
];

export const ArchDoc: React.FC = () => {
  const tl = archDocTimeline;
  const S = tl.scenes;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background variant="night" />
      <Sequence from={0} durationInFrames={S.intro.from + S.intro.dur + 8} layout="none">
        <Intro scene={S.intro} />
      </Sequence>
      {SECTIONS.map((sec, i) => {
        const s = S[sec.id];
        return (
          <Sequence key={sec.id} from={s.from} durationInFrames={s.dur + 8} layout="none">
            <Section n={i + 1} title={sec.title} points={sec.points} scene={s} />
          </Sequence>
        );
      })}
      <Sequence from={S.outro.from} layout="none">
        <OutroCard at={0} text="מסמך הארכיטקטורה" />
        <Pop delay={18} style={{ position: "absolute", bottom: 210, width: "100%", display: "flex", justifyContent: "center" }}>
          <Pill size={36}>{ltr(SITE_URL)}</Pill>
        </Pop>
      </Sequence>
      <Sequence from={S.intro.from + S.intro.dur} durationInFrames={S.outro.from - S.intro.from - S.intro.dur} layout="none">
        <ExplainerBadge n="ה'" title="מסמך הארכיטקטורה" />
      </Sequence>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.09} musicDuck={0.035} />
    </AbsoluteFill>
  );
};

// ───────── opening: the document's title and its chapters ─────────
const Intro: React.FC<{ scene: SceneT }> = ({ scene }) => {
  const f = useCurrentFrame();
  const chipsAt = scene.from + lineAt(scene, 1); // the chapters pop in with the second line
  const out = interpolate(f, [scene.from + scene.dur - 6, scene.from + scene.dur + 8], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 24, opacity: out, paddingBottom: 120 }}>
      <Pop delay={4}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <Logo size={110} draw={ease(f, 8, 30)} />
          <div style={{ fontSize: 36, color: "rgba(255,255,255,.8)", fontWeight: 700 }}>זכויות במילואים · הסבר ה'</div>
        </div>
      </Pop>
      <Pop delay={10}>
        <H1 size={120}>מסמך הארכיטקטורה</H1>
      </Pop>
      <Pop delay={16}>
        <div style={{ fontSize: 42, color: C.amberLight, fontWeight: 600 }}>איך הכל בנוי, ואיך הכל עובד</div>
      </Pop>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 14, maxWidth: 1500, marginTop: 26 }}>
        {SECTIONS.map((s, i) => (
          <Pop key={s.id} delay={chipsAt + i * 5} from={16}>
            <div style={chip}>
              <span style={{ ...num, background: PALETTE[i % PALETTE.length] }}>{i + 1}</span>
              {s.title}
            </div>
          </Pop>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const PALETTE = [C.teal, C.violet, C.amber, C.cyan];
const chip: React.CSSProperties = {
  fontSize: 30, fontWeight: 700, color: "#fff", background: "rgba(255,255,255,.12)", border: "1.5px solid rgba(255,255,255,.22)",
  borderRadius: 18, padding: "10px 20px", display: "flex", gap: 12, alignItems: "center",
};
const num: React.CSSProperties = {
  width: 40, height: 40, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 22,
};

// ───────── one section: title + points (right), visual (left) ─────────
const Section: React.FC<{ n: number; title: string; points: string[]; scene: SceneT }> = ({ n, title, points, scene }) => {
  const f = useCurrentFrame();
  const at = (i: number) => lineAt(scene, i);
  const o = interpolate(f, [0, 10, scene.dur - 2, scene.dur + 8], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  // Points: one per narration line; extra lines (more lines than points) reuse the last start.
  const items = points.map((p, i) => ({ text: p, at: at(Math.min(i, scene.lines.length - 1)) + (i >= scene.lines.length ? 12 : 0) }));
  return (
    <AbsoluteFill style={{ opacity: o }}>
      <div style={{ position: "absolute", top: 150, right: 90, width: 760 }}>
        <Pop delay={0}>
          <Kicker color={C.amberLight}>חלק {n} מתוך 10</Kicker>
        </Pop>
        <Pop delay={4}>
          <H1 size={84} style={{ textAlign: "right", marginTop: 6, marginBottom: 30 }}>{title}</H1>
        </Pop>
        <StepList items={items} width={760} size={32} />
      </div>
      <div style={{ position: "absolute", top: 170, left: 90, width: 860, height: 640, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Visual id={scene.id} at={at} />
      </div>
    </AbsoluteFill>
  );
};

// line-driven highlight: true from line i's start until line j's start
const useOn = (at: (i: number) => number) => {
  const f = useCurrentFrame();
  return (from: number, to?: number) => f >= at(from) - 4 && (to === undefined || f < at(to) - 4);
};

const Visual: React.FC<{ id: string; at: (i: number) => number }> = ({ id, at }) => {
  switch (id) {
    case "overview": return <Principles at={at} />;
    case "picture": return <Layers at={at} />;
    case "browser": return <Files at={at} />;
    case "server": return <Endpoints at={at} />;
    case "ai": return <Models at={at} />;
    case "docs": return <DocPipeline at={at} />;
    case "privacy": return <PrivacyTable at={at} />;
    case "kb": return <KbFiles at={at} />;
    case "dev": return <DevFlow at={at} />;
    case "limits": return <Limits at={at} />;
    default: return null;
  }
};

const Box: React.FC<{ on?: boolean; color?: string; children: React.ReactNode; style?: React.CSSProperties }> = ({ on, color = C.teal, children, style }) => (
  <div
    style={{
      borderRadius: 22, padding: "18px 24px", color: "#fff", direction: "rtl",
      background: on ? `${color}33` : "rgba(255,255,255,.07)",
      border: `2px solid ${on ? color : "rgba(255,255,255,.16)"}`,
      boxShadow: on ? `0 0 40px ${color}55` : "none",
      transform: `scale(${on ? 1.03 : 1})`,
      ...style,
    }}
  >
    {children}
  </div>
);
const Code: React.FC<{ children: React.ReactNode; size?: number }> = ({ children, size = 30 }) => (
  <span style={{ fontFamily: mono, fontSize: size, direction: "ltr", unicodeBidi: "isolate" }}>{children}</span>
);
const Sub: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ fontSize: 24, opacity: 0.78, marginTop: 6 }}>{children}</div>
);

// 1. four principles
const Principles: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const P = [
    { t: "כללים בקוד", s: "ה-AI לא מחליט מי זכאי", line: 3, c: C.teal },
    { t: "הפרטים אצלך", s: "בלי מסד נתונים ובלי חשבונות", line: 4, c: C.violet },
    { t: "חינם לגמרי", s: "Cloudflare + Workers AI", line: 5, c: C.amber },
    { t: "מקור לכל זכות", s: "ותאריך בדיקה", line: 5, c: C.cyan },
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, width: 820, direction: "rtl" }}>
      {P.map((p, i) => (
        <Pop key={p.t} delay={at(2) + i * 6}>
          <Box on={on(p.line, p.line + 1)} color={p.c} style={{ height: 170 }}>
            <div style={{ fontSize: 44, fontWeight: 800, color: p.c }}>{i + 1}</div>
            <div style={{ fontSize: 36, fontWeight: 800 }}>{p.t}</div>
            <Sub>{p.s}</Sub>
          </Box>
        </Pop>
      ))}
    </div>
  );
};

// 2. browser → worker → AI
const Layers: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const f = useCurrentFrame();
  const on = useOn(at);
  const L = [
    { t: "דפדפן", s: "שיחה · מנוע זכאות · זיכרון", line: 1, c: C.teal },
    { t: "Worker", s: "מגיש את האתר ומתווך ל-AI", line: 2, c: C.violet },
    { t: "Workers AI", s: "מודלים חינמיים", line: 3, c: C.amber },
  ];
  const arrow = (i: number) => ease(f, at(i + 2), at(i + 2) + 20);
  return (
    <div style={{ width: 860, direction: "rtl" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 0 }}>
        {L.map((l, i) => (
          <React.Fragment key={l.t}>
            <Pop delay={at(Math.max(1, l.line)) - 6}>
              <Box on={on(l.line, l.line + 1)} color={l.c} style={{ width: 230, height: 230, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
                <div style={{ fontSize: 38, fontWeight: 800, color: l.c }}>{l.t}</div>
                <Sub>{l.s}</Sub>
              </Box>
            </Pop>
            {i < 2 ? (
              <div style={{ width: 80, height: 6, margin: "0 6px", background: `linear-gradient(to left, ${C.tealLight} ${arrow(i) * 100}%, transparent 0)`, borderRadius: 3 }} />
            ) : null}
          </React.Fragment>
        ))}
      </div>
      <Pop delay={at(4)}>
        <Box on={on(4)} color={C.amberLight} style={{ marginTop: 34, textAlign: "center", fontSize: 32, fontWeight: 700 }}>
          📝 טפסי קרן הסיוע – המשרת ממלא וחותם בעצמו
        </Box>
      </Pop>
    </div>
  );
};

// 3. browser files
const Files: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const F = [
    { n: "app.js", s: "שיחה · תוכנית · מעקב", line: 1 },
    { n: "engine.js", s: "כללי הזכאות · השאלה הבאה", line: 2 },
    { n: "nlu.js", s: "עברית חופשית, בלי AI", line: 3 },
    { n: "docs.js", s: "קבצים · OCR · השחרה", line: -1 },
    { n: "service.js", s: "סבבים ← ימים", line: -1 },
    { n: "localStorage", s: "כל התשובות, רק אצלך", line: 4 },
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, width: 840 }}>
      {F.map((x, i) => (
        <Pop key={x.n} delay={at(0) + 10 + i * 5}>
          <Box on={x.line >= 0 && (x.line === 1 ? on(1, 3) : on(x.line, x.line + 1))} color={C.tealLight} style={{ padding: "16px 22px" }}>
            <Code size={32}>{x.n}</Code>
            <Sub>{x.s}</Sub>
          </Box>
        </Pop>
      ))}
    </div>
  );
};

// 4. endpoints
const Endpoints: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const E = [
    { p: "POST /api/ask", s: "שאלה חופשית → תשובה + הצעות" },
    { p: "POST /api/analyze", s: "טקסט מסמך → עובדות ומסקנות" },
    { p: "POST /api/read-service", s: "תמונה → סבבי שירות" },
  ];
  return (
    <div style={{ width: 820, display: "flex", flexDirection: "column", gap: 20 }}>
      <Pop delay={at(0)}>
        <Box on={on(0, 1)} color={C.violet} style={{ textAlign: "center", fontSize: 34, fontWeight: 800 }}>
          <Code size={34}>src/worker.js</Code> · בלי מסד נתונים
        </Box>
      </Pop>
      {E.map((e, i) => (
        <Pop key={e.p} delay={at(1) + i * 8}>
          <Box on={on(1, 2)} color={C.tealLight}>
            <Code size={30}>{e.p}</Code>
            <Sub>{e.s}</Sub>
          </Box>
        </Pop>
      ))}
      <Pop delay={at(2)}>
        <div style={{ display: "flex", gap: 16, justifyContent: "center" }}>
          <Pill bg={on(2, 3) ? `${C.amber}55` : undefined} size={28}>🔒 פרומפט בשרת</Pill>
          <Pill bg={on(3) ? `${C.amber}55` : undefined} size={28}>🧹 ניקוי קלט ופלט</Pill>
        </div>
      </Pop>
    </div>
  );
};

// 5. models + quota
const Models: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const f = useCurrentFrame();
  const on = useOn(at);
  const M = [
    { n: "Gemma 4", s: "ראשי · Google", line: 0, c: C.teal },
    { n: "Mistral Small 3.1", s: "גיבוי", line: 1, c: C.violetSoft },
    { n: "Llama 4 Scout", s: "גיבוי", line: 1, c: C.violetSoft },
  ];
  const fill = ease(f, at(3), at(3) + 40);
  return (
    <div style={{ width: 820, display: "flex", flexDirection: "column", gap: 18 }}>
      {M.map((m, i) => (
        <Pop key={m.n} delay={at(m.line) + i * 6}>
          <Box on={on(m.line, m.line + 1)} color={m.c} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Code size={34}>{m.n}</Code>
            <span style={{ fontSize: 26, opacity: 0.85 }}>{m.s}</span>
          </Box>
        </Pop>
      ))}
      <Pop delay={at(2)}>
        <Box on={on(2, 3)} color={C.amber} style={{ fontSize: 28, fontWeight: 700, textAlign: "center" }}>
          עונה רק מתוך העובדות בפרומפט · לא סותר את המנוע
        </Box>
      </Pop>
      <Pop delay={at(3)}>
        <div style={{ background: "rgba(255,255,255,.08)", borderRadius: 18, padding: "16px 22px", color: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, fontWeight: 700 }}>
            <span>מכסה חינמית יומית</span>
            <span>כ-{Math.round(200 * fill)} שאלות ביום</span>
          </div>
          <div style={{ height: 16, borderRadius: 8, background: "rgba(255,255,255,.12)", marginTop: 10, overflow: "hidden" }}>
            <div style={{ width: `${fill * 100}%`, height: "100%", background: `linear-gradient(to left, ${C.teal}, ${C.amber})`, marginRight: 0, marginLeft: "auto" }} />
          </div>
        </div>
      </Pop>
    </div>
  );
};

// 6. document pipeline
const DocPipeline: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const steps = [
    { t: "📄 טופס 3010", line: 0 },
    { t: "⬛ השחרת מספרי זהות – בדפדפן", line: 1 },
    { t: "👁️ מודל ראייה קורא את הטבלה", line: 2 },
    { t: "✔️ בדיקת עקביות → קריאה חוזרת", line: 3 },
    { t: "🧮 ימים בכל שנה · צו 8 – בקוד", line: 4 },
  ];
  return (
    <div style={{ width: 800, display: "flex", flexDirection: "column", gap: 12 }}>
      {steps.map((s) => (
        <Pop key={s.t} delay={at(s.line)}>
          <Box on={on(s.line, s.line + 1)} color={C.tealLight} style={{ fontSize: 30, fontWeight: 700, padding: "14px 22px" }}>{s.t}</Box>
        </Pop>
      ))}
      <Pop delay={at(5)}>
        <Box on={on(5)} color={C.amber} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 18, fontSize: 30, fontWeight: 700 }}>
          <Code size={30}>020512024</Code>
          <span>←</span>
          <Code size={30}>02/05/2024</Code>
          <span style={{ fontSize: 26 }}>תאריך, לא ת"ז</span>
        </Box>
      </Pop>
    </div>
  );
};

// 7. what goes where
const PrivacyTable: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const R = [
    { a: "הקובץ עצמו", b: "לא נשלח", ok: true, line: 0 },
    { a: "התשובות והשיחה", b: "לא נשלח", ok: true, line: 0 },
    { a: "טקסט / תמונה", b: "רק אחרי הסתרה", ok: false, line: 1 },
    { a: "תעודת זהות", b: "לא נאספת אף פעם", ok: true, line: 1 },
    { a: "הגשה וחתימה", b: "המשרת, בעצמו", ok: true, line: 2 },
  ];
  return (
    <div style={{ width: 800, display: "flex", flexDirection: "column", gap: 12 }}>
      {R.map((r) => (
        <Pop key={r.a} delay={at(r.line) + 4}>
          <Box on={on(r.line, r.line + 1)} color={r.ok ? C.teal : C.amber} style={{ display: "flex", justifyContent: "space-between", fontSize: 30, fontWeight: 700, padding: "14px 24px" }}>
            <span>{r.a}</span>
            <span style={{ color: r.ok ? C.tealLight : C.amberLight }}>{r.b}</span>
          </Box>
        </Pop>
      ))}
    </div>
  );
};

// 8. knowledge-base files
const KbFiles: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const f = useCurrentFrame();
  const on = useOn(at);
  const count = Math.round(34 * ease(f, at(0), at(0) + 30));
  const files = ["rights.js", "fields.js", "forms.js", "sources.js"];
  return (
    <div style={{ width: 820, display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
      <Pop delay={at(0)}>
        <div style={{ fontSize: 150, fontWeight: 800, color: C.tealLight, lineHeight: 1 }}>{count}</div>
        <div style={{ fontSize: 34, color: "#fff", textAlign: "center", fontWeight: 700 }}>זכויות, כל אחת עם כלל ומקור</div>
      </Pop>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, width: 760 }}>
        {files.map((x, i) => (
          <Pop key={x} delay={at(0) + 20 + i * 5}>
            <Box on={on(2) && (x === "rights.js" || x === "sources.js")} color={C.amber} style={{ textAlign: "center" }}>
              <Code size={30}>public/kb/{x}</Code>
            </Box>
          </Pop>
        ))}
      </div>
      <Pop delay={at(1)}>
        <Pill size={30} bg={on(1, 2) ? `${C.violet}66` : undefined}>תנאי חסר ← "ייתכן" + השאלה הבאה</Pill>
      </Pop>
    </div>
  );
};

// 9. change pipeline
const DevFlow: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const steps = [
    { t: "npm test", s: "29 בדיקות", line: 0 },
    { t: "wrangler dev", s: "שרת מקומי", line: 0 },
    { t: "git push", s: "GitHub", line: 1 },
    { t: "wrangler deploy", s: "אחרי אישור", line: 1 },
  ];
  return (
    <div style={{ width: 820, display: "flex", flexDirection: "column", gap: 14 }}>
      {steps.map((s, i) => (
        <Pop key={s.t} delay={at(s.line) + i * 8}>
          <Box on={on(s.line, s.line + 1)} color={C.tealLight} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Code size={32}>{s.t}</Code>
            <span style={{ fontSize: 28, fontWeight: 700 }}>{s.s}</span>
          </Box>
        </Pop>
      ))}
    </div>
  );
};

// 10. limits and ideas
const Limits: React.FC<{ at: (i: number) => number }> = ({ at }) => {
  const on = useOn(at);
  const L = [
    { t: "⏳ המידע מתיישן – עדכון בסוף דצמבר", line: 0, c: C.amber },
    { t: "💬 AI חינמי: נכון אבל קצר", line: 1, c: C.amber },
    { t: "💻 הפרטים בדפדפן אחד", line: 1, c: C.amber },
    { t: "🔗 קישור אישי למכשיר אחר", line: 2, c: C.teal },
    { t: "⏰ תזכורות לפני מועדי הגשה", line: 2, c: C.teal },
  ];
  return (
    <div style={{ width: 800, display: "flex", flexDirection: "column", gap: 14 }}>
      {L.map((l, i) => (
        <Pop key={l.t} delay={at(l.line) + (i % 2) * 8}>
          <Box on={on(l.line, l.line + 1)} color={l.c} style={{ fontSize: 30, fontWeight: 700 }}>{l.t}</Box>
        </Pop>
      ))}
    </div>
  );
};
