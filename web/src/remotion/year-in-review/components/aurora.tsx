import { useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  clamp01,
  makeProgram,
  packColors,
  recentBeats,
  ShaderCanvas,
  useGl,
} from "./webgl";

/**
 * A slow curtain of light across the top of the frame, leaving the rest of
 * the scene clear for type. Adapted from React Bits' Aurora (reactbits.dev,
 * MIT + Commons Clause); see ./webgl for what changed. It drops into place
 * as the scene opens and lifts a little every other beat.
 */
export type AuroraStyle = {
  /** Three colours, left to right across the curtain. */
  readonly colors: readonly [string, string, string];
  /**
   * How far down the curtain's lower edge hangs, as a share of the frame
   * height (0-1, from the top). React Bits' default is about 0.43.
   */
  readonly reach?: number;
  readonly opacity?: number;
};

/**
 * React Bits' defaults, with a tighter edge: the blend is a share of the
 * frame height, and a tall phone frame turned the default into fog.
 */
const CURTAIN = { amplitude: 1, blend: 0.3, speed: 1 } as const;
const INTRO_SECONDS = 1.4;
/** Beats between lifts. */
const LIFT_EVERY = 2;
const LIFT_GAIN = 0.35;
const LIFT_SECONDS = 1.2;

const FRAGMENT = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uAmplitude;
uniform vec3 uColorStops[3];
uniform vec2 uResolution;
uniform float uBlend;
uniform float uLift;
uniform float uOpacity;
out vec4 outColor;

vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                      -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

vec3 ramp(float f) {
  if (f < 0.5) return mix(uColorStops[0], uColorStops[1], f / 0.5);
  return mix(uColorStops[1], uColorStops[2], (f - 0.5) / 0.5);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec3 rampColor = ramp(uv.x);
  float height = snoise(vec2(uv.x * 2.0 + uTime * 0.1, uTime * 0.25)) * 0.5 * uAmplitude;
  height = exp(height);
  height = uv.y * 2.0 - height + uLift;
  float intensity = 0.6 * height;
  float midPoint = 0.20;
  float alpha = smoothstep(midPoint - uBlend * 0.5, midPoint + uBlend * 0.5, intensity);
  // React Bits dims the colour with the intensity, a glow on black; over a
  // coloured scene that reads as murk, so the curtain keeps its full colour
  // and brightens a little towards the top instead.
  vec3 color = rampColor * mix(0.8, 1.0, clamp(intensity - midPoint, 0.0, 1.0));
  alpha *= uOpacity;
  outColor = vec4(color * alpha, alpha);
}`;

const UNIFORMS = [
  "uTime",
  "uAmplitude",
  "uColorStops",
  "uResolution",
  "uBlend",
  "uLift",
  "uOpacity",
] as const;

const setUp = (gl: WebGL2RenderingContext) =>
  makeProgram(gl, FRAGMENT, UNIFORMS);

/**
 * The shader's lift that puts the curtain's lower edge (where it is half
 * faded in, on a calm stretch) `reach` of the way down the frame.
 */
export function liftFor(reach: number): number {
  // The edge sits where 0.6 * (2y - 1 + lift) = 0.2, y measured upwards.
  return 1 / 3 + 1 - 2 * (1 - reach);
}

/** How much taller the curtain swings at `t`, from the lifts on the beat. */
export function swingAt(t: number): number {
  return recentBeats(t, BEAT, LIFT_EVERY, 2).reduce((sum, at) => {
    const age = t - at;
    if (age >= LIFT_SECONDS) return sum;
    const rise = 1 - Math.exp(-age / 0.12);
    return sum + LIFT_GAIN * rise * Math.pow(1 - age / LIFT_SECONDS, 2);
  }, 0);
}

export const Aurora = ({ style }: { readonly style: AuroraStyle }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, { program, uniforms: u }) => {
    const intro = clamp01(t / INTRO_SECONDS);
    const eased = 1 - Math.pow(1 - intro, 3);
    // Drops in from above the frame to its resting edge.
    const lift = liftFor(style.reach ?? 0.43) - (1 - eased) * 1.2;

    gl.viewport(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.useProgram(program);
    gl.uniform1f(u.uTime, t * CURTAIN.speed);
    gl.uniform1f(u.uAmplitude, CURTAIN.amplitude + swingAt(t));
    gl.uniform3fv(u.uColorStops, packColors(style.colors, 3));
    gl.uniform2f(u.uResolution, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(u.uBlend, CURTAIN.blend);
    gl.uniform1f(u.uLift, lift);
    gl.uniform1f(u.uOpacity, Math.min(1, intro * 2));
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  });

  return <ShaderCanvas canvas={canvas} opacity={style.opacity ?? 1} />;
};
