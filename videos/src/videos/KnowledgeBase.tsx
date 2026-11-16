import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { Background, Captions, ease, Pop, Soundtrack } from "../components/core";
import { ExplainerBadge, OutroCard, StepList, TitleCard } from "../components/explainer";
import { Scene } from "../components/scene";
import { C, mono, rubik } from "../theme";
import { buildTimeline, lineAt, SceneT } from "../timeline";

export const knowledgeBaseTimeline = buildTimeline("knowledgeBase", [
  { id: "intro", pre: 0.5, post: 0.8 },
  { id: "shape", post: 0.6 },
  { id: "check", post: 0.6 },
  { id: "rest", post: 0.6 },
  { id: "related", post: 0.6 },
  { id: "ship", post: 3.4 },
]);

// A real entry from public/kb/rights.js (amount body shortened).
const RIGHTS_JS = [
  "export const RIGHTS = [",
  "  {",
  "    id: 'vacation_voucher',",
  "    title: 'שובר נופש 2026 (45+ ימים)',",
  "    category: 'automatic', provider: 'צה\"ל', claim: 'auto',",
  "    summary: '45 ימי שירות לפחות ב-2026 בכל סוג צו…',",
  "    check: (p) => [atLeast(p, 'days2026', 45, '45 ימי שירות ב-2026')],",
  "    amount: (p) => { /* לפי מדרג וילדים עד 14 */ },",
  "    steps: () => ['השובר מונפק אוטומטית…'],",
  "    documents: () => [],",
  "    deadline: 'מימוש עד 31.12.2028',",
  "    sources: [S.policy2026],",
  "  },",
  "  // …עוד 33 זכויות",
  "];",
];
const SOURCES_JS = [
  "// public/kb/sources.js",
  "// `checked` is the date the facts were last verified.",
  "export const CHECKED = '2026-11-14';",
  "",
  "export const SOURCES = {",
  "  policy2026: {",
  "    title: 'אתר המילואים: מדיניות 2026',",
  "    url: 'https://www.miluim.idf.il/…',",
  "  },",
];
const FORMS_JS = [
  "// public/kb/forms.js: the Keren forms, field by field",
  "//   you · fixed · profile · amount · text · file · check · sign",
  "const IDENTITY = [",
  "  { label: 'תעודת זהות', kind: 'you', required: true },",
  "  { label: 'שם מלא', kind: 'you', required: true },",
  "  …",
  "];",
];

const highlight = (line: string) => {
  const re = /('(?:[^'\\]|\\.)*'|\/\/.*$|\/\*.*?\*\/|\b[a-zA-Z_]\w*(?=:)|\b(?:const|export|return)\b|=>|\b\d+(?:\.\d+)?\b)/g;
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(<span key={i++}>{line.slice(last, m.index)}</span>);
    const t = m[0];
    const color = t.startsWith("//") || t.startsWith("/*")
      ? "#7f88a8"
      : t.startsWith("'")
        ? "#86efac"
        : /^(const|export|return|=>)$/.test(t)
          ? "#c4b5fd"
          : /^\d/.test(t)
            ? "#fbbf24"
            : "#67e8f9";
    out.push(
      <span key={i++} style={{ color, unicodeBidi: t.startsWith("'") ? "isolate" : undefined }}>
        {t}
      </span>,
    );
    last = m.index + t.length;
  }
  if (last < line.length) out.push(<span key={i++}>{line.slice(last)}</span>);
  return out;
};

const Editor: React.FC<{ file: string; lines: string[]; hl: [number, number] | null; width?: number }> = ({ file, lines, hl, width = 1180 }) => (
  <div style={{ width, borderRadius: 24, overflow: "hidden", boxShadow: "0 40px 100px rgba(0,0,0,.5)", background: "#12142b", border: "1.5px solid rgba(255,255,255,.12)" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 20px", background: "#1b1e3d", direction: "ltr" }}>
      {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
        <div key={c} style={{ width: 14, height: 14, borderRadius: "50%", background: c }} />
      ))}
      <div style={{ marginLeft: 18, fontFamily: mono, fontSize: 22, color: "#c7cbe6", background: "#12142b", padding: "6px 16px", borderRadius: 10 }}>{file}</div>
    </div>
    <div style={{ padding: "18px 0", direction: "ltr" }}>
      {lines.map((l, i) => {
        const on = hl ? i >= hl[0] && i <= hl[1] : true;
        return (
          <div
            key={i}
            style={{
              display: "flex",
              fontFamily: mono,
              fontSize: 24,
              lineHeight: "40px",
              color: "#e6e8f5",
              opacity: on ? 1 : 0.35,
              background: hl && on ? "rgba(124,58,237,.28)" : "transparent",
              borderLeft: hl && on ? `5px solid ${C.amber}` : "5px solid transparent",
              whiteSpace: "pre",
            }}
          >
            <span style={{ width: 56, textAlign: "right", paddingRight: 18, color: "#545b80" }}>{i + 1}</span>
            <span>{highlight(l)}</span>
          </div>
        );
      })}
    </div>
  </div>
);

const Terminal: React.FC<{ at: number; deployAt: number }> = ({ at, deployAt }) => {
  const f = useCurrentFrame();
  const typed = (s: string, start: number) => s.slice(0, Math.max(0, Math.floor((f - start) / 1.6)));
  const t1 = "npm test";
  const t2 = "npm run deploy";
  const show = (from: number) => f >= from;
  const row = (c: React.ReactNode, color = "#e6e8f5") => <div style={{ color, whiteSpace: "pre" }}>{c}</div>;
  return (
    <div style={{ width: 1180, borderRadius: 24, overflow: "hidden", background: "#0b0d1f", boxShadow: "0 40px 100px rgba(0,0,0,.5)", border: "1.5px solid rgba(255,255,255,.12)" }}>
      <div style={{ padding: "14px 20px", background: "#1b1e3d", fontFamily: mono, fontSize: 22, color: "#c7cbe6", direction: "ltr" }}>Terminal · miluim-rights-agent</div>
      <div style={{ padding: 26, fontFamily: mono, fontSize: 27, lineHeight: 1.55, direction: "ltr" }}>
        {row(<>
          <span style={{ color: C.tealLight }}>$ </span>
          {typed(t1, at)}
        </>)}
        {show(at + 30) ? row("✔ a summary range on a 3010 is not counted as continuous", "#86efac") : null}
        {show(at + 42) ? row("ℹ tests 29   ℹ pass 29   ℹ fail 0", "#86efac") : null}
        {show(deployAt) ? (
          <div style={{ marginTop: 16 }}>
            {row(<>
              <span style={{ color: C.tealLight }}>$ </span>
              {typed(t2, deployAt)}
            </>)}
          </div>
        ) : null}
        {show(deployAt + 36) ? row("Uploaded miluim-rights", "#c7cbe6") : null}
        {show(deployAt + 50) ? row("Deployed miluim-rights → miluim-rights.dvir-elbaz.workers.dev", "#86efac") : null}
      </div>
    </div>
  );
};

export const KnowledgeBase: React.FC = () => {
  const tl = knowledgeBaseTimeline;
  const S = tl.scenes;
  const f = useCurrentFrame();
  // which file / which lines are highlighted, by scene
  const inScene = (id: string) => f >= S[id].from && f < S[id].from + S[id].dur;
  const relLine1 = S.related.lines[1]?.from ?? S.related.from;
  let file = "public/kb/rights.js";
  let lines = RIGHTS_JS;
  let hl: [number, number] | null = null;
  if (inScene("shape")) hl = [2, 4];
  if (inScene("check")) hl = [6, 6];
  if (inScene("rest")) hl = [7, 11];
  if (inScene("related")) {
    if (f < relLine1) {
      file = "public/kb/sources.js";
      lines = SOURCES_JS;
      hl = [2, 2];
    } else {
      file = "public/kb/forms.js";
      lines = FORMS_JS;
      hl = [2, 5];
    }
  }
  const editorOn = f >= S.intro.lines[0].from + 70 && f < S.ship.from;
  const editorIn = ease(f, S.intro.lines[0].from + 70, S.intro.lines[0].from + 90);
  const swap = inScene("related") ? interpolate((f - S.related.from) % 1e9, [0, 10], [0.6, 1], { extrapolateRight: "clamp" }) : 1;
  return (
    <AbsoluteFill style={{ fontFamily: rubik, direction: "rtl" }}>
      <Background variant="night" />
      <Sequence durationInFrames={S.intro.lines[0].from + 80} layout="none">
        <TitleCard n="ד'" title="עדכון מאגר הזכויות" subtitle="קובץ אחד, שתי פקודות" chips={[]} chipsAt={0} />
      </Sequence>
      <Sequence from={S.intro.from + S.intro.dur} layout="none">
        <ExplainerBadge n="ד'" title="עדכון מאגר הזכויות" />
      </Sequence>
      {editorOn ? (
        <div style={{ position: "absolute", left: 50, top: 150, opacity: editorIn * swap, transform: `translateY(${(1 - editorIn) * 40}px)` }}>
          <Editor file={file} lines={lines} hl={hl} />
        </div>
      ) : null}
      <Scene s={S.intro}>{(s) => <Side items={[{ text: "34 זכויות", sub: "כל אחת עם מקור ותאריך בדיקה", at: lineAt(s, 0) + 100, icon: "📚" }]} title="public/kb/rights.js" />}</Scene>
      <Scene s={S.shape}>
        {() => (
          <Side
            title="מבנה של זכות"
            items={[
              { text: "id + title", sub: "מזהה וכותרת", at: 10, icon: "🏷️" },
              { text: "provider", sub: "מי משלם", at: 60, icon: "🏛️" },
              { text: "claim", sub: "auto · apply · auto_or_apply · info", at: 120, icon: "📮" },
            ]}
          />
        )}
      </Scene>
      <Scene s={S.check}>{(s) => <CheckSide s={s} />}</Scene>
      <Scene s={S.rest}>
        {() => (
          <Side
            title="ועוד"
            items={[
              { text: "amount", sub: "סכום או הערכה", at: 10, icon: "₪" },
              { text: "steps · documents", sub: "מה עושים ומה מצרפים", at: 50, icon: "📝" },
              { text: "deadline · sources", sub: "תאריך אחרון ומקורות רשמיים", at: 100, icon: "🔗" },
            ]}
          />
        )}
      </Scene>
      <Scene s={S.related}>
        {(s) => (
          <Side
            title="קבצים נלווים"
            items={[
              { text: "sources.js", sub: "לעדכן את CHECKED לתאריך הבדיקה", at: 10, icon: "📅" },
              { text: "forms.js", sub: "שדות הטופס, אם מגישים בקרן הסיוע", at: lineAt(s, 1), icon: "🧾" },
            ]}
          />
        )}
      </Scene>
      <Scene s={S.ship} fadeOut={20}>{(s) => <Ship s={s} />}</Scene>
      <Captions tl={tl} />
      <Soundtrack tl={tl} music={0.1} musicDuck={0.04} />
    </AbsoluteFill>
  );
};

const Side: React.FC<{ title: string; items: { text: string; sub: string; at: number; icon: string }[] }> = ({ title, items }) => (
  <div style={{ position: "absolute", right: 48, top: 160, width: 600 }}>
    <StepList title={title} items={items} size={32} />
  </div>
);

const CheckSide: React.FC<{ s: SceneT }> = ({ s }) => {
  const l1 = lineAt(s, 1);
  const res = [
    { k: "true", label: "מגיע", color: C.teal, icon: "✓" },
    { k: "null", label: "אולי: חסר פרט", color: C.amber, icon: "?" },
    { k: "false", label: "לא מגיע", color: C.red, icon: "✗" },
  ];
  return (
    <div style={{ position: "absolute", right: 48, top: 160, width: 600, display: "flex", flexDirection: "column", gap: 18, direction: "rtl" }}>
      <Pop delay={8}>
        <div style={{ fontFamily: rubik, fontSize: 34, fontWeight: 700, color: C.tealLight }}>check(p) → תנאים</div>
      </Pop>
      <Pop delay={30}>
        <div style={{ fontFamily: mono, fontSize: 28, color: "#fff", direction: "ltr", textAlign: "right", background: "rgba(255,255,255,.1)", borderRadius: 16, padding: "12px 18px" }}>
          [ok, label, field]
        </div>
      </Pop>
      {res.map((r, i) => (
        <Pop key={r.k} delay={l1 + 10 + i * 40}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, background: "rgba(255,255,255,.1)", border: `2px solid ${r.color}`, borderRadius: 18, padding: "12px 18px", color: "#fff" }}>
            <div style={{ width: 52, height: 52, borderRadius: "50%", background: r.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 800 }}>{r.icon}</div>
            <div style={{ fontFamily: mono, fontSize: 26, width: 90, direction: "ltr" }}>{r.k}</div>
            <div style={{ fontSize: 32, fontWeight: 700 }}>{r.label}</div>
          </div>
        </Pop>
      ))}
      <Pop delay={l1 + 140}>
        <div style={{ fontSize: 26, color: "rgba(255,255,255,.85)" }}>"אולי" → דיסקית יודעת איזו שאלה לשאול</div>
      </Pop>
    </div>
  );
};

const Ship: React.FC<{ s: SceneT }> = ({ s }) => {
  const end = s.dur - 80;
  const l0 = lineAt(s, 0);
  return (
    <AbsoluteFill>
      <Sequence durationInFrames={end} layout="none">
        <div style={{ position: "absolute", left: 50, top: 170 }}>
          <Pop delay={4}>
            <Terminal at={l0 + 40} deployAt={l0 + 110} />
          </Pop>
        </div>
        <Side
          title="מעלים לאוויר"
          items={[
            { text: "npm test", sub: "בדיקות מנוע הזכאות", at: l0 + 40, icon: "🧪" },
            { text: "npm run deploy", sub: "Cloudflare, תוך דקה", at: l0 + 110, icon: "🚀" },
          ]}
        />
      </Sequence>
      <Sequence from={end} layout="none">
        <OutroCard at={0} text="עורכים · בודקים · מעלים" />
      </Sequence>
    </AbsoluteFill>
  );
};
