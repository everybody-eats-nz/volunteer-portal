import { AbsoluteFill, random, useCurrentFrame } from "remotion";
import { BEAT, FPS } from "../timeline";

/** Side of the noise tile, in frame pixels. */
const TILE = 320;

/**
 * Monochrome film grain: fractal noise, greyed and pushed to high contrast
 * around mid grey so `overlay` lightens and darkens evenly. Drawn once as a
 * tile; the browser caches the raster, so moving it costs nothing per frame.
 */
const NOISE = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}">` +
    `<filter id="g" x="0" y="0" width="100%" height="100%">` +
    `<feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="2" stitchTiles="stitch" seed="7"/>` +
    `<feColorMatrix values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1"/>` +
    `<feComponentTransfer><feFuncR type="linear" slope="2.6" intercept="-0.8"/><feFuncG type="linear" slope="2.6" intercept="-0.8"/><feFuncB type="linear" slope="2.6" intercept="-0.8"/></feComponentTransfer>` +
    `</filter><rect width="100%" height="100%" filter="url(#g)"/></svg>`,
)}")`;

/**
 * Frames each grain pattern holds for: one beat, so the grain re-seeds in
 * time with the music. Grain that changes every frame or two is the most
 * expensive thing an encoder can be asked to keep: it made the MP4 about
 * 25 times bigger. Held for a beat, at CRF 26, it costs about a fifth more
 * than grain that never moves.
 */
export const GRAIN_HOLD_FRAMES = Math.round(BEAT * FPS);

/**
 * Grain over the whole video, scenes and transitions alike, after Spotify
 * Wrapped 2026's textured, slightly analogue look. The tile jumps to a new
 * offset on every beat ({@link GRAIN_HOLD_FRAMES}), so the grain lives
 * without a second pattern. Renders use CRF 26 to keep the MP4 small.
 */
export const Grain = ({ opacity = 0.32 }: { readonly opacity?: number }) => {
  const frame = useCurrentFrame();
  const step = Math.floor(frame / GRAIN_HOLD_FRAMES);
  const x = Math.floor(random(`grain-x-${step}`) * TILE);
  const y = Math.floor(random(`grain-y-${step}`) * TILE);

  return (
    <AbsoluteFill
      style={{
        backgroundImage: NOISE,
        backgroundSize: `${TILE}px ${TILE}px`,
        backgroundPosition: `${x}px ${y}px`,
        mixBlendMode: "overlay",
        opacity,
        pointerEvents: "none",
      }}
    />
  );
};
