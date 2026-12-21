import { useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  CANVAS_HEIGHT,
  ShaderCanvas,
  CANVAS_WIDTH,
  makeProgram,
  packColors,
  useGl,
} from "./webgl";

/**
 * Glowing heat-map arcs rising from the frame's edges, after Spotify
 * Wrapped 2026. The shader is adapted from React Bits' Heatwave
 * (reactbits.dev, MIT + Commons Clause): the arcs, their heat ramp and the
 * heat waves are its own; the mouse, wall clock and animation loop are
 * gone (see ./webgl). The click wave fires on every beat instead, so the
 * arcs pulse with the music.
 */

/** Where arcs rise from; they open away from it. */
export type HeatSource = "top" | "bottom" | "centre";

export type HeatwaveStyle = {
  readonly sources: readonly HeatSource[];
  /** Heat colours from the cool edge to the hottest crown, 1 to 8. */
  readonly colors: readonly string[];
  /**
   * How far the arcs reach, as a share of the frame height. Defaults keep
   * them in the margins Instagram covers: 250px at the top, 400 below.
   */
  readonly reach?: Partial<Record<HeatSource, number>>;
};

const MAX_COLORS = 8;
const MAX_WAVES = 3;
const DEFAULT_REACH: Record<HeatSource, number> = {
  top: 0.2,
  bottom: 0.3,
  centre: 0.5,
};
/** Seconds the arcs take to grow out of the edge as a scene arrives. */
const INTRO_SECONDS = 1.6;
/** Seconds a beat's heat wave takes to roll out and die away. */
const WAVE_SECONDS = 1.4;
/** Arc travel: base speed, and the extra each beat kicks in. */
const SPEED = 1.6;
const KICK = 0.9;
const KICK_DECAY = 0.14;

const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uColors[${MAX_COLORS}];
uniform float uColorCount;
uniform vec2 uOrigin;
uniform float uScale;
uniform float uAngle;
uniform float uSpacing;
uniform float uSpread;
uniform float uStretch;
uniform float uSharpness;
uniform float uHeat;
uniform float uFill;
uniform float uHaze;
uniform vec2 uWaves[${MAX_WAVES}];
uniform vec2 uIntro;
out vec4 outColor;

vec4 ramp(float v) {
  float x = clamp(v, 0.0, 1.0) * uColorCount;
  vec3 c = vec3(0.0);
  float keep = 1.0;
  for (int i = 0; i < ${MAX_COLORS}; i++) {
    if (float(i) >= uColorCount) break;
    float w = smoothstep(float(i), float(i) + 1.0, x);
    c = mix(c, uColors[i], w);
    keep *= 1.0 - w;
  }
  return vec4(c, 1.0 - keep);
}

void main() {
  vec2 R = max(uRes, vec2(1.0));
  vec2 uv = gl_FragCoord.xy / R;
  float t = uTime;

  vec2 P = (uv - uOrigin) * vec2(R.x / R.y, 1.0) * uScale;
  float ca = cos(uAngle);
  float sa = sin(uAngle);
  P = vec2(ca * P.x - sa * P.y, sa * P.x + ca * P.y);
  vec2 Q = P * vec2(uStretch, 1.0);
  float r = length(Q);
  float th = atan(Q.x, Q.y);

  float rise = pow(max(r, 1e-4), 0.65) * 6.5;
  float u = rise / uSpacing - t * 0.15;
  float f = fract(u);
  float sp = f < 0.6 ? 0.5 * f / 0.6 : 0.5 + 0.5 * (f - 0.6) / 0.4;

  float ang = exp(-pow(abs(th) / (0.68 * uSpread), 2.4));
  float wave = pow(sin(3.14159265 * sp), (1.6 + 2.6 * (1.0 - ang)) * uSharpness);

  float amp = 0.55 + 0.10 * smoothstep(0.14, 0.28, r)
                   + 0.10 * smoothstep(0.28, 0.43, r)
                   + 0.13 * smoothstep(0.43, 0.63, r)
                   + 0.12 * smoothstep(0.63, 0.85, r);
  float core = smoothstep(0.02, 0.12, r);
  amp *= core;

  float floorv = uFill * smoothstep(0.45, 0.85, r);
  float v = amp * ang * mix(wave, 1.0, floorv);
  v += uHaze * exp(-pow(th / uSpread, 2.0)) * smoothstep(0.03, 0.3, r);
  v *= uHeat;

  for (int k = 0; k < ${MAX_WAVES}; k++) {
    vec2 pulse = uWaves[k];
    if (pulse.y <= 0.0) continue;
    float band = rise - pulse.x;
    v += pulse.y * exp(-band * band / 0.2) * ang * core * mix(0.35, 1.0, wave);
  }
  v *= 1.0 - smoothstep(uIntro.x - 1.1, uIntro.x, rise);
  v += uIntro.y * exp(-pow((rise - uIntro.x + 0.45) / 0.4, 2.0)) * ang * core * mix(0.3, 1.0, wave) * 0.5;
  // Added for the video: the arcs die away by r = 1, so they stay in the
  // margins and leave the scene's content a calm middle.
  v *= 1.0 - smoothstep(0.62, 1.0, r);

  vec4 ink = ramp(v);
  outColor = vec4(clamp(ink.rgb, 0.0, ink.a), ink.a);
}`;

const UNIFORMS = [
  "uRes",
  "uTime",
  "uColors",
  "uColorCount",
  "uOrigin",
  "uScale",
  "uAngle",
  "uSpacing",
  "uSpread",
  "uStretch",
  "uSharpness",
  "uHeat",
  "uFill",
  "uHaze",
  "uWaves",
  "uIntro",
] as const;

const setUp = (gl: WebGL2RenderingContext) =>
  makeProgram(gl, FRAGMENT, UNIFORMS);

/** Where each source sits (0-1, y up) and which way its arcs open. */
const PLACE: Record<HeatSource, { x: number; y: number; angle: number }> = {
  top: { x: 0.5, y: 1.02, angle: Math.PI },
  bottom: { x: 0.5, y: -0.02, angle: 0 },
  centre: { x: 0.5, y: 0.5, angle: 0 },
};

/**
 * Arc time at `t` seconds into the scene: steady travel, plus a lurch
 * outwards on every beat that eases off before the next. Scenes start on
 * the beat, so the scene clock is the beat clock.
 */
export function arcTime(t: number): number {
  let kicks = 0;
  for (let b = 0; b <= t; b += BEAT) {
    kicks += 1 - Math.exp(-(t - b) / KICK_DECAY);
  }
  return SPEED * t + KICK * kicks;
}

/** The heat waves rolling out at `t`: the last few beats' [position, strength]. */
export function beatWaves(t: number): Float32Array {
  const waves = new Float32Array(MAX_WAVES * 2);
  const lastBeat = Math.floor(t / BEAT);
  for (let k = 0; k < MAX_WAVES; k++) {
    const age = t - (lastBeat - k) * BEAT;
    if (lastBeat - k < 0 || age >= WAVE_SECONDS) continue;
    const life = 1 - age / WAVE_SECONDS;
    waves[k * 2] = -0.4 + age * 3.8;
    waves[k * 2 + 1] = 0.45 * life ** 1.6;
  }
  return waves;
}

export const Heatwave = ({ style }: { readonly style: HeatwaveStyle }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, { program, uniforms: u }) => {
    const colors = style.colors.slice(0, MAX_COLORS);
    const intro = Math.min(1, t / INTRO_SECONDS);
    const eased = 1 - (1 - intro) * (1 - intro);

    gl.viewport(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    // Premultiplied: a second source lays its arcs over the first.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program);
    gl.uniform2f(u.uRes, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(u.uTime, arcTime(t));
    gl.uniform3fv(u.uColors, packColors(colors, MAX_COLORS));
    gl.uniform1f(u.uColorCount, colors.length);
    // Chunky arcs: fewer, wider bands in the short reach.
    gl.uniform1f(u.uSpacing, 1.45);
    gl.uniform1f(u.uStretch, 0.68 / 1.15);
    gl.uniform1f(u.uSharpness, 1);
    gl.uniform1f(u.uHeat, 1.1);
    gl.uniform1f(u.uFill, 0.3);
    gl.uniform1f(u.uHaze, 0.025);
    gl.uniform2fv(u.uWaves, beatWaves(t));
    gl.uniform2f(
      u.uIntro,
      intro >= 1 ? 1000 : -0.6 + eased * 10.6,
      intro >= 1 ? 0 : 1 - eased,
    );
    for (const source of style.sources) {
      const place = PLACE[source];
      gl.uniform2f(u.uOrigin, place.x, place.y);
      // r = 1 at `reach` frame heights from the source.
      const reach = style.reach?.[source] ?? DEFAULT_REACH[source];
      gl.uniform1f(u.uScale, (source === "centre" ? 0.5 : 1) / reach);
      gl.uniform1f(u.uAngle, place.angle);
      gl.uniform1f(u.uSpread, source === "centre" ? 6 : 1.35);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  });

  return <ShaderCanvas canvas={canvas} />;
};
