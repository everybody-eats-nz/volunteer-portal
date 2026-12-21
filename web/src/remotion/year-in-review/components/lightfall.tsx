import { useCurrentFrame, useVideoConfig } from "remotion";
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
 * Streaks of light falling down the inside of a rounded tunnel, with a
 * glow from above. Adapted from React Bits' Lightfall (reactbits.dev, MIT +
 * Commons Clause); see ./webgl for what changed. Holding the mouse down
 * warped the fall; here every beat gives it a short warp, so it rushes on
 * the kick and settles between.
 */
export type LightfallStyle = {
  readonly colors: readonly string[];
  /** The glow from the top of the frame. */
  readonly glow: string;
  readonly opacity?: number;
};

const MAX_COLORS = 8;
const BLOOM_LEVELS = 4;
const INTRO_SECONDS = 2.6;
const WARP_SPEED = 9;
/** How hard each beat warps the fall, and how fast the warp dies away. */
const WARP_PER_BEAT = 0.5;
const WARP_SECONDS = 0.3;
const TAU = Math.PI * 2;

/** React Bits' defaults, apart from the colours and the glow from above. */
const FALL = {
  speed: 0.3,
  streakCount: 2,
  streakWidth: 0.8,
  streakLength: 1,
  glow: 1,
  density: 0.6,
  twinkle: 0.3,
  zoom: 3,
  backgroundGlow: 0.18,
  headGlow: 0.6,
  depth: 0.5,
  bloom: 0.35,
} as const;

const STREAKS = `#version 300 es
precision highp float;
uniform vec2 uView;
uniform float uZoom;
uniform float uPhase;
uniform float uTwinkleClock;
uniform float uRings;
uniform vec3 uColors[${MAX_COLORS}];
uniform int uColorCount;
uniform int uStreakCount;
uniform int uColumns;
uniform float uWidth;
uniform float uTail;
uniform float uTwinkle;
uniform float uHead;
uniform float uDepth;
out vec4 outColor;

const vec3 CAMERA = vec3(0.0, -0.8888889, -0.2222222);
const float TAU = 6.28318530718;
const float SPACING = 0.005;

uint scramble(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float unit(uint x) {
  return float(x & 0xffffu) / 65535.0;
}

float stroke(float d, float w) {
  float s = max(0.75 * w, 0.55);
  return 0.75 * w / s * exp(-0.5 * d * d / (s * s));
}

float orb(float d, float r) {
  float s = max(0.6 * r, 0.7);
  float e = 0.6 * r / s;
  return e * e * exp(-0.5 * d * d / (s * s));
}

void main() {
  vec2 p = (2.0 * gl_FragCoord.xy - uView) / uView.x;

  vec3 dir = vec3(p, uZoom);
  vec3 exits = (1.0 - CAMERA * sign(dir)) / max(abs(dir), vec3(1e-6));
  float u = min(exits.x, min(exits.y, exits.z));
  for (int i = 0; i < 5; i++) {
    vec3 h = CAMERA + u * dir;
    vec3 h2 = h * h;
    u -= (dot(h2, h2) - 1.0) / (4.0 * dot(dir, h2 * h));
  }
  vec3 hit = CAMERA + u * dir;
  vec3 normal = hit * hit * hit;
  float facing = dot(normal, dir);
  vec3 stepX = u * (vec3(1.0, 0.0, 0.0) - dir * (normal.x / facing));
  vec3 stepY = u * (vec3(0.0, 1.0, 0.0) - dir * (normal.y / facing));
  float ring = hit.y * hit.y + hit.z * hit.z;
  float theta = atan(hit.z, hit.y);
  mat2 jacobian = mat2(
    stepX.x,
    (hit.y * stepX.z - hit.z * stepX.y) / ring,
    stepY.x,
    (hit.y * stepY.z - hit.z * stepY.y) / ring
  ) * (2.0 / uView.x);

  vec2 gradX = vec2(jacobian[0][0], jacobian[1][0]);
  vec2 gradTheta = vec2(jacobian[0][1], jacobian[1][1]);
  float scale = max(length(gradX), 1e-8);
  float det = max(abs(gradX.x * gradTheta.y - gradX.y * gradTheta.x), 1e-12);
  float along = scale / det;
  float skew = dot(gradX, gradTheta) / det;
  float spacing = SPACING / scale;
  float detail = smoothstep(1.6, 3.2, spacing);
  if (detail <= 0.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float halfWidth = min(uWidth / scale, 0.2 * spacing);
  float headRadius = min(2.0 * uWidth / scale, 0.35 * spacing);
  float headReach = 4.0 * max(0.6 * headRadius, 0.7);
  float edge = uColumns > 1 ? 1.0 : 0.5;
  float period = TAU / uRings;
  float fog = exp(-max(u * length(dir) - 0.6, 0.0) * 1.6 * uDepth);

  int count = max(uColorCount, 1);
  vec3 total = vec3(0.0);
  for (int layer = 0; layer < 16; layer++) {
    if (layer >= uStreakCount) break;
    float x = hit.x + float(layer) * SPACING / 8.0;
    float nearest = floor(x / SPACING + 0.5);
    float side = x >= nearest * SPACING ? 1.0 : -1.0;
    for (int k = 0; k < 2; k++) {
      if (k >= uColumns) break;
      float column = nearest + side * float(k);
      float across = (x - column * SPACING) / scale;
      uint seed = scramble(uint(int(column) + 65536) + uint(layer) * 0x9e3779b9u);
      uint next = scramble(seed);
      float hue = unit(seed >> 16);
      float delta = theta - uPhase * (1.0 + floor(unit(seed) * 16.0) / 16.0) - unit(next) * period;
      delta -= period * floor(delta / period + 0.5);
      float ahead = delta * along - across * skew;
      if (abs(ahead) > headReach && (delta > 0.0 || -delta * uTail > 3.2)) continue;
      float behind = max(-delta, 0.0);
      float fall = exp(-uTail * behind) * (1.0 - smoothstep(0.5, 0.95, behind / (0.5 * period)));
      fall *= 1.0 - smoothstep(1.2, 3.2, uTail * behind);
      float reach = length(vec2(across, ahead));
      float trail = stroke(ahead > 0.0 ? reach : abs(across), halfWidth * mix(0.4, 1.0, fall)) * fall;
      float glint = orb(reach, headRadius) * 3.0;
      float weight = mix(1.5, 1.0 + sin(uTwinkleClock + 7.0 * hue + 4.0), uTwinkle);
      weight *= 1.0 - smoothstep(0.72 * edge, edge, abs(across) / spacing);
      vec3 color = uColors[min(int(hue * float(count)), count - 1)];
      vec3 hot = mix(color, vec3(1.0), uHead);
      total += (trail * color + glint * hot) * weight;
    }
  }

  outColor = vec4(total * fog * detail, 1.0);
}`;

const DOWNSAMPLE = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTarget;
uniform vec2 uTexel;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec3 color = texture(uSource, uv - uTexel).rgb;
  color += texture(uSource, uv + uTexel).rgb;
  color += texture(uSource, uv + vec2(uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(-uTexel.x, uTexel.y)).rgb;
  outColor = vec4(min(color * 0.25, vec3(4.0)), 1.0);
}`;

const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTarget;
uniform vec2 uStep;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec3 color = texture(uSource, uv).rgb * 0.181862;
  color += (texture(uSource, uv + uStep * 1.423135).rgb + texture(uSource, uv - uStep * 1.423135).rgb) * 0.284316;
  color += (texture(uSource, uv + uStep * 3.326702).rgb + texture(uSource, uv - uStep * 3.326702).rgb) * 0.106598;
  color += (texture(uSource, uv + uStep * 5.242989).rgb + texture(uSource, uv - uStep * 5.242989).rgb) * 0.018156;
  outColor = vec4(color, 1.0);
}`;

const COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform vec2 uView;
uniform float uGlow;
uniform float uBloom;
uniform float uPresence;
uniform vec3 uTopColor;
uniform float uTopGlow;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uView;
  vec3 light = texelFetch(uScene, ivec2(gl_FragCoord.xy), 0).rgb;
  vec3 halo = texture(uBloom0, uv).rgb * 0.42;
  halo += texture(uBloom1, uv).rgb * 0.3;
  halo += texture(uBloom2, uv).rgb * 0.18;
  halo += texture(uBloom3, uv).rgb * 0.1;
  light += halo * uBloom;
  light *= uGlow * uPresence;

  float aspect = uView.x / uView.y;
  vec2 q = vec2((uv.x - 0.5) * aspect, 1.04 - uv.y);
  float spread = 0.34 * max(aspect, 0.75);
  float core = exp(-q.x * q.x / (spread * spread) - q.y * q.y / 0.06);
  float wide = exp(-q.x * q.x / (3.6 * spread * spread) - q.y * q.y / 0.18);
  light += uTopColor * uTopGlow * (core * 0.85 + wide * 0.3) * uPresence;

  vec3 lit = max(light, 0.0);
  vec3 mapped = sqrt(1.0 - exp(-1.3 * lit * lit / (lit + 0.025)));
  outColor = vec4(mapped, max(mapped.r, max(mapped.g, mapped.b)));
}`;

const STREAK_UNIFORMS = [
  "uView",
  "uZoom",
  "uPhase",
  "uTwinkleClock",
  "uRings",
  "uColors",
  "uColorCount",
  "uStreakCount",
  "uColumns",
  "uWidth",
  "uTail",
  "uTwinkle",
  "uHead",
  "uDepth",
] as const;
const DOWN_UNIFORMS = ["uSource", "uTarget", "uTexel"] as const;
const BLUR_UNIFORMS = ["uSource", "uTarget", "uStep"] as const;
const COMPOSITE_UNIFORMS = [
  "uScene",
  "uBloom0",
  "uBloom1",
  "uBloom2",
  "uBloom3",
  "uView",
  "uGlow",
  "uBloom",
  "uPresence",
  "uTopColor",
  "uTopGlow",
] as const;

type State = {
  streaks: Program<(typeof STREAK_UNIFORMS)[number]>;
  down: Program<(typeof DOWN_UNIFORMS)[number]>;
  blur: Program<(typeof BLUR_UNIFORMS)[number]>;
  composite: Program<(typeof COMPOSITE_UNIFORMS)[number]>;
  scene: Target;
  levels: [Target, Target][];
};

function setUp(gl: WebGL2RenderingContext): State | null {
  const streaks = makeProgram(gl, STREAKS, STREAK_UNIFORMS);
  const down = makeProgram(gl, DOWNSAMPLE, DOWN_UNIFORMS);
  const blur = makeProgram(gl, BLUR, BLUR_UNIFORMS);
  const composite = makeProgram(gl, COMPOSITE, COMPOSITE_UNIFORMS);
  const scene = makeTarget(gl, CANVAS_WIDTH, CANVAS_HEIGHT);
  if (!streaks || !down || !blur || !composite || !scene) return null;
  // The original sizes its bloom levels from the CSS size, not the canvas.
  const levels: [Target, Target][] = [];
  for (let index = 0; index < BLOOM_LEVELS; index++) {
    const width = Math.max(
      1,
      Math.round(CANVAS_WIDTH / CANVAS_PER_CSS_PIXEL / 2 ** (index + 1)),
    );
    const height = Math.max(
      1,
      Math.round(CANVAS_HEIGHT / CANVAS_PER_CSS_PIXEL / 2 ** (index + 1)),
    );
    const front = makeTarget(gl, width, height);
    const back = makeTarget(gl, width, height);
    if (!front || !back) return null;
    levels.push([front, back]);
  }
  return { streaks, down, blur, composite, scene, levels };
}

/** How far into its warp the fall is at `t`: a kick on every beat. */
export function warpAt(t: number): number {
  let warp = 0;
  for (let k = 0; k * BEAT <= t; k++)
    warp += WARP_PER_BEAT * Math.exp(-(t - k * BEAT) / WARP_SECONDS);
  return Math.min(warp, 1.5);
}

/**
 * How far the streaks have fallen at `t` seconds into the scene: React
 * Bits' pace, a rush that eases off over the intro, and the beat warps,
 * integrated exactly so any frame can be drawn on its own.
 */
export function fallAt(t: number): number {
  const intro = Math.min(t, INTRO_SECONDS);
  const rush =
    WARP_SPEED * (INTRO_SECONDS / 3) * (1 - (1 - intro / INTRO_SECONDS) ** 3);
  let warped = 0;
  for (let k = 0; k * BEAT <= t; k++)
    warped +=
      WARP_PER_BEAT *
      WARP_SECONDS *
      (1 - Math.exp(-(t - k * BEAT) / WARP_SECONDS));
  return 0.1 * FALL.speed * (t + rush + 6 * warped);
}

function linear(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(
    (c) => (c / 255) ** 2,
  ) as [number, number, number];
}

export const Lightfall = ({ style }: { readonly style: LightfallStyle }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(setUp, (gl, state) => {
    const { streaks, down, blur, composite, scene, levels } = state;
    const intro = Math.min(1, t / INTRO_SECONDS);
    const warp = warpAt(t);
    const stretch = 1 + 5 * (1 - intro) ** 2 + 2.5 * warp;
    const rings = Math.max(1, Math.floor(TAU * FALL.density + 0.5));
    const period = TAU / rings;
    const clock = 9 + fallAt(t);
    const list = style.colors.slice(0, MAX_COLORS).map(linear);
    const palette = new Float32Array(MAX_COLORS * 3);
    for (let i = 0; i < MAX_COLORS; i++)
      palette.set(list[Math.min(i, list.length - 1)], i * 3);

    gl.disable(gl.BLEND);
    const s = streaks.uniforms;
    gl.useProgram(streaks.program);
    gl.uniform2f(s.uView, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(s.uZoom, FALL.zoom);
    gl.uniform1f(s.uPhase, clock % (16 * period));
    gl.uniform1f(s.uTwinkleClock, clock % TAU);
    gl.uniform1f(s.uRings, rings);
    gl.uniform3fv(s.uColors, palette);
    gl.uniform1i(s.uColorCount, list.length);
    gl.uniform1i(s.uStreakCount, FALL.streakCount);
    gl.uniform1i(s.uColumns, FALL.streakWidth > 1 ? 2 : 1);
    gl.uniform1f(s.uWidth, 5e-4 * FALL.streakWidth);
    gl.uniform1f(s.uTail, 19 / (FALL.streakLength * stretch));
    gl.uniform1f(s.uTwinkle, FALL.twinkle);
    gl.uniform1f(s.uHead, FALL.headGlow);
    gl.uniform1f(s.uDepth, FALL.depth);
    drawTo(gl, scene);

    let source = scene;
    for (const [front, back] of levels) {
      gl.useProgram(down.program);
      bindTexture(gl, 0, source.texture);
      gl.uniform1i(down.uniforms.uSource, 0);
      gl.uniform2f(down.uniforms.uTarget, front.width, front.height);
      gl.uniform2f(down.uniforms.uTexel, 1 / source.width, 1 / source.height);
      drawTo(gl, front);
      gl.useProgram(blur.program);
      gl.uniform1i(blur.uniforms.uSource, 0);
      bindTexture(gl, 0, front.texture);
      gl.uniform2f(blur.uniforms.uTarget, back.width, back.height);
      gl.uniform2f(blur.uniforms.uStep, 1 / front.width, 0);
      drawTo(gl, back);
      bindTexture(gl, 0, back.texture);
      gl.uniform2f(blur.uniforms.uTarget, front.width, front.height);
      gl.uniform2f(blur.uniforms.uStep, 0, 1 / back.height);
      drawTo(gl, front);
      source = front;
    }

    const c = composite.uniforms;
    gl.useProgram(composite.program);
    bindTexture(gl, 0, scene.texture);
    gl.uniform1i(c.uScene, 0);
    const blooms = [c.uBloom0, c.uBloom1, c.uBloom2, c.uBloom3];
    levels.forEach(([front], index) => {
      bindTexture(gl, index + 1, front.texture);
      gl.uniform1i(blooms[index], index + 1);
    });
    gl.uniform2f(c.uView, CANVAS_WIDTH, CANVAS_HEIGHT);
    gl.uniform1f(c.uGlow, FALL.glow);
    gl.uniform1f(c.uBloom, FALL.bloom);
    gl.uniform1f(c.uPresence, Math.min(1, intro * 2.2));
    gl.uniform3fv(c.uTopColor, linear(style.glow));
    gl.uniform1f(c.uTopGlow, FALL.backgroundGlow);
    drawTo(gl, null);
  });

  return <ShaderCanvas canvas={canvas} opacity={style.opacity} />;
};
