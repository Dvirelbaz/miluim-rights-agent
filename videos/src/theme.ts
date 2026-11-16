import { loadFont } from "@remotion/google-fonts/Rubik";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

// Same look as the product (public/style.css): indigo → violet brand, teal = money in, amber = highlight.
export const { fontFamily: rubik } = loadFont("normal", {
  weights: ["400", "500", "700", "800"],
  subsets: ["hebrew", "latin"],
});
export const { fontFamily: monoFamily } = loadMono("normal", {
  weights: ["400", "700"],
  subsets: ["latin"],
});
export const mono = `${monoFamily}, ${rubik}, monospace`;

export const C = {
  indigo: "#4338ca",
  indigoDeep: "#1e1b4b",
  indigoNight: "#13103a",
  violet: "#7c3aed",
  violetSoft: "#a78bfa",
  teal: "#14b8a6",
  tealLight: "#5eead4",
  cyan: "#0891b2",
  amber: "#f59e0b",
  amberLight: "#fbbf24",
  red: "#f87171",
  ink: "#151a2d",
  muted: "#5b6478",
  white: "#ffffff",
  paper: "#f6f7fc",
};

export const FPS = 30;
export const W = 1920;
export const H = 1080;
export const SITE_URL = "miluim-rights.dvir-elbaz.workers.dev";

// LTR isolate for numbers / English inside Hebrew text
export const ltr = (s: string | number) => `⁦${s}⁩`;
