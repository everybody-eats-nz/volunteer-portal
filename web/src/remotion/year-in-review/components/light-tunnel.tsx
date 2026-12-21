import { useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  CANVAS_HEIGHT,
  CANVAS_PER_CSS_PIXEL,
  CANVAS_WIDTH,
  makeProgram,
  rgb,
  ShaderCanvas,
  useGl,
} from "./webgl";

/**
 * A tunnel of glowing cables streaming towards a point in the middle, with
 * light pulses racing along them. Adapted from React Bits' Light Tunnel
 * (reactbits.dev, MIT + Commons Clause); see ./webgl for what changed. The
 * click surge, a ring of light rushing down the tunnel, fires every other
 * beat.
 */
export type LightTunnelStyle = {
  readonly cable: string;
  readonly pulse: string;
  readonly tunnel: string;
  /** Ink on a light scene colour, rather than light on a dark one. */
  readonly light?: boolean;
  readonly opacity?: number;
};

/** Seconds the tunnel takes to open as the scene arrives. */
const INTRO_SECONDS = 1.8;
/** Beats between surges. */
const SURGE_EVERY = 2;
const SPEED = 0.1;
/** Inward: the pulses and surges run towards the middle. */
const FLOW = -1;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uScale;
uniform float uRatio;
uniform float uTime;
uniform float uDrift;
uniform float uBend;
uniform float uCount;
uniform float uSwing;
uniform float uWave;
uniform float uWidth;
uniform float uPulseWidth;
uniform float uHead;
uniform float uTail;
uniform float uChance;
uniform float uSpacing;
uniform float uPulseSpeed;
uniform float uFlow;
uniform float uHalo;
uniform float uGlow;
uniform float uBrightness;
uniform float uVariance;
uniform float uBody;
uniform float uFadeNear;
uniform float uFadeFar;
uniform vec3 uCable;
uniform vec3 uPulse;
uniform vec3 uTunnel;
uniform vec3 uSurge;
uniform float uReveal;
uniform float uLight;
uniform float uOpacity;
out vec4 outColor;

const float TAU = 6.2831853;

vec3 inkOf(vec3 color, float depthOfInk) {
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float peak = max(color.r, max(color.g, color.b));
  float chroma = (peak - min(color.r, min(color.g, color.b))) / max(peak, 0.001);
  return color * min(1.0, mix(depthOfInk, depthOfInk * 1.7, chroma) / max(luma, 0.001));
}

float hash(float n) {
  return fract(sin(n * 127.1) * 43758.5453);
}

vec2 bendAt(float depth) {
  float reach = 1.0 - exp(-max(depth, 0.0) * 0.55);
  vec2 wobble = vec2(sin(uDrift * 0.37 + depth * 0.31), cos(uDrift * 0.29 + depth * 0.23)) * uBend;
  return wobble * reach;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uScale;
  float depth = -log(max(length(p), 1e-5));
  vec2 q = p;
  for (int i = 0; i < 4; i++) {
    q = p - bendAt(depth);
    depth = -log(max(length(q), 1e-5));
  }
  float r = length(q);
  float px = r * uScale;
  float turn = atan(q.y, q.x) / TAU;
  float s = turn - uSwing - uWave * sin(depth * 1.2 + uDrift * 0.5);
  float cell = floor(s * uCount);
  float spacing = TAU * px / uCount;
  float near = smoothstep(0.55, 1.25, r);
  float width = uWidth * (1.0 + near * 1.2);
  float soft = uRatio * (0.55 + near * 0.9);
  float tight = uRatio * uHalo * (1.0 + near);
  float wide = tight * 4.5;

  float lines = 0.0;
  float body = 0.0;
  vec3 glow = vec3(0.0);
  float strokes = 0.0;
  for (int k = -3; k <= 3; k++) {
    float i = cell + float(k);
    float id = mod(i, uCount);
    float h1 = hash(id);
    float h2 = hash(id + 17.0);
    float h3 = hash(id + 41.0);
    float h4 = hash(id + 73.0);
    float center = (i + 0.5 + (h1 - 0.5) * 0.55) / uCount;
    center += 0.12 * sin(depth * (0.8 + h2 * 0.9) + uDrift * (0.4 + h3 * 0.5) + h4 * TAU) / uCount;
    float d = abs(s - center) * TAU * px;
    float shade = 1.0 + uVariance * (h3 - 0.5) * 0.9;
    float reach = smoothstep(spacing * 2.4, spacing * 1.4, d);

    lines += smoothstep(width + soft, width - soft, d) * shade;
    body += exp(-d / max(spacing * 0.22, 0.001)) * shade * reach;

    float x = depth * uSpacing + uTime * uPulseSpeed * (0.55 + h2 * 0.6) * uFlow + h4 * 7.0;
    float lead = (fract(x) - 0.5) / uSpacing * uFlow;
    float lit = step(hash(id * 3.7 + floor(x) * 13.1), uChance);
    float limit = 0.5 / uSpacing;
    float head = exp(-pow(max(-lead, 0.0) / uHead, 2.0)) * smoothstep(-limit, -limit * 0.8, lead);
    float tail = exp(-max(lead, 0.0) / uTail) * smoothstep(limit, limit * 0.55, lead);
    float pulse = (lead < 0.0 ? head : tail) * lit;
    float ring = uSurge.y * exp(-pow((depth - uSurge.x) / uSurge.z, 2.0));
    pulse = max(pulse, ring);
    float hot = pulse * (lead < 0.0 ? 1.0 : exp(-max(lead, 0.0) / (uTail * 0.35)));

    float core = uPulseWidth * width + 0.35 * uRatio;
    float stroke = smoothstep(core + soft, core - soft, d);
    float bloom = (exp(-d / tight) * 0.7 + exp(-d / wide) * 0.18) * uGlow * reach;
    vec3 tint = mix(uPulse, vec3(1.0), hot * 0.55 * (1.0 - uLight));
    glow += tint * pulse * (stroke * 1.5 + bloom) * shade;
    strokes += pulse * stroke * shade;
  }

  float lod = smoothstep(4.0, 1.2, spacing);
  float average = min(2.0 * uWidth / max(spacing, 0.001), 1.0);
  lines = mix(lines, average, lod);
  glow = mix(glow, uPulse * average * 0.6 * uChance, lod);
  strokes = mix(strokes, average * 0.6 * uChance, lod);
  body = mix(body, 1.0, lod) * uBody;

  float rr = r * 0.25;
  float fade = smoothstep(0.0, uFadeNear, rr) * smoothstep(uFadeFar, uFadeFar * 0.55, rr);
  fade *= smoothstep(uReveal - 0.6, uReveal, depth);

  if (uLight > 0.5) {
    float hairline = clamp(lines * 0.26 + body * 0.2, 0.0, 1.0);
    float stroke = clamp(strokes * 1.6, 0.0, 1.0);
    float haze = clamp(length(glow) * 0.12, 0.0, 0.25);
    float ink = clamp(hairline + stroke + haze, 0.0, 1.0) * fade * uOpacity;
    vec3 tone = mix(inkOf(uCable, 0.3), inkOf(uPulse, 0.16), clamp(stroke + haze * 2.0, 0.0, 1.0));
    tone = mix(tone, inkOf(uTunnel, 0.3), clamp(body * uBody, 0.0, 1.0) * 0.5);
    outColor = vec4(tone * ink, ink);
    return;
  }

  vec3 light = (uCable * lines * 0.12 + uTunnel * body * 0.35 + glow) * uBrightness * fade;
  vec3 mapped = (1.0 - exp(-light * 1.4)) * uOpacity;
  outColor = vec4(mapped, max(mapped.r, max(mapped.g, mapped.b)));
}`;

const UNIFORMS = [
  "uResolution",
  "uScale",
  "uRatio",
  "uTime",
  "uDrift",
  "uBend",
  "uCount",
  "uSwing",
  "uWave",
  "uWidth",
  "uPulseWidth",
  "uHead",
  "uTail",
  "uChance",
  "uSpacing",
  "uPulseSpeed",
  "uFlow",
  "uHalo",
  "uGlow",
  "uBrightness",
  "uVariance",
  "uBody",
  "uFadeNear",
  "uFadeFar",
  "uCable",
  "uPulse",
  "uTunnel",
  "uSurge",
  "uReveal",
  "uLight",
  "uOpacity",
] as const;

const setUp = (gl: WebGL2RenderingContext) =>
  makeProgram(gl, FRAGMENT, UNIFORMS);

/** The latest surge at `t`: [depth, brightness]. */
export function surgeAt(t: number): [number, number] {
  const period = BEAT * SURGE_EVERY;
  const age = t - Math.floor(t / period + 1e-6) * period;
  const travel = age * 2.6;
  const depth = FLOW > 0 ? 3.4 - travel : -0.6 + travel;
  const level = age < 2.4 ? Math.min(1, age / 0.12) * Math.exp(-age * 1.1) : 0;
  return [depth, level];
}

export const LightTunnel = ({
  style,
}: {
  readonly style: LightTunnelStyle;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, { program, uniforms: u }) => {
    const time = t * SPEED;
    const drift = t * (SPEED + 0.2);
    const reveal = Math.min(1, t / INTRO_SECONDS);
    const eased = reveal * reveal * (3 - 2 * reveal);
    const ratio = CANVAS_PER_CSS_PIXEL;
    const [surgeDepth, surgeLevel] = surgeAt(t);
    // React Bits' defaults, apart from the colours.
    const pulseLength = 0.28 * 1.2;
    const pulseBlend = 0.6;

    gl.viewport(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.useProgram(program);
    gl.uniform2f(u.uResolution, CANVAS_WIDTH, CANVAS_HEIGHT);
    // The tunnel's mouth spans the frame's height, not just its width.
    gl.uniform1f(u.uScale, CANVAS_HEIGHT * 0.32);
    gl.uniform1f(u.uRatio, ratio);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uDrift, drift);
    gl.uniform1f(u.uBend, 0.4 * 0.45);
    gl.uniform1f(u.uCount, 56);
    gl.uniform1f(u.uSwing, (Math.sin(drift * 0.9) * 0.5 * 0.5) / (Math.PI * 2));
    gl.uniform1f(u.uWave, 0.3 * 0.15);
    gl.uniform1f(u.uWidth, (0.25 + 0.35 * 1.5) * ratio);
    gl.uniform1f(u.uPulseWidth, 0.6 + 0.9);
    gl.uniform1f(u.uHead, pulseLength * (0.08 + pulseBlend * 0.22));
    gl.uniform1f(u.uTail, pulseLength * (0.5 + pulseBlend * 0.7));
    gl.uniform1f(u.uChance, 0.5);
    gl.uniform1f(u.uSpacing, 0.4);
    gl.uniform1f(u.uPulseSpeed, 2 * 4);
    gl.uniform1f(u.uFlow, FLOW);
    gl.uniform1f(u.uHalo, 1.2 + 0.15 * 8);
    gl.uniform1f(u.uGlow, 1);
    gl.uniform1f(u.uBrightness, 1);
    gl.uniform1f(u.uVariance, 1);
    gl.uniform1f(u.uBody, 0.25);
    gl.uniform1f(u.uFadeNear, 0.5);
    gl.uniform1f(u.uFadeFar, 2);
    gl.uniform3fv(u.uCable, rgb(style.cable));
    gl.uniform3fv(u.uPulse, rgb(style.pulse));
    gl.uniform3fv(u.uTunnel, rgb(style.tunnel));
    gl.uniform3f(u.uSurge, surgeDepth, surgeLevel, 0.22);
    gl.uniform1f(u.uReveal, 1.7 - eased * 3.6);
    gl.uniform1f(u.uLight, style.light ? 1 : 0);
    gl.uniform1f(u.uOpacity, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  });

  return <ShaderCanvas canvas={canvas} opacity={style.opacity ?? 1} />;
};
