// Minimal Chrome DevTools Protocol driver for capturing footage of the live site.
// Uses the headless Chrome that Remotion downloads, with a fresh, throw-away profile,
// so the user's own browser (and the answers stored in it) is never touched.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureBrowser } from "@remotion/renderer";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ port = 9333 } = {}) {
  const { path: exe } = await ensureBrowser();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "miluim-capture-"));
  const proc = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "--hide-scrollbars",
    "--no-first-run",
    "--lang=he-IL",
    "--font-render-hinting=none",
    "about:blank",
  ], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 50; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      if (targets.some((t) => t.type === "page")) break;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(`${msg.error.message}`)) : resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners.get(msg.method) || []) fn(msg.params);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const on = (method, fn) => listeners.set(method, [...(listeners.get(method) || []), fn]);

  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");

  const close = async () => {
    try { await send("Browser.close"); } catch { /* already gone */ }
    ws.close();
    proc.kill();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ }
  };
  return { send, on, close };
}

export function helpers(cdp) {
  const { send } = cdp;
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, timeout = 20000, every = 150) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await evaluate(expression).catch(() => false)) return true;
      await sleep(every);
    }
    throw new Error(`timeout waiting for: ${expression}`);
  };
  const viewport = async (width, height, scale, mobile = false) => {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile });
    if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  };
  const colorScheme = (value) =>
    send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
  const goto = async (url) => {
    await send("Page.navigate", { url });
    await waitFor("document.readyState === 'complete'", 30000);
    await evaluate("document.fonts.ready.then(() => true)");
  };
  const shot = async (file, { full = false } = {}) => {
    const opts = { format: "png" };
    if (full) {
      const h = await evaluate("document.documentElement.scrollHeight");
      const w = await evaluate("document.documentElement.clientWidth");
      Object.assign(opts, { captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
    }
    const { data } = await send("Page.captureScreenshot", opts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  };
  // Centre of the first element matching a CSS selector whose text contains `text`.
  // The site uses smooth scrolling, so scroll first, wait for it to settle, then measure.
  const rectOf = async (selector, text = "") => {
    const find = `[...document.querySelectorAll(${JSON.stringify(selector)})]
      .filter((e) => e.offsetParent !== null && e.textContent.includes(${JSON.stringify(text)}))[0]`;
    const moved = await evaluate(`(() => { const e = ${find}; if (!e) return null;
      const r = e.getBoundingClientRect();
      if (r.top >= 0 && r.bottom <= innerHeight) return false;
      e.scrollIntoView({ block: 'center', behavior: 'smooth' }); return true; })()`);
    if (moved === null) return null;
    if (moved) await sleep(1100);
    return evaluate(`(() => { const e = ${find}; if (!e) return null;
      const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  };
  const mouseClick = async (x, y) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await sleep(60);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await sleep(70);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };
  const typeText = async (text, perChar = 70) => {
    for (const ch of text) {
      await send("Input.insertText", { text: ch });
      await sleep(perChar);
    }
  };
  const setFile = async (selector, file) => {
    const { root } = await send("DOM.getDocument", { depth: -1, pierce: true });
    const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
    await send("DOM.setFileInputFiles", { nodeId, files: [file] });
  };
  return { evaluate, waitFor, viewport, colorScheme, goto, shot, rectOf, mouseClick, typeText, setFile };
}

// Records the screen as a stream of JPEG frames with timestamps, plus an event log
// (clicks, labels) on the same clock. `encode()` turns it into a constant-rate MP4.
export function recorder(cdp, dir) {
  const framesDir = path.join(dir, "frames");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  const frames = [];
  const events = [];
  let t0 = null;
  let active = false; // several takes in one browser: a stopped recorder ignores later frames
  cdp.on("Page.screencastFrame", async ({ data, sessionId, metadata }) => {
    if (!active) return;
    const t = metadata.timestamp;
    if (t0 === null) t0 = t;
    const file = path.join(framesDir, `${String(frames.length).padStart(5, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, t: t - t0 });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  return {
    async start({ maxWidth, maxHeight, quality = 88 }) {
      active = true;
      await cdp.send("Page.startScreencast", { format: "jpeg", quality, maxWidth, maxHeight, everyNthFrame: 1 });
      while (t0 === null) await sleep(30);
    },
    // screencast timestamps are wall-clock seconds, so events use the same clock
    now: () => Date.now() / 1000 - t0,
    mark(type, data = {}) {
      events.push({ t: Math.max(0, Date.now() / 1000 - t0), type, ...data });
    },
    async stop() {
      await sleep(400);
      await cdp.send("Page.stopScreencast");
      await sleep(300);
      active = false;
      const end = Date.now() / 1000 - t0;
      fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify({ duration: end, events }, null, 1));
      fs.writeFileSync(path.join(dir, "frames.json"), JSON.stringify(frames));
      return { frames, end };
    },
    frames,
    events,
  };
}

// Frames arrive only when the screen changes, so each frame is held until the next one.
export function encode(ffmpeg, dir, outFile, end, fps = 30) {
  const framesDir = path.join(dir, "frames");
  const list = JSON.parse(fs.readFileSync(path.join(dir, "frames.json"), "utf8"));
  const lines = [];
  list.forEach((f, i) => {
    const next = i + 1 < list.length ? list[i + 1].t : end;
    lines.push(`file '${path.join(framesDir, path.basename(f.file)).replace(/\\/g, "/")}'`);
    lines.push(`duration ${Math.max(0.001, next - f.t).toFixed(4)}`);
  });
  lines.push(`file '${path.join(framesDir, path.basename(list.at(-1).file)).replace(/\\/g, "/")}'`);
  const concat = path.join(dir, "concat.txt");
  fs.writeFileSync(concat, lines.join("\n"));
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "concat", "-safe", "0", "-i", concat,
      "-fps_mode", "cfr", "-r", String(fps), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
      // dense keyframes, no B-frames: the videos play this footage sped up, and sparse
      // keyframes made Remotion show stale frames
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-g", "10", "-bf", "0", "-movflags", "+faststart",
      outFile,
    ], { stdio: "inherit" });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
  });
}
