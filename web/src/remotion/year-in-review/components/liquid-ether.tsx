import { random, useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  bindTexture,
  CANVAS_HEIGHT,
  CANVAS_PER_CSS_PIXEL,
  CANVAS_WIDTH,
  drawTo,
  makeProgram,
  makeTarget,
  type Program,
  ShaderCanvas,
  type Target,
  useGl,
} from "./webgl";

/**
 * Colour stirred through a liquid by an unseen hand. Adapted from React
 * Bits' Liquid Ether (reactbits.dev, MIT + Commons Clause); see ./webgl for
 * what changed. It's a real fluid simulation, so unlike the other
 * backgrounds a frame depends on every frame before it. To keep frames
 * independent, the simulation runs in fixed 60 Hz steps from the start of
 * the scene with inputs that are pure functions of time, and a frame steps
 * it forward from wherever this tab's copy has got to, or from the start
 * if asked for an earlier one. The auto demo's stroke stirs it as on the
 * web page; the click burst, a push across the stroke, lands every other
 * beat unless the scene turns it off.
 */
export type LiquidEtherStyle = {
  /** From still liquid to the fastest swirl. */
  readonly colors: readonly string[];
  readonly opacity?: number;
  /**
   * The push across the stroke every other beat. On unless false: a scene
   * that wants the liquid calm behind its artwork turns it off.
   */
  readonly bursts?: boolean;
};

const PRESSURE_STEPS = 32;
const PALETTE_SIZE = 256;
const STEP = 1 / 60;
const OPENING_SECONDS = 1.4;
const BURST_EVERY = 2;
/** The page size the original sizes its strokes and grid for: a phone. */
const SIZE = {
  width: CANVAS_WIDTH / CANVAS_PER_CSS_PIXEL,
  height: CANVAS_HEIGHT / CANVAS_PER_CSS_PIXEL,
};

/** React Bits' defaults, apart from the colours. */
const LIQUID = {
  intensity: 1,
  force: 20,
  radius: 100,
  persistence: 0.75,
  resolution: 0.5,
  autoSpeed: 0.5,
  autoIntensity: 2.2,
} as const;

const GRID = (() => {
  const base = LIQUID.resolution * 0.5;
  return {
    width: Math.round(SIZE.width * base),
    height: Math.round(SIZE.height * base),
  };
})();

const HEADER = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec2 uTexel;
out vec4 fragColor;
`;

const UV = "vec2 vUv = gl_FragCoord.xy * uTexel;";

const SPLAT = `${HEADER}
uniform sampler2D uVelocity;
uniform vec2 uSize;
uniform vec4 uSegment;
uniform vec2 uForce;
uniform float uRadius;
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  return length(p - a - ab * t);
}
void main() {
  ${UV}
  float d = segment(vUv * uSize, uSegment.xy, uSegment.zw) / uRadius;
  vec2 velocity = texture(uVelocity, vUv).xy + uForce * exp(-d * d * 6.0);
  fragColor = vec4(velocity, 0.0, 1.0);
}`;

const DIVERGENCE = `${HEADER}
uniform sampler2D uVelocity;
void main() {
  ${UV}
  float left = texture(uVelocity, vUv - vec2(uTexel.x, 0.0)).x;
  float right = texture(uVelocity, vUv + vec2(uTexel.x, 0.0)).x;
  float down = texture(uVelocity, vUv - vec2(0.0, uTexel.y)).y;
  float up = texture(uVelocity, vUv + vec2(0.0, uTexel.y)).y;
  if (vUv.x - uTexel.x < 0.0) left = 0.0;
  if (vUv.x + uTexel.x > 1.0) right = 0.0;
  if (vUv.y - uTexel.y < 0.0) down = 0.0;
  if (vUv.y + uTexel.y > 1.0) up = 0.0;
  fragColor = vec4(0.5 * (right - left + up - down), 0.0, 0.0, 1.0);
}`;

const EDGE = `
float pressureAt(sampler2D field, vec2 uv) {
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return texture(field, uv).x * inside.x * inside.y;
}
`;

const PRESSURE = `${HEADER}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
${EDGE}
void main() {
  ${UV}
  vec2 reach = uTexel * 2.0;
  float sum =
    pressureAt(uPressure, vUv - vec2(reach.x, 0.0)) +
    pressureAt(uPressure, vUv + vec2(reach.x, 0.0)) +
    pressureAt(uPressure, vUv - vec2(0.0, reach.y)) +
    pressureAt(uPressure, vUv + vec2(0.0, reach.y));
  fragColor = vec4(sum * 0.25 - texture(uDivergence, vUv).x, 0.0, 0.0, 1.0);
}`;

const PROJECT = `${HEADER}
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
${EDGE}
void main() {
  ${UV}
  float left = pressureAt(uPressure, vUv - vec2(uTexel.x, 0.0));
  float right = pressureAt(uPressure, vUv + vec2(uTexel.x, 0.0));
  float down = pressureAt(uPressure, vUv - vec2(0.0, uTexel.y));
  float up = pressureAt(uPressure, vUv + vec2(0.0, uTexel.y));
  vec2 velocity = texture(uVelocity, vUv).xy - 0.5 * vec2(right - left, up - down);
  fragColor = vec4(velocity, 0.0, 1.0);
}`;

const ADVECT = `${HEADER}
uniform sampler2D uVelocity;
uniform vec2 uStep;
uniform float uKeep;
vec2 at(vec2 uv) {
  vec2 outside = max(-uv, uv - 1.0) / uTexel;
  float open = clamp(1.0 - max(outside.x, outside.y) / 1.5, 0.0, 1.0);
  return texture(uVelocity, uv).xy * open;
}
void main() {
  ${UV}
  vec2 start = vUv - at(vUv) * uStep;
  vec2 back = start + at(start) * uStep;
  vec2 corrected = vUv - (back - vUv) * 0.5;
  vec2 origin = corrected - at(corrected) * uStep;
  vec2 a = at(origin + vec2(-0.5, -0.5) * uTexel);
  vec2 b = at(origin + vec2(0.5, -0.5) * uTexel);
  vec2 c = at(origin + vec2(-0.5, 0.5) * uTexel);
  vec2 d = at(origin + vec2(0.5, 0.5) * uTexel);
  vec2 velocity = clamp(at(origin), min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
  fragColor = vec4(velocity * uKeep, 0.0, 1.0);
}`;

const DISPLAY = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uVelocity;
uniform sampler2D uPalette;
uniform vec2 uView;
uniform vec2 uSimSize;
uniform float uSpeedScale;
out vec4 fragColor;
vec2 velocityAt(vec2 uv) {
  vec2 st = uv * uSimSize - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (-f3 + 3.0 * f2 - 3.0 * f + 1.0) / 6.0;
  vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w2 = (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / uSimSize;
  vec2 h1 = (i + 1.5 + w3 / g1) / uSimSize;
  vec2 a = texture(uVelocity, vec2(h0.x, h0.y)).xy;
  vec2 b = texture(uVelocity, vec2(h1.x, h0.y)).xy;
  vec2 c = texture(uVelocity, vec2(h0.x, h1.y)).xy;
  vec2 d = texture(uVelocity, vec2(h1.x, h1.y)).xy;
  return g0.y * (g0.x * a + g1.x * b) + g1.y * (g0.x * c + g1.x * d);
}
void main() {
  vec2 vUv = gl_FragCoord.xy / uView;
  float speed = length(velocityAt(vUv)) * uSpeedScale;
  float level = speed < 0.75 ? speed : 0.75 + 0.25 * tanh((speed - 0.75) * 4.0);
  vec3 ink = texture(uPalette, vec2(level, 0.5)).rgb;
  float hot = 1.0 - exp(-max(speed - 0.75, 0.0) * 1.2);
  ink = mix(ink, min(ink * 1.8 + 0.06, vec3(1.0)), hot);
  fragColor = vec4(ink * level, level);
}`;

type Stroke = {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly force: readonly [number, number];
  readonly radius: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const keepFor = (persistence: number, dt: number) =>
  Math.pow(0.5, dt / (0.35 + persistence * persistence * 12));

function stroke(
  from: readonly [number, number],
  to: readonly [number, number],
  scale: number,
  radius: number,
): Stroke {
  return {
    from,
    to,
    force: [
      clamp(((to[0] - from[0]) / STEP) * scale, -6000, 6000),
      clamp(((to[1] - from[1]) / STEP) * scale, -6000, 6000),
    ],
    radius,
  };
}

/** The opening sweep's position `time` seconds in. */
function sweep(time: number): [number, number] {
  const k = clamp(time / OPENING_SECONDS, 0, 1);
  const eased = 1 - Math.pow(1 - k, 3);
  const angle = -0.6 + eased * 3.6;
  const reach = 0.08 + 0.3 * eased;
  return [
    (0.5 + Math.cos(angle) * reach * 1.1) * SIZE.width,
    (0.5 + Math.sin(angle) * reach * (SIZE.width / SIZE.height) * 0.75) *
      SIZE.height,
  ];
}

/** Where the auto demo's hand is at `phase`. */
function wander(phase: number): [number, number] {
  const x =
    0.62 * Math.sin(phase * 0.83 + 1.3) + 0.38 * Math.sin(phase * 1.71 + 0.4);
  const y =
    0.6 * Math.sin(phase * 1.07 + 2.1) + 0.4 * Math.cos(phase * 0.61 + 0.7);
  return [(0.5 + 0.41 * x) * SIZE.width, (0.5 + 0.41 * y) * SIZE.height];
}

const START_PHASE = random("liquid-ether") * 100;

/**
 * The strokes stirred into the liquid in step `step` (each 1/60 s): the
 * opening sweep, then the auto demo's hand, plus a burst every other beat
 * (when `bursts`). A pure function of the step, so every render stirs the
 * same way.
 */
export function strokesAt(step: number, bursts = true): Stroke[] {
  const time = step * STEP;
  const strokes: Stroke[] = [];
  if (time < OPENING_SECONDS) {
    const fade = Math.sin(
      Math.min(1, (time + STEP) / OPENING_SECONDS) * Math.PI,
    );
    strokes.push(
      stroke(sweep(time), sweep(time + STEP), 0.2 * fade, LIQUID.radius),
    );
  } else {
    const since = time - OPENING_SECONDS;
    const pace = LIQUID.autoSpeed * 1.6;
    const ramp = Math.min(1, (since + STEP) / 0.8);
    const phase = START_PHASE + (since + STEP) * pace;
    const from = wander(phase - STEP * pace);
    const to = wander(phase);
    if (since > 0) {
      const gust = 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(phase * 2.6), 2);
      const scale =
        (LIQUID.force / 20) * 0.45 * LIQUID.autoIntensity * ramp * ramp * gust;
      strokes.push(stroke(from, to, scale, LIQUID.radius));
    }
    // A click burst every other beat, pushing across the hand's path.
    const stepsPerBurst = Math.round((BEAT * BURST_EVERY) / STEP);
    if (bursts && step > 0 && step % stepsPerBurst === 0) {
      const heading =
        Math.atan2(to[1] - from[1], to[0] - from[0]) + Math.PI / 2;
      const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
      const reach = LIQUID.radius * 0.5;
      const push = 1400 * (LIQUID.force / 20);
      strokes.push({
        from: [to[0] - dir[0] * reach, to[1] - dir[1] * reach],
        to: [to[0] + dir[0] * reach, to[1] + dir[1] * reach],
        force: [dir[0] * push, dir[1] * push],
        radius: LIQUID.radius * 0.9,
      });
    }
  }
  return strokes;
}

function buildPalette(colors: readonly string[]) {
  const values = (colors.length ? colors : ["#ffffff"]).map((hex) => {
    const n = parseInt(hex.replace("#", ""), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
  });
  const data = new Uint8Array(PALETTE_SIZE * 4);
  for (let index = 0; index < PALETTE_SIZE; index++) {
    const t = clamp(
      (index / (PALETTE_SIZE - 1)) * values.length - 0.5,
      0,
      values.length - 1,
    );
    const from = Math.min(Math.floor(t), Math.max(values.length - 2, 0));
    const to = Math.min(from + 1, values.length - 1);
    const k = t - from;
    const eased = k * k * (3 - 2 * k);
    for (let channel = 0; channel < 3; channel++) {
      const value =
        values[from][channel] +
        (values[to][channel] - values[from][channel]) * eased;
      data[index * 4 + channel] = Math.round(clamp(value, 0, 1) * 255);
    }
    data[index * 4 + 3] = 255;
  }
  return data;
}

const SPLAT_UNIFORMS = [
  "uTexel",
  "uVelocity",
  "uSize",
  "uSegment",
  "uForce",
  "uRadius",
] as const;
const DIVERGENCE_UNIFORMS = ["uTexel", "uVelocity"] as const;
const PRESSURE_UNIFORMS = ["uTexel", "uPressure", "uDivergence"] as const;
const PROJECT_UNIFORMS = ["uTexel", "uPressure", "uVelocity"] as const;
const ADVECT_UNIFORMS = ["uTexel", "uVelocity", "uStep", "uKeep"] as const;
const DISPLAY_UNIFORMS = [
  "uVelocity",
  "uPalette",
  "uView",
  "uSimSize",
  "uSpeedScale",
] as const;

type State = {
  splat: Program<(typeof SPLAT_UNIFORMS)[number]>;
  divergence: Program<(typeof DIVERGENCE_UNIFORMS)[number]>;
  pressure: Program<(typeof PRESSURE_UNIFORMS)[number]>;
  project: Program<(typeof PROJECT_UNIFORMS)[number]>;
  advect: Program<(typeof ADVECT_UNIFORMS)[number]>;
  display: Program<(typeof DISPLAY_UNIFORMS)[number]>;
  velocity: [Target, Target];
  pressureField: [Target, Target];
  divergenceField: Target;
  palette: WebGLTexture;
  paletteKey: string;
  /** Steps this copy of the simulation has run. */
  steps: number;
};

function setUp(gl: WebGL2RenderingContext): State | null {
  if (!gl.getExtension("EXT_color_buffer_float")) return null;
  const splat = makeProgram(gl, SPLAT, SPLAT_UNIFORMS);
  const divergence = makeProgram(gl, DIVERGENCE, DIVERGENCE_UNIFORMS);
  const pressure = makeProgram(gl, PRESSURE, PRESSURE_UNIFORMS);
  const project = makeProgram(gl, PROJECT, PROJECT_UNIFORMS);
  const advect = makeProgram(gl, ADVECT, ADVECT_UNIFORMS);
  const display = makeProgram(gl, DISPLAY, DISPLAY_UNIFORMS);
  const target = () => makeTarget(gl, GRID.width, GRID.height);
  const v1 = target();
  const v2 = target();
  const p1 = target();
  const p2 = target();
  const divergenceField = target();
  const palette = gl.createTexture();
  if (
    !splat ||
    !divergence ||
    !pressure ||
    !project ||
    !advect ||
    !display ||
    !v1 ||
    !v2 ||
    !p1 ||
    !p2 ||
    !divergenceField ||
    !palette
  )
    return null;
  gl.bindTexture(gl.TEXTURE_2D, palette);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const state: State = {
    splat,
    divergence,
    pressure,
    project,
    advect,
    display,
    velocity: [v1, v2],
    pressureField: [p1, p2],
    divergenceField,
    palette,
    paletteKey: "",
    steps: 0,
  };
  reset(gl, state);
  return state;
}

/** Still liquid, as at the start of the scene. */
function reset(gl: WebGL2RenderingContext, state: State) {
  gl.clearColor(0, 0, 0, 0);
  for (const target of [...state.velocity, ...state.pressureField]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  state.steps = 0;
}

/** One 1/60 s step of the original's simulation, without viscosity. */
function simulate(gl: WebGL2RenderingContext, state: State, bursts: boolean) {
  const { velocity, pressureField } = state;
  const texel = [1 / GRID.width, 1 / GRID.height] as const;
  const swap = (pair: [Target, Target]) => pair.reverse();

  for (const s of strokesAt(state.steps, bursts)) {
    const u = state.splat.uniforms;
    gl.useProgram(state.splat.program);
    gl.uniform2f(u.uTexel, ...texel);
    bindTexture(gl, 0, velocity[0].texture);
    gl.uniform1i(u.uVelocity, 0);
    gl.uniform2f(u.uSize, SIZE.width, SIZE.height);
    gl.uniform4f(u.uSegment, s.from[0], s.from[1], s.to[0], s.to[1]);
    gl.uniform2f(u.uForce, s.force[0], s.force[1]);
    gl.uniform1f(u.uRadius, s.radius);
    drawTo(gl, velocity[1]);
    swap(velocity);
  }

  gl.useProgram(state.divergence.program);
  gl.uniform2f(state.divergence.uniforms.uTexel, ...texel);
  bindTexture(gl, 0, velocity[0].texture);
  gl.uniform1i(state.divergence.uniforms.uVelocity, 0);
  drawTo(gl, state.divergenceField);

  gl.useProgram(state.pressure.program);
  gl.uniform2f(state.pressure.uniforms.uTexel, ...texel);
  gl.uniform1i(state.pressure.uniforms.uPressure, 0);
  gl.uniform1i(state.pressure.uniforms.uDivergence, 1);
  bindTexture(gl, 1, state.divergenceField.texture);
  for (let i = 0; i < PRESSURE_STEPS; i++) {
    bindTexture(gl, 0, pressureField[0].texture);
    drawTo(gl, pressureField[1]);
    swap(pressureField);
  }

  gl.useProgram(state.project.program);
  gl.uniform2f(state.project.uniforms.uTexel, ...texel);
  bindTexture(gl, 0, pressureField[0].texture);
  bindTexture(gl, 1, velocity[0].texture);
  gl.uniform1i(state.project.uniforms.uPressure, 0);
  gl.uniform1i(state.project.uniforms.uVelocity, 1);
  drawTo(gl, velocity[1]);
  swap(velocity);

  gl.useProgram(state.advect.program);
  gl.uniform2f(state.advect.uniforms.uTexel, ...texel);
  bindTexture(gl, 0, velocity[0].texture);
  gl.uniform1i(state.advect.uniforms.uVelocity, 0);
  gl.uniform2f(
    state.advect.uniforms.uStep,
    STEP / SIZE.width,
    STEP / SIZE.height,
  );
  gl.uniform1f(state.advect.uniforms.uKeep, keepFor(LIQUID.persistence, STEP));
  drawTo(gl, velocity[1]);
  swap(velocity);

  state.steps++;
}

export const LiquidEther = ({
  style,
}: {
  readonly style: LiquidEtherStyle;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, state) => {
    gl.disable(gl.BLEND);
    const goal = Math.round(t / STEP);
    if (goal < state.steps) reset(gl, state);
    while (state.steps < goal) simulate(gl, state, style.bursts ?? true);

    const key = style.colors.join(",");
    if (key !== state.paletteKey) {
      state.paletteKey = key;
      gl.bindTexture(gl.TEXTURE_2D, state.palette);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        PALETTE_SIZE,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        buildPalette(style.colors),
      );
    }

    const u = state.display.uniforms;
    gl.useProgram(state.display.program);
    bindTexture(gl, 0, state.velocity[0].texture);
    bindTexture(gl, 1, state.palette);
    gl.uniform1i(u.uVelocity, 0);
    gl.uniform1i(u.uPalette, 1);
    gl.uniform2f(u.uView, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform2f(u.uSimSize, GRID.width, GRID.height);
    gl.uniform1f(
      u.uSpeedScale,
      (1.25 * LIQUID.intensity) / (0.84 * Math.max(SIZE.width, SIZE.height)),
    );
    drawTo(gl, null);
  });

  return <ShaderCanvas canvas={canvas} opacity={style.opacity} />;
};
