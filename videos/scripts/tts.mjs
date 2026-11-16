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
  const voice = VOICES[video];
  manifest[video] = {};
  for (const [scene, lines] of Object.entries(scenes)) {
    manifest[video][scene] = [];
    for (const [i, line] of lines.entries()) {
      const key = crypto.createHash("sha1").update(`${voice}|${line.say}`).digest("hex").slice(0, 16);
      const cdir = path.join(CACHE, key);
      if (!fs.existsSync(path.join(cdir, "audio.mp3"))) {
        console.log(`[${video}/${scene}#${i}] ${line.say}`);
        await synth(voice, line.say, cdir);
      }
      const rel = `audio/${video}/${scene}-${i}.mp3`;
      fs.mkdirSync(path.join(AUDIO, video), { recursive: true });
      fs.copyFileSync(path.join(cdir, "audio.mp3"), path.join(ROOT, "public", rel));
      const meta = JSON.parse(fs.readFileSync(path.join(cdir, "metadata.json"), "utf8"));
      const words = (meta.Metadata || [])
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
