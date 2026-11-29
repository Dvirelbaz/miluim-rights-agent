// Hebrew narration: the free Microsoft Edge neural voices (msedge-tts), or ElevenLabs.
// Writes public/audio/<video>/<scene>-<n>.mp3 and src/generated/narration.json
// (durations + word timings).  Usage: npm run tts [video …]
//  - Edge: one clip per line, cached by voice+text, so re-runs only redo changed lines.
//  - ElevenLabs: the whole video is read in ONE take (natural, continuous delivery),
//    then cut into per-line clips at the pauses between lines, so scenes and captions
//    keep working line by line. Cached by voice+full text: any edit redoes the take.
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NARRATION, VOICES } from "./narration.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const AUDIO = path.join(ROOT, "public", "audio");
const CACHE = path.join(ROOT, ".cache", "tts");
const OUT = path.join(ROOT, "src", "generated", "narration.json");
const BIN = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc");
const FFPROBE = path.join(BIN, "ffprobe.exe");
const FFMPEG = path.join(BIN, "ffmpeg.exe");

// ElevenLabs: set a video's voice in narration.mjs to "eleven" (uses ELEVENLABS_VOICE_ID)
// or "eleven:<voiceId>". The key lives in videos/.env (git-ignored):
//   ELEVENLABS_API_KEY=...   ELEVENLABS_VOICE_ID=...   [ELEVENLABS_MODEL=eleven_v3]
try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* no .env: Edge voices only */ }
const ELEVEN_MODEL = process.env.ELEVENLABS_MODEL || "eleven_v3"; // v3 is the model that speaks Hebrew
const isEleven = (v) => v.startsWith("eleven");
const resolveVoice = (v) => {
  if (!isEleven(v)) return v;
  const id = v.split(":")[1] || process.env.ELEVENLABS_VOICE_ID;
  if (!id) throw new Error(`Voice "${v}" needs ELEVENLABS_VOICE_ID in videos/.env`);
  if (!process.env.ELEVENLABS_API_KEY) throw new Error("ElevenLabs voice needs ELEVENLABS_API_KEY in videos/.env");
  return `eleven:${id}:${ELEVEN_MODEL}`;
};

const only = process.argv.slice(2);
const duration = (file) =>
  Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());
const plain = (s) => s.replace(/[֑-ׇ]/g, ""); // strip niqqud / cantillation
const hash = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);

// ───────── Edge: one clip per line ─────────
async function synth(voice, text, dir) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
      fs.mkdirSync(dir, { recursive: true });
      return await tts.toFile(dir, text);
    } catch (e) {
      console.warn(`  retry ${attempt}: ${e.message || e}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    } finally {
      tts.close();
    }
  }
  throw new Error(`TTS failed: ${text}`);
}

async function edgeVideo(video, scenes, voice) {
  const out = {};
  for (const [scene, lines] of Object.entries(scenes)) {
    out[scene] = [];
    for (const [i, line] of lines.entries()) {
      const cdir = path.join(CACHE, hash(`${voice}|${line.say}`));
      if (!fs.existsSync(path.join(cdir, "audio.mp3"))) {
        console.log(`[${video}/${scene}#${i}] ${line.say}`);
        await synth(voice, line.say, cdir);
      }
      const words = (JSON.parse(fs.readFileSync(path.join(cdir, "metadata.json"), "utf8")).Metadata || [])
        .filter((m) => m.Type === "WordBoundary")
        .map((m) => ({ w: m.Data.text.Text, s: m.Data.Offset / 1e7, e: (m.Data.Offset + m.Data.Duration) / 1e7 }));
      out[scene].push({ src: path.join(cdir, "audio.mp3"), words });
    }
  }
  return out;
}

// ───────── ElevenLabs: one take per video, cut per line ─────────
async function elevenRequest(voiceKey, text) {
  const [, id, model] = voiceKey.split(":");
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${id}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json" },
        body: JSON.stringify({ text, model_id: model }),
      },
    );
    if (res.ok) return res.json();
    const body = await res.text();
    if (res.status < 500 && res.status !== 429) throw new Error(`ElevenLabs ${res.status}: ${body}`);
    console.warn(`  retry ${attempt}: ElevenLabs ${res.status}`);
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
  throw new Error("ElevenLabs TTS failed");
}

const PUNCT = /[.,?!:;"״…–—()]/;

// Returns pause(from, to): the middle of the longest silence in [from, to]
// (or, if there is none, its quietest 10 ms).
function pauseFinder(file) {
  const RATE = 16000, HOP = 0.01, SILENT_DB = -55;
  const wav = execFileSync(FFMPEG, ["-v", "error", "-i", file, "-ac", "1", "-ar", String(RATE), "-c:a", "pcm_s16le", "-f", "wav", "-"],
    { maxBuffer: 1e9 });
  const n = Math.floor((wav.length - 44) / 2);
  const S = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + 44 + n * 2));
  const step = RATE * HOP;
  const db = Array.from({ length: Math.floor(S.length / step) }, (_, f) => {
    let sum = 0;
    for (let i = f * step; i < (f + 1) * step; i++) sum += S[i] * S[i];
    return 10 * Math.log10(sum / step / 32768 ** 2 + 1e-12);
  });
  return (from, to) => {
    const a = Math.max(0, Math.round(from / HOP)), b = Math.min(db.length - 1, Math.round(to / HOP));
    let best = null, runStart = -1;
    for (let f = a; f <= b + 1; f++) {
      const silent = f <= b && db[f] < SILENT_DB;
      if (silent && runStart < 0) runStart = f;
      if (!silent && runStart >= 0) {
        if (!best || f - runStart > best[1] - best[0]) best = [runStart, f];
        runStart = -1;
      }
    }
    if (best) return ((best[0] + best[1]) / 2) * HOP;
    let q = a;
    for (let f = a; f <= b; f++) if (db[f] < db[q]) q = f;
    return q * HOP;
  };
}

// A long video is read in a few takes, split between scenes. eleven_v3 silently stops speaking
// after about 3 minutes (seen at ~2,100 Hebrew characters), so keep each take near 1,400.
// A short video (like the promo) stays one take.
// Dvir (29.11.2026): the promo must be ONE take – two takes changed the voice mid-video. The whole
// promo is ~1,480 characters, under the ~2,100 where a take was seen to stop; the truncation check
// below still fails loudly if it ever does.
const TAKE_MAX = 1800;
async function elevenVideo(video, scenes, voice) {
  const groups = [[]];
  let size = 0;
  for (const entry of Object.entries(scenes)) {
    const len = entry[1].reduce((n, l) => n + l.say.length + 1, 2);
    if (size && size + len > TAKE_MAX) { groups.push([]); size = 0; }
    groups.at(-1).push(entry);
    size += len;
  }
  const out = {};
  for (const [n, g] of groups.entries()) {
    if (groups.length > 1) console.log(`[${video}] take ${n + 1} of ${groups.length}`);
    Object.assign(out, await elevenTake(video, Object.fromEntries(g), voice));
  }
  return out;
}

async function elevenTake(video, scenes, voice) {
  // Lines in a scene flow on with a space; scenes are separate paragraphs (a longer pause).
  let text = "";
  const spans = []; // [scene, i, start, end) char offsets of each line in `text`
  for (const [scene, lines] of Object.entries(scenes)) {
    if (text) text += "\n\n";
    lines.forEach((line, i) => {
      if (i) text += " ";
      spans.push({ scene, i, from: text.length, to: text.length + line.say.length });
      text += line.say;
    });
  }
  const cdir = path.join(CACHE, `take-${hash(`${voice}|${text}`)}`);
  const take = path.join(cdir, "take.mp3");
  if (!fs.existsSync(take)) {
    console.log(`[${video}] one ElevenLabs take, ${text.length} chars…`);
    const j = await elevenRequest(voice, text);
    fs.mkdirSync(cdir, { recursive: true });
    fs.writeFileSync(take, Buffer.from(j.audio_base64, "base64"));
    fs.writeFileSync(path.join(cdir, "alignment.json"), JSON.stringify(j.alignment));
  }
  const a = JSON.parse(fs.readFileSync(path.join(cdir, "alignment.json"), "utf8"));
  const takeDur = duration(take);

  // Map every non-space char of our text to its index in the alignment (robust to whitespace changes).
  const toAlign = new Array(text.length).fill(-1);
  for (let t = 0, k = 0; t < text.length; t++) {
    if (/\s/.test(text[t])) continue;
    while (k < a.characters.length && /\s/.test(a.characters[k])) k++;
    if (a.characters[k] !== text[t]) throw new Error(`Alignment mismatch at "${text.slice(t, t + 20)}"`);
    toAlign[t] = k++;
  }
  const charsOf = (sp) => [...Array(sp.to - sp.from).keys()].map((n) => sp.from + n).filter((t) => toAlign[t] >= 0);
  const timed = spans.map((sp) => {
    const cs = charsOf(sp);
    return {
      ...sp,
      s: a.character_start_times_seconds[toAlign[cs[0]]],
      firstEnd: a.character_end_times_seconds[toAlign[cs[0]]],
      e: a.character_end_times_seconds[toAlign[cs.at(-1)]],
    };
  });
  // Cut in the quietest spot of each pause between lines. The character timings are
  // only roughly right, so search a little around them in the actual audio.
  // (The first letter of a line often "starts" at the end of the previous one and stretches
  // over the pause, so the pause lies between the previous line's end and that letter's end.)
  const pause = pauseFinder(take);
  timed.forEach((l, n) => {
    if (n === 0) return;
    const prev = timed[n - 1];
    prev.cut = pause(prev.e - 0.1, Math.max(l.firstEnd, prev.e) + 0.05);
  });
  timed.forEach((l, n) => {
    l.cutFrom = n === 0 ? 0 : timed[n - 1].cut;
    l.cutTo = n === timed.length - 1 ? takeDur : l.cut;
  });

  fs.writeFileSync(path.join(cdir, "cuts.json"), JSON.stringify(timed.map((l) => [`${l.scene}-${l.i}`, l.cutFrom, l.cutTo])));
  // A truncated take leaves the last lines with (almost) no audio: fail loudly, don't cut silence.
  const short = timed.filter((l) => l.cutTo - l.cutFrom < Math.max(0.6, (l.to - l.from) * 0.03));
  if (short.length) {
    throw new Error(`Take looks truncated (${short.map((l) => `${l.scene}-${l.i}`).join(", ")} have no speech). Lower TAKE_MAX and re-run.`);
  }
  const out = {};
  for (const l of timed) {
    const clip = path.join(cdir, `${l.scene}-${l.i}.mp3`);
    execFileSync(FFMPEG, ["-v", "error", "-y", "-i", take, "-ss", l.cutFrom.toFixed(3), "-to", l.cutTo.toFixed(3),
      "-c:a", "libmp3lame", "-b:a", "128k", clip]);
    // Words of this line, relative to the clip start.
    const words = [];
    let cur = null;
    for (let t = l.from; t <= l.to; t++) {
      const ch = text[t];
      if (t === l.to || /\s/.test(ch)) { if (cur?.w) words.push(cur); cur = null; continue; }
      if (PUNCT.test(ch)) continue;
      const k = toAlign[t];
      // A word's first letter can absorb the silence before it: start it at most 0.15 s before it ends.
      const start = Math.max(a.character_start_times_seconds[k], a.character_end_times_seconds[k] - 0.15);
      if (!cur) cur = { w: "", s: +Math.max(0, start - l.cutFrom).toFixed(3), e: 0 };
      cur.w += ch;
      cur.e = +(a.character_end_times_seconds[k] - l.cutFrom).toFixed(3);
    }
    (out[l.scene] ||= []).push({ src: clip, words });
  }
  return out;
}

// ───────── main ─────────
const manifest = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
for (const [video, scenes] of Object.entries(NARRATION)) {
  if (only.length && !only.includes(video)) continue;
  const voice = resolveVoice(VOICES[video]);
  const clips = isEleven(voice) ? await elevenVideo(video, scenes, voice) : await edgeVideo(video, scenes, voice);
  manifest[video] = {};
  fs.mkdirSync(path.join(AUDIO, video), { recursive: true });
  for (const [scene, lines] of Object.entries(scenes)) {
    manifest[video][scene] = lines.map((line, i) => {
      const { src, words } = clips[scene][i];
      const rel = `audio/${video}/${scene}-${i}.mp3`;
      fs.copyFileSync(src, path.join(ROOT, "public", rel));
      // Niqqud in `say` only steers pronunciation (e.g. "מוֹנֶה", masculine); captions show plain text.
      return {
        file: rel,
        dur: Number(duration(src).toFixed(3)),
        say: line.say,
        cap: line.cap || plain(line.say),
        words: line.cap ? [] : words.map((w) => ({ ...w, w: plain(w.w) })),
      };
    });
  }
  const total = Object.values(manifest[video]).flat().reduce((a, l) => a + l.dur, 0);
  console.log(`✓ ${video}: ${Object.values(manifest[video]).flat().length} lines, ${total.toFixed(1)}s of speech (${voice})`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(manifest, null, 1));
