import { loadFont } from "@remotion/google-fonts/Rubik";
import { loadFont as loadDisplay } from "@remotion/google-fonts/SecularOne";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

// Same look as the product (rag/public/style.css, "קפה וקרמל"): espresso brown, cream and caramel,
// Rubik for text and Secular One for display titles, the dog tag (דיסקית) as the logo.
export const { fontFamily: rubik } = loadFont("normal", {
  weights: ["400", "500", "700", "800"],
  subsets: ["hebrew", "latin"],
});
export const { fontFamily: displayFamily } = loadDisplay("normal", {
  weights: ["400"],
  subsets: ["hebrew", "latin"],
});
export const display = `${displayFamily}, ${rubik}, sans-serif`;
export const { fontFamily: monoFamily } = loadMono("normal", {
  weights: ["400", "700"],
  subsets: ["latin"],
});
export const mono = `${monoFamily}, ${rubik}, monospace`;

export const C = {
  espresso: "#2e1a0f",
  coffee: "#5a3420",
  mocha: "#8a5532",
  brand: "#6b4226",
  caramel: "#cf7436",
  caramelLight: "#e9a85a",
  honey: "#f3c15a",
  cream: "#f6ecdf",
  creamDeep: "#ecdcc6",
  surface: "#fffaf2",
  tag: "#f6dfb8",
  green: "#4f8a4a",
  greenLight: "#8fc98a",
  red: "#c4351c",
  ink: "#2b1c12",
  muted: "#7a6352",
  white: "#ffffff",
};

export const FPS = 30;
export const W = 1920;
export const H = 1080;
export const SITE_URL = "zchuyot-miluim.pages.dev";

// LTR isolate for numbers / English inside Hebrew text
export const ltr = (s: string | number) => `⁦${s}⁩`;
