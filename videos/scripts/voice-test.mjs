// Quick check that the free Edge neural Hebrew voices work here.
// Usage: node scripts/voice-test.mjs  → writes public/audio/test-*.mp3
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("public/audio");
fs.mkdirSync(dir, { recursive: true });
const text =
  "שלום! אני דיסקית. בשיחה של שתי דקות אבדוק אילו זכויות, מענקים והחזרים מגיעים לך על המילואים.";

for (const voice of ["he-IL-HilaNeural", "he-IL-AvriNeural"]) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
    wordBoundaryEnabled: true,
  });
  const out = path.join(dir, `test-${voice}`);
  fs.mkdirSync(out, { recursive: true });
  const res = await tts.toFile(out, text);
  console.log(voice, res);
  tts.close();
}
