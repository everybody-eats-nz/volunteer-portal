import { AbsoluteFill, random, useCurrentFrame } from "remotion";
import { BEAT, FPS } from "../timeline";

/** Side of the noise tile, in frame pixels. */
const TILE = 320;

/**
 * Monochrome film grain as an SVG tile: fractal noise, greyed and pushed to
 * high contrast around mid grey, coarse enough to read as grain, not haze,
 * on a phone. `extra` adds filter steps after that. Drawn once; the browser
 * caches the raster, so moving it costs nothing per frame.
 */
const noiseTile = (extra = "") =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}">` +
      `<filter id="g" x="0" y="0" width="100%" height="100%">` +
      `<feTurbulence type="fractalNoise" baseFrequency="0.58" numOctaves="2" stitchTiles="stitch" seed="7"/>` +
      `<feColorMatrix values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1"/>` +
      `<feComponentTransfer><feFuncR type="linear" slope="2.6" intercept="-0.8"/><feFuncG type="linear" slope="2.6" intercept="-0.8"/><feFuncB type="linear" slope="2.6" intercept="-0.8"/></feComponentTransfer>` +
      extra +
      `</filter><rect width="100%" height="100%" filter="url(#g)"/></svg>`,
  )}")`;

/** The grain, lightening and darkening around mid grey. */
const NOISE = noiseTile();

/**
 * Only the grain's dark half (the light half turned white), for multiply:
 * the same grains darkened, and nothing else.
 */
const DARK_NOISE = noiseTile(
  `<feComponentTransfer><feFuncR type="table" tableValues="0 1 1"/><feFuncG type="table" tableValues="0 1 1"/><feFuncB type="table" tableValues="0 1 1"/></feComponentTransfer>`,
);

/**
 * Frames each grain pattern holds for: one beat, so the grain re-seeds in
 * time with the music. Grain that changes every frame or two is the most
 * expensive thing an encoder can be asked to keep: it made the MP4 about
 * 25 times bigger. Held for a beat, at CRF 26, it costs about a fifth more
 * than grain that never moves.
 */
export const GRAIN_HOLD_FRAMES = Math.round(BEAT * FPS);

/**
 * Strong grain over the whole video, scenes and transitions alike, after
 * Spotify Wrapped 2026's textured, analogue look. Two passes of the same
 * grain:
 *
 * - `soft-light` at full strength, the grain itself. It keeps the dark
 *   forest scenes deep; `overlay` all but vanished on them, and
 *   `hard-light` lifted them to a muddy grey.
 * - `multiply` with only the dark grains, lighter. Near white, grain can
 *   only show as darker specks, and soft-light hardly darkens a light
 *   colour, so without it the cream scenes looked clean.
 *
 * The tile jumps to a new offset on every beat ({@link GRAIN_HOLD_FRAMES}),
 * so the grain lives without a second pattern. Renders use CRF 26 to keep
 * the MP4 small.
 */
export const Grain = ({
  strength = 1,
}: {
  /** Scales both passes; 1 is the video's grain. */
  readonly strength?: number;
}) => {
  const frame = useCurrentFrame();
  const step = Math.floor(frame / GRAIN_HOLD_FRAMES);
  const x = Math.floor(random(`grain-x-${step}`) * TILE);
  const y = Math.floor(random(`grain-y-${step}`) * TILE);
  const layer = (
    image: string,
    mixBlendMode: "soft-light" | "multiply",
    opacity: number,
  ) => (
    <AbsoluteFill
      style={{
        backgroundImage: image,
        backgroundSize: `${TILE}px ${TILE}px`,
        backgroundPosition: `${x}px ${y}px`,
        mixBlendMode,
        opacity: Math.min(1, opacity * strength),
        pointerEvents: "none",
      }}
    />
  );

  return (
    <>
      {layer(NOISE, "soft-light", 1)}
      {layer(DARK_NOISE, "multiply", 0.3)}
    </>
  );
};
