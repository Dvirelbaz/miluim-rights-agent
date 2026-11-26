// Creates an ElevenLabs Instant Voice Clone from recordings of the narrator's own voice,
// saves its id to videos/.env (ELEVENLABS_VOICE_ID) and writes a short Hebrew test clip.
// Usage: node scripts/clone-voice.mjs <recording> [more recordings…] [--name "Dvir"]
// Needs ELEVENLABS_API_KEY in videos/.env (permissions: Voices write + Text to Speech).
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENV = path.join(ROOT, ".env");
try { process.loadEnvFile(ENV); } catch { /* checked below */ }
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) throw new Error("Put ELEVENLABS_API_KEY=... in videos/.env first");

const args = process.argv.slice(2);
const nameAt = args.indexOf("--name");
const name = nameAt >= 0 ? args.splice(nameAt, 2)[1] : "Narrator (Hebrew)";
if (!args.length) throw new Error("Usage: node scripts/clone-voice.mjs <recording> [more…] [--name NAME]");

const form = new FormData();
form.append("name", name);
form.append("description", "Hebrew narration voice for the miluim-rights videos");
form.append("labels", JSON.stringify({ language: "he" }));
form.append("remove_background_noise", "true");
for (const file of args) form.append("files", await fs.openAsBlob(file), path.basename(file));

const res = await fetch("https://api.elevenlabs.io/v1/voices/add", {
  method: "POST",
  headers: { "xi-api-key": KEY },
  body: form,
});
if (!res.ok) throw new Error(`Clone failed ${res.status}: ${await res.text()}`);
const { voice_id } = await res.json();
console.log(`✓ voice "${name}" created: ${voice_id}`);

const env = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "";
const line = `ELEVENLABS_VOICE_ID=${voice_id}`;
fs.writeFileSync(
  ENV,
  /^ELEVENLABS_VOICE_ID=.*$/m.test(env) ? env.replace(/^ELEVENLABS_VOICE_ID=.*$/m, line) : `${env.trimEnd()}\n${line}\n`,
);
console.log("✓ saved to videos/.env");

const text = "עשיתם מילואים השנה? כנראה שמגיע לכם יותר ממה שאתם חושבים.";
const tts = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice_id}?output_format=mp3_44100_128`, {
  method: "POST",
  headers: { "xi-api-key": KEY, "content-type": "application/json" },
  body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL || "eleven_v3" }),
});
if (!tts.ok) throw new Error(`Test clip failed ${tts.status}: ${await tts.text()}`);
const out = path.join(ROOT, "out", "voice-clone-test.mp3");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(await tts.arrayBuffer()));
console.log(`✓ test clip: ${out}`);
