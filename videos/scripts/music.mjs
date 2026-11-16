// Generates a light, upbeat background track from scratch (pure synthesis, so it is
// licence-free): soft pad + plucked arpeggio + bass + gentle beat, I–V–vi–IV in C.
// Output: public/audio/music.mp3 (3:30; compositions fade it out where they end).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const FFMPEG = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffmpeg.exe");
const SR = 44100;
const BPM = 100;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const LENGTH = 210; // seconds
const N = Math.floor(LENGTH * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const midi = (m) => 440 * 2 ** ((m - 69) / 12);
// C – G – Am – F, voiced close together so the pad moves smoothly
const CHORDS = [
  { root: 36, notes: [60, 64, 67, 72] },
  { root: 43, notes: [59, 62, 67, 71] },
  { root: 45, notes: [57, 60, 64, 69] },
  { root: 41, notes: [57, 60, 65, 69] },
];

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
const tri = (ph) => 1 - 4 * Math.abs(Math.round(ph - 0.25) - (ph - 0.25));
const add = (i, v, pan = 0) => {
  if (i < 0 || i >= N) return;
  L[i] += v * (1 - pan) * 0.5 * 2 ** 0.5;
  R[i] += v * (1 + pan) * 0.5 * 2 ** 0.5;
};
const bars = Math.ceil(LENGTH / BAR);
// arrangement: 0–3 pad only, 4–7 + arp, 8+ full; a breakdown every 24 bars
const section = (b) => (b < 4 ? 0 : b < 8 ? 1 : b % 24 >= 20 ? 1 : 2);

for (let b = 0; b < bars; b++) {
  const chord = CHORDS[b % 4];
  const t0 = b * BAR;
  const lvl = section(b);

  // pad: detuned triangles, slow attack, overlapping release
  const padLen = BAR + 0.6;
  for (const [k, n] of chord.notes.entries()) {
    for (const det of [-0.11, 0.09]) {
      const f = midi(n) * 2 ** (det / 12);
      let lp = 0;
      const start = Math.floor(t0 * SR);
      for (let s = 0; s < padLen * SR; s++) {
        const t = s / SR;
        const env = Math.min(1, t / 0.5) * Math.min(1, Math.max(0, (padLen - t) / 0.6));
        const raw = tri((f * t) % 1);
        lp += (raw - lp) * 0.08; // soften
        add(start + s, lp * env * 0.045, (k - 1.5) * 0.35 + det);
      }
    }
  }

  // arpeggio: 8th-note plucks with a ping-pong echo
  if (lvl >= 1) {
    const pattern = [0, 1, 2, 3, 2, 1, 3, 2];
    for (let e = 0; e < 8; e++) {
      const n = chord.notes[pattern[e]] + 12;
      const f = midi(n);
      const ts = t0 + e * (BEAT / 2);
      const amp = (e % 2 === 0 ? 0.07 : 0.05) * (lvl === 2 ? 1 : 0.8);
      for (const [delay, gain, pan] of [[0, 1, -0.2], [BEAT * 0.75, 0.35, 0.6], [BEAT * 1.5, 0.15, -0.6]]) {
        const start = Math.floor((ts + delay) * SR);
        for (let s = 0; s < 0.5 * SR; s++) {
          const t = s / SR;
          const env = Math.exp(-t * 9) * Math.min(1, t / 0.004);
          const v = Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t);
          add(start + s, v * env * amp * gain, pan);
        }
      }
    }
  }

  if (lvl === 2) {
    // bass on 1 and 3 (+ a pickup on the "and" of 4)
    for (const [beat, len] of [[0, 1.6], [2, 1.4], [3.5, 0.4]]) {
      const f = midi(chord.root);
      const start = Math.floor((t0 + beat * BEAT) * SR);
      for (let s = 0; s < len * BEAT * SR; s++) {
        const t = s / SR;
        const env = Math.min(1, t / 0.01) * Math.exp(-t * 2.2);
        const v = Math.tanh(1.6 * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)));
        add(start + s, v * env * 0.11, 0);
      }
    }
    // soft kick on every beat, quieter on 2 and 4
    for (let k = 0; k < 4; k++) {
      const start = Math.floor((t0 + k * BEAT) * SR);
      let ph = 0;
      for (let s = 0; s < 0.3 * SR; s++) {
        const t = s / SR;
        const f = 45 + 75 * Math.exp(-t * 30);
        ph += f / SR;
        add(start + s, Math.sin(2 * Math.PI * ph) * Math.exp(-t * 12) * (k % 2 ? 0.1 : 0.16), 0);
      }
    }
    // shaker on the off-beats
    for (let k = 0; k < 8; k++) {
      const start = Math.floor((t0 + k * (BEAT / 2) + BEAT / 4) * SR);
      let hp = 0;
      let prev = 0;
      for (let s = 0; s < 0.07 * SR; s++) {
        const t = s / SR;
        const nz = rnd();
        hp = 0.8 * (hp + nz - prev);
        prev = nz;
        add(start + s, hp * Math.exp(-t * 60) * 0.025, k % 2 ? 0.4 : -0.4);
      }
    }
  }
}

// fade in / out and normalise to -3 dBFS
const fadeIn = 1.5 * SR;
const fadeOut = 4 * SR;
let peak = 0;
for (let i = 0; i < N; i++) {
  const g = Math.min(1, i / fadeIn) * Math.min(1, (N - i) / fadeOut);
  L[i] *= g;
  R[i] *= g;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = 0.707 / peak;
const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * norm)) * 32767), i * 4);
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * norm)) * 32767), i * 4 + 2);
}
const header = Buffer.alloc(44);
header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVE", 8);
header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
header.write("data", 36); header.writeUInt32LE(pcm.length, 40);

const tmp = path.join(ROOT, ".cache", "music.wav");
fs.mkdirSync(path.dirname(tmp), { recursive: true });
fs.writeFileSync(tmp, Buffer.concat([header, pcm]));
const out = path.join(ROOT, "public", "audio", "music.mp3");
fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync(FFMPEG, ["-y", "-v", "error", "-i", tmp, "-c:a", "libmp3lame", "-b:a", "192k", out]);
console.log(`✓ music: ${LENGTH}s → public/audio/music.mp3`);
