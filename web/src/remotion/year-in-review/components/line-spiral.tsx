import { useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  type Bloom,
  bindTexture,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  clamp01,
  drawTo,
  makeBloom,
  makeProgram,
  makeTarget,
  packColors,
  type Program,
  recentBeats,
  ShaderCanvas,
  type Target,
  useGl,
} from "./webgl";

/**
 * Glowing lines spiralling down a tunnel, layered and bloomed. Adapted from
 * React Bits' Line Spiral (reactbits.dev, MIT + Commons Clause); see
 * ./webgl for what changed. A click burst surged the spiral forward and
 * sent a pulse of light down it; here every beat surges it and every other
 * beat sends a pulse, so it pumps with the kick.
 */
export type LineSpiralStyle = {
  readonly colors: readonly string[];
  /** Ink on a light scene colour, rather than light on a dark one. */
  readonly light?: boolean;
  readonly opacity?: number;
};

const MAX_COLORS = 8;
const MAX_PULSES = 3;
const MAX_LAYERS = 4;
const BLOOM_LEVELS = 4;
const INTRO_SECONDS = 2.4;
const PULSE_SECONDS = 2.2;
/** How much each beat surges the spiral, and beats between pulses. */
const SURGE_PER_BEAT = 0.45;
const PULSE_EVERY = 2;
/** Integration step for the spiral's travel: an exact divisor of a frame. */
const STEP = 1 / 240;

/** React Bits' defaults, apart from the colours. */
const SPIRAL = {
  colorSpread: 1,
  colorSpeed: 0.15,
  lines: 5,
  layers: 3,
  twist: 1,
  /** Clockwise. */
  turn: -1,
  speed: 1,
  spin: 0.2,
  thickness: 1,
  warp: 0.5,
  streaks: 0.6,
  depth: 1,
  blur: 0.35,
  glow: 0.6,
  brightness: 1,
} as const;

const SCENE = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uLook;
uniform float uFocal;
uniform float uTravel;
uniform float uSpin;
uniform float uTwist;
uniform float uLines;
uniform float uLayers;
uniform float uWidth;
uniform float uWarp;
uniform float uWave;
uniform float uReach;
uniform float uBlur;
uniform float uSpread;
uniform float uHue;
uniform float uStreaks;
uniform float uStreakPhase;
uniform vec3 uColors[${MAX_COLORS}];
uniform float uColorCount;
uniform vec4 uPulses[${MAX_PULSES}];
uniform float uIntro;
uniform float uIntroHead;
out vec4 outColor;

const float TAU = 6.28318530718;

vec3 tint(float t) {
  float x = fract(t) * uColorCount;
  float i = floor(x);
  float f = x - i;
  f = f * f * (3.0 - 2.0 * f);
  int a = int(i);
  int b = int(mod(i + 1.0, uColorCount));
  return mix(uColors[a], uColors[b], f);
}

float hash(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

vec3 strand(float k, float d, float layer, float depth, float halfWidth, float edge, float lz) {
  float id = mod(k, uLines) + layer * 13.0;
  float h1 = hash(id);
  float h2 = hash(id + 41.0);
  halfWidth *= 0.7 + 0.6 * hash(id + 7.0);
  float w = max(halfWidth, edge * 0.5);
  float t = clamp((w + edge - d) / (2.0 * edge), 0.0, 1.0);
  float body = t * t * (3.0 - 2.0 * t) * min(1.0, halfWidth / w);
  if (body <= 0.0) return vec3(0.0);
  body *= 1.0 - 0.35 * smoothstep(0.0, w + edge, d);
  float world = depth + uTravel;
  float band = pow(0.5 + 0.5 * sin(world * 1.1 + h1 * TAU + uStreakPhase), 6.0);
  float streak = mix(1.0, 0.3 + 2.6 * band, uStreaks);
  float strength = 0.35 + 0.65 * h2;
  float front = uIntro - h1 * 0.4;
  float reveal = smoothstep(front - 0.3, front, lz);
  float head = exp(-pow((lz - front) / 0.12, 2.0)) * uIntroHead;
  vec3 tone = tint(world * 0.06 * uSpread + uHue + h1 * 0.12);
  return tone * body * (strength * streak * reveal + head * 2.5);
}

float pulses(float lz) {
  float lift = 0.0;
  for (int k = 0; k < ${MAX_PULSES}; k++) {
    vec4 pulse = uPulses[k];
    if (pulse.w <= 0.0) continue;
    float band = lz - pulse.x;
    lift += pulse.y * exp(-band * band / 0.05);
  }
  return lift;
}

void main() {
  float px = 1.0 / uRes.y;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) * px - uLook;
  float r = max(length(uv), 1e-3);
  float angle = atan(uv.y, uv.x);
  float lr = log(r);
  float wave = uWarp * (0.55 * sin(lr * 1.9 + uWave) + 0.3 * sin(lr * 3.7 - uWave * 1.37 + 2.1));
  float slope = uWarp * (1.045 * cos(lr * 1.9 + uWave) + 1.11 * cos(lr * 3.7 - uWave * 1.37 + 2.1));
  vec3 light = vec3(0.0);
  for (int i = 0; i < ${MAX_LAYERS}; i++) {
    float layer = float(i);
    if (layer >= uLayers) break;
    float share = layer / max(uLayers - 1.0, 1.0);
    float radius = pow(1.8, layer);
    float depth = radius * uFocal / r;
    float far = 1.0 - smoothstep(uReach * 0.12, uReach, depth);
    if (far <= 0.0) continue;
    float lz = log(depth);
    float twist = uTwist * mix(1.0, 1.3, share);
    float bend = slope - twist;
    float gap = r * TAU / (uLines * sqrt(1.0 + bend * bend)) / px;
    float dense = smoothstep(2.5, 7.0, gap);
    float spin = uSpin * mix(1.0, 0.5, share) + hash(layer + 91.0) * TAU;
    float phase = (angle - twist * lz - spin - wave) * uLines / TAU;
    float nearest = floor(phase + 0.5);
    float offset = phase - nearest;
    float halfWidth = uWidth * r / radius / px;
    float soft = uBlur * 0.016 * max(log(1.6 / depth), 0.0) / px;
    float edge = sqrt(soft * soft + 0.36);
    float lift = pulses(lz);
    float weight = far * dense * mix(1.0, 0.55, share);
    vec3 lit = strand(nearest, abs(offset) * gap, layer, depth, halfWidth, edge, lz);
    lit += strand(nearest + sign(offset), (1.0 - abs(offset)) * gap, layer, depth, halfWidth, edge, lz);
    light += (lit * (1.0 + lift) + vec3(dot(lit, vec3(0.3333))) * lift * 0.8) * weight;
  }
  outColor = vec4(light, 1.0);
}`;

const COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uExposure;
uniform float uGlow;
uniform float uLightMode;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uScene, uv).rgb * uExposure + texture(uBloom, uv).rgb * uGlow;
  vec3 col = 1.0 - exp(-c);
  float top = max(max(col.r, col.g), col.b);
  if (uLightMode > 0.5) {
    vec3 hue = col / max(top, 1e-3);
    float lum = dot(hue, vec3(0.2126, 0.7152, 0.0722));
    vec3 ink = clamp(hue * (0.42 / max(lum, 0.22)), 0.0, 1.0);
    ink = mix(ink, vec3(0.11, 0.12, 0.16), clamp(1.0 - (top - min(min(col.r, col.g), col.b)) * 3.0, 0.0, 1.0) * 0.85);
    float alpha = clamp(top * 1.4 - 0.05, 0.0, 1.0) * 0.95;
    outColor = vec4(ink * alpha, alpha);
    return;
  }
  outColor = vec4(col, top);
}`;

const SCENE_UNIFORMS = [
  "uRes",
  "uLook",
  "uFocal",
  "uTravel",
  "uSpin",
  "uTwist",
  "uLines",
  "uLayers",
  "uWidth",
  "uWarp",
  "uWave",
  "uReach",
  "uBlur",
  "uSpread",
  "uHue",
  "uStreaks",
  "uStreakPhase",
  "uColors",
  "uColorCount",
  "uPulses",
  "uIntro",
  "uIntroHead",
] as const;

const COMPOSITE_UNIFORMS = [
  "uScene",
  "uBloom",
  "uRes",
  "uExposure",
  "uGlow",
  "uLightMode",
] as const;

type State = {
  scene: Program<(typeof SCENE_UNIFORMS)[number]>;
  composite: Program<(typeof COMPOSITE_UNIFORMS)[number]>;
  target: Target;
  bloom: Bloom;
};

function setUp(gl: WebGL2RenderingContext): State | null {
  const scene = makeProgram(gl, SCENE, SCENE_UNIFORMS);
  const composite = makeProgram(gl, COMPOSITE, COMPOSITE_UNIFORMS);
  const target = makeTarget(gl, CANVAS_WIDTH, CANVAS_HEIGHT);
  const bloom = makeBloom(gl, CANVAS_WIDTH, CANVAS_HEIGHT, BLOOM_LEVELS);
  if (!scene || !composite || !target || !bloom) return null;
  return { scene, composite, target, bloom };
}

/**
 * The spiral's clock at `t` seconds into the scene, stepped exactly as
 * React Bits steps it per animation frame, with a burst on every beat:
 * how far it has travelled and spun, and its streak phase.
 */
export function spiralClock(t: number) {
  let travel = 0;
  let spin = 0;
  let streak = 0;
  let surge = 0;
  const steps = Math.round(t / STEP);
  const stepsPerBeat = Math.round(BEAT / STEP);
  for (let i = 0; i < steps; i++) {
    if (i % stepsPerBeat === 0) surge = Math.min(1.5, surge + SURGE_PER_BEAT);
    const now = i * STEP;
    surge *= Math.exp(-STEP / 0.5);
    const ramp = clamp01(now / INTRO_SECONDS);
    const pace = SPIRAL.speed * (0.4 + 0.6 * ramp * ramp) * (1 + surge * 3);
    travel += STEP * pace * 1.6;
    spin += STEP * SPIRAL.spin * (1 + surge * 2);
    streak += STEP * (0.8 + surge * 2);
  }
  return { travel, spin, streak };
}

export const LineSpiral = ({ style }: { readonly style: LineSpiralStyle }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, { scene, composite, target, bloom }) => {
    const colors = style.colors.slice(0, MAX_COLORS);
    const reach = 12 * SPIRAL.depth;
    const clock = spiralClock(t);
    const aspect = CANVAS_WIDTH / CANVAS_HEIGHT;
    const pulseData = new Float32Array(MAX_PULSES * 4);
    recentBeats(t, BEAT, PULSE_EVERY, MAX_PULSES).forEach((at, index) => {
      const age = t - at;
      if (age >= PULSE_SECONDS) return;
      const life = 1 - age / PULSE_SECONDS;
      pulseData.set(
        [Math.log(reach) - age * 1.9, 6 * life * life, 0, 1],
        index * 4,
      );
    });
    const ramp = clamp01(t / INTRO_SECONDS);
    const eased = 1 - Math.pow(1 - ramp, 3);

    gl.disable(gl.BLEND);
    const u = scene.uniforms;
    gl.useProgram(scene.program);
    gl.uniform2f(u.uRes, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform2f(
      u.uLook,
      Math.sin(t * 0.21) * 0.025 * aspect,
      Math.sin(t * 0.17 + 1.3) * 0.025,
    );
    gl.uniform1f(u.uFocal, 0.9);
    gl.uniform1f(u.uTravel, clock.travel);
    gl.uniform1f(u.uSpin, clock.spin * SPIRAL.turn);
    gl.uniform1f(u.uTwist, SPIRAL.twist * 2.6 * SPIRAL.turn);
    gl.uniform1f(u.uLines, SPIRAL.lines);
    gl.uniform1f(u.uLayers, SPIRAL.layers);
    gl.uniform1f(u.uWidth, 0.0075 * SPIRAL.thickness);
    gl.uniform1f(u.uWarp, SPIRAL.warp * 0.4);
    gl.uniform1f(u.uWave, t * (0.45 + Math.abs(SPIRAL.speed) * 0.2));
    gl.uniform1f(u.uReach, reach);
    gl.uniform1f(u.uBlur, SPIRAL.blur * (style.light ? 0.3 : 1));
    gl.uniform1f(u.uSpread, SPIRAL.colorSpread);
    gl.uniform1f(u.uHue, t * SPIRAL.colorSpeed * 0.1);
    gl.uniform1f(u.uStreaks, SPIRAL.streaks);
    gl.uniform1f(u.uStreakPhase, clock.streak);
    gl.uniform3fv(u.uColors, packColors(colors, MAX_COLORS));
    gl.uniform1f(u.uColorCount, colors.length);
    gl.uniform4fv(u.uPulses, pulseData);
    gl.uniform1f(
      u.uIntro,
      ramp >= 1 ? -20 : Math.log(reach) + 0.4 - eased * (Math.log(reach) + 1.6),
    );
    gl.uniform1f(u.uIntroHead, ramp >= 1 ? 0 : 1 - eased);
    drawTo(gl, target);

    const exposure = 2.6 * SPIRAL.brightness;
    const glow = bloom.run(target, { exposure, cap: 1e4, gain: 1 });

    const c = composite.uniforms;
    gl.useProgram(composite.program);
    bindTexture(gl, 0, target.texture);
    bindTexture(gl, 1, glow);
    gl.uniform1i(c.uScene, 0);
    gl.uniform1i(c.uBloom, 1);
    gl.uniform2f(c.uRes, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(c.uExposure, exposure);
    gl.uniform1f(c.uGlow, SPIRAL.glow * (style.light ? 0.06 : 0.6));
    gl.uniform1f(c.uLightMode, style.light ? 1 : 0);
    drawTo(gl, null);
  });

  return <ShaderCanvas canvas={canvas} opacity={style.opacity ?? 1} />;
};
