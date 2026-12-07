import { useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  clamp01,
  makeProgram,
  recentBeats,
  rgb,
  ShaderCanvas,
  useGl,
} from "./webgl";

/**
 * A rolling sea of colour seen from above, its swells catching the light.
 * Adapted from React Bits' Gradient Waves (reactbits.dev, MIT + Commons
 * Clause); see ./webgl for what changed. A click raised a swell where you
 * clicked; here one rolls in every other beat, from alternating sides.
 */
export type GradientWavesStyle = {
  readonly horizon: string;
  readonly wave: string;
  readonly crest: string;
  /** Ink on a light scene colour, rather than light on a dark one. */
  readonly light?: boolean;
  readonly opacity?: number;
};

const MAX_SWELLS = 4;
const SWELL_SECONDS = 3.2;
const SWELL_GAIN = 2.8;
const SWELL_WIDTH = 8;
/** Beats between swells. */
const SWELL_EVERY = 2;
const INTRO_SECONDS = 2.6;
const CAMERA_HEIGHT = 30;
const MARCH_STEPS = 84;

/** React Bits' defaults: the sea's shape, camera and light. */
const SEA = {
  speed: 0.4,
  amplitude: 2.5,
  waveScale: 1.1,
  waveRatio: 0.9,
  swell: 35,
  turbulence: 20,
  tilt: (64 * Math.PI) / 180,
  zoom: 1,
  height: 5.5,
  fogDepth: 15,
  relief: 1,
  lightAngle: (120 * Math.PI) / 180,
  sheen: 0,
  brightness: 1,
} as const;

/** Where on screen (0-1, y down) each swell rises, in turn. */
const SWELL_SPOTS: readonly [number, number][] = [
  [0.3, 0.82],
  [0.72, 0.76],
  [0.5, 0.9],
  [0.2, 0.7],
];

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform float uAmplitude;
uniform float uWaveScale;
uniform float uWaveRatio;
uniform float uSwell;
uniform float uTurbulence;
uniform float uHeight;
uniform float uTilt;
uniform float uZoom;
uniform float uFogDepth;
uniform float uBrightness;
uniform float uOpacity;
uniform vec3 uHorizon;
uniform vec3 uWave;
uniform vec3 uCrest;
uniform float uLight;
uniform vec3 uSun;
uniform float uRelief;
uniform float uSheen;
uniform float uSteps;
uniform float uStride;
uniform vec3 uIntro;
uniform vec3 uSwells[${MAX_SWELLS}];
uniform float uSwellWidth;
out vec4 outColor;

const float FAR = 4000.0;

vec3 surface(vec2 xy) {
  vec2 freq = vec2(uWaveScale / 7.0, (uWaveScale * uWaveRatio) / 3.0);
  vec4 tc = vec4(uTime / 0.130, uTime / 0.810, uTime / 0.200, uTime / 0.710);
  float a = xy.x + tc.x;
  float swellPhase = (xy.y + a) / 20.0 + tc.y;
  float bend = uSwell * cos(swellPhase) / 20.0;
  float mx = a + uSwell * sin(swellPhase);
  float crossPhase = xy.x / 23.0 + tc.w;
  float my = xy.y - tc.z + uTurbulence * cos(crossPhase);
  float twist = -uTurbulence * sin(crossPhase) / 23.0;
  float cx = cos(mx * freq.x);
  float cy = cos(my * freq.y);
  float rise = 1.0;
  if (uIntro.z > 0.0) rise = mix(1.0, smoothstep(uIntro.y * 0.45, uIntro.y * 1.6, xy.x), uIntro.z);
  float amp = uAmplitude * rise;
  float h = (sin(mx * freq.x) + sin(my * freq.y)) * amp + uHeight;
  float dx = amp * (freq.x * cx * (1.0 + bend) + freq.y * cy * twist);
  float dy = amp * (freq.x * cx * bend + freq.y * cy);
  for (int k = 0; k < ${MAX_SWELLS}; k++) {
    vec3 sw = uSwells[k];
    if (sw.z <= 0.0) continue;
    float u = (xy.x - sw.x) / uSwellWidth;
    float v = (xy.y - sw.y) / (uSwellWidth * 3.5);
    float bump = sw.z * exp(-u * u - v * v);
    h += bump;
    dx += bump * (-2.0 * u / uSwellWidth);
    dy += bump * (-2.0 * v / (uSwellWidth * 3.5));
  }
  return vec3(h, dx, dy);
}

float march(vec3 origin, vec3 dir) {
  float dist = 0.0;
  for (int i = 0; i < 128; i++) {
    if (float(i) >= uSteps) break;
    float gap = origin.z + dist * dir.z - surface(origin.xy + dist * dir.xy).x;
    if (abs(gap) < 0.002 * dist + 0.01) break;
    dist += uStride * gap;
    if (!(abs(dist) < FAR)) return FAR;
  }
  return dist;
}

void main() {
  float c;
  float s;
  float vfov = (3.14159 / 2.3) / max(uZoom, 0.05);
  vec3 cam = vec3(0.0, 0.0, ${CAMERA_HEIGHT.toFixed(1)});
  vec2 uv = gl_FragCoord.xy / uResolution - 0.5;
  uv.x *= uResolution.x / uResolution.y;
  uv.y *= -1.0;

  vec3 dir = vec3(0.0, 0.0, -1.0);
  float ulen = length(uv);
  float xrot = vfov * ulen;
  c = cos(xrot);
  s = sin(xrot);
  dir = mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c) * dir;
  vec2 nuv = ulen > 1e-5 ? uv / ulen : vec2(1.0, 0.0);
  dir = mat3(nuv.x, -nuv.y, 0.0, nuv.y, nuv.x, 0.0, 0.0, 0.0, 1.0) * dir;
  c = cos(uTilt);
  s = sin(uTilt);
  dir = mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c) * dir;

  float dist = march(cam, dir);
  vec3 pos = cam + dist * dir;
  vec3 field = surface(pos.xy);
  vec3 view = -dir;

  float crest = clamp((field.x - uHeight) / max(2.0 * uAmplitude, 0.001) * 0.5 + 0.5, 0.0, 1.0);
  vec3 body = mix(uWave, uCrest, smoothstep(0.45, 1.0, crest) * 0.5);
  vec3 normal = normalize(vec3(-field.yz * (1.0 + 1.5 * uRelief), 1.0));
  float diffuse = clamp(dot(normal, uSun) * 0.5 + 0.5, 0.0, 1.0);
  float lightness = mix(1.0, diffuse * diffuse * (3.0 - 2.0 * diffuse), uRelief);
  float sheen = pow(clamp(dot(normal, normalize(uSun + view)), 0.0, 1.0), 14.0) * uSheen * (0.4 + 0.6 * uRelief);
  float rim = pow(1.0 - clamp(dot(normal, view), 0.0, 1.0), 3.0);

  vec3 col;
  float alpha;
  float haze = 1.0 - exp(-dist / (uFogDepth * 5.0));
  float fade = 1.0 - smoothstep(0.35, 1.0, haze);
  if (uLight < 0.5) {
    vec3 lit = mix(uHorizon * 0.18, body, lightness) + uCrest * sheen;
    lit = mix(lit, uHorizon, rim * 0.15 * uRelief);
    col = mix(lit, uHorizon, smoothstep(0.0, 1.0, haze)) * 0.85 * uBrightness;
    alpha = fade;
  } else {
    vec3 hue = mix(uHorizon, body, 0.35 + 0.65 * lightness);
    float density = mix(0.16, 0.9, 1.0 - lightness);
    density *= 1.0 - clamp(sheen, 0.0, 1.0) * 0.85;
    density *= 1.0 - 0.5 * smoothstep(0.0, 1.0, haze);
    col = hue;
    alpha = fade * clamp(density * uBrightness, 0.0, 1.0);
  }

  col = clamp(col, 0.0, 1.0);
  alpha = clamp(alpha, 0.0, 1.0) * uIntro.x * uOpacity;
  outColor = vec4(col * alpha, alpha);
}`;

const UNIFORMS = [
  "uResolution",
  "uTime",
  "uAmplitude",
  "uWaveScale",
  "uWaveRatio",
  "uSwell",
  "uTurbulence",
  "uHeight",
  "uTilt",
  "uZoom",
  "uFogDepth",
  "uBrightness",
  "uOpacity",
  "uHorizon",
  "uWave",
  "uCrest",
  "uLight",
  "uSun",
  "uRelief",
  "uSheen",
  "uSteps",
  "uStride",
  "uIntro",
  "uSwells",
  "uSwellWidth",
] as const;

const setUp = (gl: WebGL2RenderingContext) =>
  makeProgram(gl, FRAGMENT, UNIFORMS);

const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/** Where the ray through a screen point (0-1, y down) meets the calm sea. */
export function groundAt(
  point: readonly [number, number],
  aspect: number,
): [number, number] | null {
  const uvx = (point[0] - 0.5) * aspect;
  const uvy = point[1] - 0.5;
  const vfov = Math.PI / 2.3 / SEA.zoom;
  const length = Math.hypot(uvx, uvy);
  const turn = vfov * length;
  let dir = [0, -Math.sin(turn), -Math.cos(turn)];
  const nx = length > 1e-5 ? uvx / length : 1;
  const ny = length > 1e-5 ? uvy / length : 0;
  dir = [nx * dir[0] + ny * dir[1], -ny * dir[0] + nx * dir[1], dir[2]];
  const cp = Math.cos(SEA.tilt);
  const sp = Math.sin(SEA.tilt);
  dir = [cp * dir[0] - sp * dir[2], dir[1], sp * dir[0] + cp * dir[2]];
  if (dir[2] > -0.02) return null;
  const travel = (CAMERA_HEIGHT - SEA.height) / -dir[2];
  return [dir[0] * travel, dir[1] * travel];
}

/** The swells rolling at `t`: [x, y, height] each, and the tallest. */
export function swellsAt(t: number): { data: Float32Array; peak: number } {
  const data = new Float32Array(MAX_SWELLS * 3);
  let peak = 0;
  const aspect = CANVAS_WIDTH / CANVAS_HEIGHT;
  recentBeats(t, BEAT, SWELL_EVERY, MAX_SWELLS).forEach((at, index) => {
    const age = t - at;
    if (age >= SWELL_SECONDS) return;
    const spot = SWELL_SPOTS[Math.round(at / (BEAT * SWELL_EVERY)) % 4];
    const ground = groundAt(spot, aspect);
    if (!ground) return;
    const life = age / SWELL_SECONDS;
    const envelope = (1 - Math.exp(-age / 0.25)) * Math.pow(1 - life, 1.6);
    const lift = SEA.amplitude * SWELL_GAIN * envelope;
    data.set([ground[0] - age * 12, ground[1], lift], index * 3);
    peak = Math.max(peak, lift);
  });
  return { data, peak };
}

export const GradientWaves = ({
  style,
}: {
  readonly style: GradientWavesStyle;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, { program, uniforms: u }) => {
    const slope =
      SEA.amplitude *
      ((SEA.waveScale / 7) * (1 + Math.abs(SEA.swell) / 20) +
        ((SEA.waveScale * SEA.waveRatio) / 3) *
          (1 + Math.abs(SEA.turbulence) / 23));
    const progress = clamp01(t / INTRO_SECONDS);
    const shown = Math.min(1, progress / 0.22);
    const crest =
      160 * Math.pow(3 / 160, easeInOut(Math.max(0, (progress - 0.1) / 0.9)));
    const settle = clamp01((progress - 0.75) / 0.25);
    const swells = swellsAt(t);
    const elevation = 0.52;

    gl.viewport(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.useProgram(program);
    gl.uniform2f(u.uResolution, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(u.uTime, t * SEA.speed);
    gl.uniform1f(u.uAmplitude, SEA.amplitude);
    gl.uniform1f(u.uWaveScale, SEA.waveScale);
    gl.uniform1f(u.uWaveRatio, SEA.waveRatio);
    gl.uniform1f(u.uSwell, SEA.swell);
    gl.uniform1f(u.uTurbulence, SEA.turbulence);
    gl.uniform1f(u.uHeight, SEA.height);
    gl.uniform1f(u.uTilt, SEA.tilt);
    gl.uniform1f(u.uZoom, SEA.zoom);
    gl.uniform1f(u.uFogDepth, SEA.fogDepth);
    gl.uniform1f(u.uBrightness, SEA.brightness);
    gl.uniform1f(u.uOpacity, 1);
    gl.uniform3fv(u.uHorizon, rgb(style.horizon));
    gl.uniform3fv(u.uWave, rgb(style.wave));
    gl.uniform3fv(u.uCrest, rgb(style.crest));
    gl.uniform1f(u.uLight, style.light ? 1 : 0);
    gl.uniform3f(
      u.uSun,
      Math.cos(elevation) * Math.cos(SEA.lightAngle),
      Math.cos(elevation) * Math.sin(SEA.lightAngle),
      Math.sin(elevation),
    );
    gl.uniform1f(u.uRelief, SEA.relief);
    gl.uniform1f(u.uSheen, SEA.sheen);
    gl.uniform1f(u.uSteps, MARCH_STEPS);
    gl.uniform1f(
      u.uStride,
      0.9 / Math.max(1, (slope + (swells.peak * 0.86) / SWELL_WIDTH) / 1.5),
    );
    gl.uniform3f(
      u.uIntro,
      shown * shown * (3 - 2 * shown),
      crest,
      1 - settle * settle * (3 - 2 * settle),
    );
    gl.uniform3fv(u.uSwells, swells.data);
    gl.uniform1f(u.uSwellWidth, SWELL_WIDTH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  });

  return <ShaderCanvas canvas={canvas} opacity={style.opacity ?? 1} />;
};
