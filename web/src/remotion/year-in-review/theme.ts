import { loadFont as loadFigtree } from "@remotion/google-fonts/Figtree";
import { loadFont as loadJetBrainsMono } from "@remotion/google-fonts/JetBrainsMono";
import type { Background } from "./components/background";
import type { SceneId } from "./timeline";

/**
 * Everybody Eats brand palette, as the marketing site (everybodyeats.nz)
 * uses it: cream pages, deep forest sections, a soft sun accent and peach.
 */
export const colors = {
  cream: "#fdf8ef",
  paper: "#ffffff",
  peach: "#f4d2be",
  forest200: "#9bbda0",
  forest500: "#1d5337",
  forest700: "#0e2a1c",
  sun: "#f8fb69",
  ink: "#1a1410",
} as const;

/** Each scene's colour field and the text colour on it. */
export const sceneColors: Record<
  SceneId,
  { readonly background: string; readonly color: string }
> = {
  // Dark, so the year in sun is the whole picture.
  intro: { background: colors.forest700, color: colors.cream },
  shifts: { background: colors.sun, color: colors.forest700 },
  meals: { background: colors.cream, color: colors.forest700 },
  rhythm: { background: colors.forest500, color: colors.cream },
  roles: { background: colors.peach, color: colors.forest700 },
  crew: { background: colors.forest700, color: colors.cream },
  regulars: { background: colors.forest500, color: colors.cream },
  // Dark like Wrapped's Audio Twin card, so the lit overlap glows.
  twin: { background: colors.forest700, color: colors.cream },
  // Green, so the falling light glows.
  achievements: { background: colors.forest500, color: colors.cream },
  topPercent: { background: colors.sun, color: colors.forest700 },
  together: { background: colors.forest500, color: colors.cream },
  // Dark like the crew scene, so the white docket stands out.
  docket: { background: colors.forest700, color: colors.cream },
  outro: { background: colors.forest700, color: colors.cream },
};

// Heat ramps for each scene colour, from the cool outer edge to the hottest
// crown, like a heat camera. The edge sits close to the scene's colour, so
// the arcs melt into it.
const onForest700 = [
  colors.forest500,
  colors.forest200,
  colors.peach,
  colors.sun,
  colors.cream,
];
const onSun = [colors.peach, colors.cream, colors.paper];
const onCream = [colors.peach, colors.sun];
const onPeach = [colors.sun, colors.cream, colors.paper];

/**
 * Each scene's moving background ({@link Background}). Heat arcs are the
 * thread through the video, rising from the edges clear of each scene's
 * own artwork; the bigger moments get a background of their own: the line
 * spiral opens it, a rolling sea carries the rhythm, the crew stir through
 * liquid colour, the regulars' shared nights drift past in neon,
 * achievements fall as light, the top percent rush down a
 * light tunnel, and everyone's numbers ripple across a floor of tiles. The outro holds still, so the
 * goodbye is calm.
 */
export const sceneBackground: Partial<Record<SceneId, Background>> = {
  intro: {
    kind: "spiral",
    colors: [colors.sun, colors.peach, colors.forest200],
    opacity: 0.6,
  },
  shifts: { kind: "heatwave", sources: ["bottom"], colors: onSun },
  // From the bottom: the kawakawa drawings hang from the top.
  meals: { kind: "heatwave", sources: ["bottom"], colors: onCream },
  rhythm: {
    kind: "waves",
    horizon: colors.forest700,
    wave: colors.forest200,
    crest: colors.sun,
  },
  roles: { kind: "heatwave", sources: ["top", "bottom"], colors: onPeach },
  crew: {
    kind: "liquid",
    colors: [colors.forest500, colors.forest200, colors.sun],
    opacity: 0.8,
  },
  // A curtain kept to the top of the frame, above the names and nights.
  regulars: {
    kind: "aurora",
    colors: [colors.forest200, colors.sun, colors.peach],
    reach: 0.22,
    opacity: 0.85,
  },
  // Bottom only: the twin's lead line sits high, where top arcs would run.
  twin: { kind: "heatwave", sources: ["bottom"], colors: onForest700 },
  // A fifth of full strength, so the falling light stays behind the plates.
  achievements: {
    kind: "lightfall",
    colors: [colors.sun, colors.peach, colors.cream],
    glow: colors.forest200,
    opacity: 0.2,
  },
  topPercent: {
    kind: "tunnel",
    cable: colors.forest500,
    pulse: colors.forest700,
    tunnel: colors.forest200,
    light: true,
    opacity: 0.6,
  },
  // Near-black tiles, lit low and at a fifth of full strength, so the
  // sun-yellow totals stand out.
  together: {
    kind: "squares",
    color: "#06120c",
    accent: colors.sun,
    second: colors.forest200,
    brightness: 0.45,
    opacity: 0.2,
  },
  // The crew scene's stirred liquid colour, without the push on the beat,
  // so it stays calm behind the white docket.
  docket: {
    kind: "liquid",
    colors: [colors.forest500, colors.forest200, colors.sun],
    opacity: 0.8,
    bursts: false,
  },
};

// One heavy, open sans for everything, the way Wrapped sets its cards: the
// brand's light Fraunces broke up over the moving backgrounds. Figtree's
// wide counters and tall x-height stay readable on busy colour at any
// size, and it has a true italic for the phrase in each headline.
const sans = loadFigtree("normal", {
  weights: ["500", "600", "700", "800"],
  subsets: ["latin", "latin-ext"],
}).fontFamily;
loadFigtree("italic", { weights: ["800"], subsets: ["latin", "latin-ext"] });

export const fonts = {
  display: sans,
  body: sans,
  mono: loadJetBrainsMono("normal", {
    weights: ["400", "500"],
    subsets: ["latin", "latin-ext"],
  }).fontFamily,
};

/**
 * Instagram Stories / Reels frame (9:16). The margins keep every stat clear of
 * the UI Instagram draws on top: the progress bar and username at the top,
 * and the caption, reply box and Reels buttons at the bottom.
 */
export const layout = {
  width: 1080,
  height: 1920,
  /** Side gutter; also clears the Reels action buttons on the right. */
  gutter: 100,
  marginTop: 250,
  marginBottom: 400,
} as const;

/**
 * Largest font size (up to `max`) that fits `text` on one line across the
 * content width. A heuristic on Figtree's average glyph width, so long
 * numbers shrink instead of overflowing. With `min`, text that would need
 * to go smaller stays at `min` and wraps instead (for long names).
 */
export function fitFontSize(
  text: string,
  max: number,
  width: number = layout.width - layout.gutter * 2,
  charWidth = 0.62,
  min = 0,
): number {
  const fit = Math.floor(width / (Math.max(text.length, 1) * charWidth));
  return Math.max(min, Math.min(max, fit));
}

export const formatNumber = (n: number) => n.toLocaleString("en-NZ");

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
