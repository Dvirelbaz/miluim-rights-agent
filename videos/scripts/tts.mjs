// Hebrew narration with the free Microsoft Edge neural voices (msedge-tts).
// Writes public/audio/<video>/<scene>-<n>.mp3 and src/generated/narration.json
// (durations + word timings). Clips are cached by voice+text, so re-runs only
// regenerate lines that changed.  Usage: npm run tts [video …]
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
const FFPROBE = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffprobe.exe");

// ElevenLabs (e.g. a cloned voice): set a video's voice in narration.mjs to "eleven" (uses
// ELEVENLABS_VOICE_ID) or "eleven:<voiceId>". The key lives in videos/.env (git-ignored):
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

// Turns ElevenLabs character timings into the same {w,s,e} word list the Edge voices give.
function wordsFromAlignment(a) {
  const words = [];
  let cur = null;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) { if (cur) words.push(cur); cur = null; return; }
    if (/[.,?!:;"״…–—()]/.test(ch)) return;
    if (!cur) cur = { w: "", s: a.character_start_times_seconds[i], e: 0 };
    cur.w += ch;
    cur.e = a.character_end_times_seconds[i];
  });
  if (cur) words.push(cur);
  return words.filter((w) => w.w);
}

async function synthEleven(voiceKey, text, dir) {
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
    if (res.ok) {
      const j = await res.json();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "audio.mp3"), Buffer.from(j.audio_base64, "base64"));
      const words = wordsFromAlignment(j.alignment || j.normalized_alignment);
      fs.writeFileSync(path.join(dir, "words.json"), JSON.stringify(words));
      return;
    }
    const body = await res.text();
    if (res.status < 500 && res.status !== 429) throw new Error(`ElevenLabs ${res.status}: ${body}`);
    console.warn(`  retry ${attempt}: ElevenLabs ${res.status}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw new Error(`TTS failed: ${text}`);
}

const only = process.argv.slice(2);
const duration = (file) =>
  Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());

async function synth(voice, text, dir) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
      fs.mkdirSync(dir, { recursive: true });
      const r = await tts.toFile(dir, text);
      return r;
    } catch (e) {
      console.warn(`  retry ${attempt}: ${e.message || e}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    } finally {
      tts.close();
    }
  }
  throw new Error(`TTS failed: ${text}`);
}

const manifest = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
for (const [video, scenes] of Object.entries(NARRATION)) {
  if (only.length && !only.includes(video)) continue;
  const voice = resolveVoice(VOICES[video]);
  manifest[video] = {};
  for (const [scene, lines] of Object.entries(scenes)) {
    manifest[video][scene] = [];
    for (const [i, line] of lines.entries()) {
      const key = crypto.createHash("sha1").update(`${voice}|${line.say}`).digest("hex").slice(0, 16);
      const cdir = path.join(CACHE, key);
      if (!fs.existsSync(path.join(cdir, "audio.mp3"))) {
        console.log(`[${video}/${scene}#${i}] ${line.say}`);
        if (isEleven(voice)) await synthEleven(voice, line.say, cdir);
        else await synth(voice, line.say, cdir);
      }
      const rel = `audio/${video}/${scene}-${i}.mp3`;
      fs.mkdirSync(path.join(AUDIO, video), { recursive: true });
      fs.copyFileSync(path.join(cdir, "audio.mp3"), path.join(ROOT, "public", rel));
      const words = isEleven(voice)
        ? JSON.parse(fs.readFileSync(path.join(cdir, "words.json"), "utf8"))
        : (JSON.parse(fs.readFileSync(path.join(cdir, "metadata.json"), "utf8")).Metadata || [])
            .filter((m) => m.Type === "WordBoundary")
            .map((m) => ({ w: m.Data.text.Text, s: m.Data.Offset / 1e7, e: (m.Data.Offset + m.Data.Duration) / 1e7 }));
      manifest[video][scene].push({
        file: rel,
        dur: Number(duration(path.join(cdir, "audio.mp3")).toFixed(3)),
        say: line.say,
        cap: line.cap || line.say,
        words: line.cap ? [] : words,
      });
    }
  }
  const total = Object.values(manifest[video]).flat().reduce((a, l) => a + l.dur, 0);
  console.log(`✓ ${video}: ${Object.values(manifest[video]).flat().length} lines, ${total.toFixed(1)}s of speech (${voice})`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(manifest, null, 1));
