import { useCurrentFrame, useVideoConfig } from "remotion";
import { BEAT } from "../timeline";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  makeProgram,
  type Program,
  rgb,
  ShaderCanvas,
  useGl,
} from "./webgl";

/**
 * A floor of glossy tiles on a gentle swell, lit by two coloured lights,
 * with ripples rolling out through it. Adapted from React Bits' Acid
 * Squares (reactbits.dev, MIT + Commons Clause); see ./webgl for what
 * changed. The original sends a ripple out every few seconds and on a
 * click; here one rolls out every other beat, and the hover dent and the
 * camera following the mouse are gone. Its grain is off: grain is the
 * costliest thing to render and encode, and the video has none.
 */
export type AcidSquaresStyle = {
  /** The tiles. */
  readonly color: string;
  /** The two lights. */
  readonly accent: string;
  readonly second: string;
  /** Under 1 keeps the tiles dark enough for type over them. */
  readonly brightness?: number;
  readonly opacity?: number;
};

const MAX_RIPPLES = 8;
const MESH = 210;
const AREA = [-42, -76, 84, 94] as const;
const INTRO_SECONDS = 3;
const REVEAL_SECONDS = 2.6;
const REVEAL_REACH = 19;
const ORIGIN = [0, -3] as const;
const RIPPLE_EVERY = 2;
const LIGHTS = [
  [7, 4.2, -4, 4, 4],
  [-8, 3.6, 3, 4, 4],
] as const;

/** React Bits' defaults, apart from the colours and grain. */
const TILES = {
  tileSize: 1,
  gap: 0.12,
  roundness: 0.25,
  softness: 0.5,
  bulge: 0.3,
  rotation: (35 * Math.PI) / 180,
  gloss: 0.6,
  waves: 1,
  waveScale: 1,
  speed: 0.6,
  pulse: 1,
  pulseSpeed: 0.45,
  pulseWidth: 1,
  brightness: 1,
  tilt: 0.7,
  zoom: 1,
  depth: 10,
} as const;

const FIELD = `
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform vec4 uWave;
uniform float uClock;
uniform vec4 uSwell;
uniform vec4 uIntro;
float reachOf(vec2 delta, out vec2 grad) {
  vec2 a = abs(delta);
  vec2 dir = vec2(delta.x < 0.0 ? -1.0 : 1.0, delta.y < 0.0 ? -1.0 : 1.0);
  float m = max(max(a.x, a.y), 1e-4);
  vec2 k = a / m;
  vec2 k3 = k * k * k;
  float sum = dot(k3, k);
  float root = sqrt(sqrt(sum));
  float d = m * root;
  vec2 g = dir * k3 / (root * root * root);
  float soft = sqrt(d * d + 0.36);
  grad = g * d / soft;
  return soft - 0.6;
}
vec3 field(vec2 p) {
  float t = uSwell.w;
  float f = uSwell.y;
  vec2 k1 = vec2(0.19, 0.11) * f;
  vec2 k2 = vec2(-0.09, 0.23) * f;
  vec2 k3 = vec2(0.29, -0.17) * f;
  float a1 = dot(p, k1) + t * 0.55;
  float a2 = dot(p, k2) - t * 0.42 + 1.3;
  float a3 = dot(p, k3) + t * 0.74 + 2.1;
  float h = 0.55 * sin(a1) + 0.4 * sin(a2) + 0.22 * sin(a3);
  vec2 g = 0.55 * cos(a1) * k1 + 0.4 * cos(a2) * k2 + 0.22 * cos(a3) * k3;
  h *= uSwell.x;
  g *= uSwell.x;
  vec2 dg;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    if (r.w <= 0.0) continue;
    float age = uClock - r.z;
    if (age <= 0.0) continue;
    float d = reachOf(p - r.xy, dg);
    float radius = age * uWave.y;
    float x = (d - radius) / uWave.z;
    float life = clamp(1.0 - radius / uWave.w, 0.0, 1.0);
    float strength = r.w * uWave.x * life * life * smoothstep(0.0, 1.5, radius);
    float bump = exp(-x * x);
    h += bump * strength;
    g += -2.0 * x * bump * strength / uWave.z * dg;
  }
  if (uIntro.w > 0.0) {
    float d = reachOf(p - uIntro.xy, dg);
    float x = (d - uIntro.z) / 2.2;
    float bump = exp(-x * x) * uIntro.w;
    h += bump;
    g += -2.0 * x * bump / 2.2 * dg;
  }
  return vec3(h, g);
}
`;

const VERTEX = `#version 300 es
precision highp float;
${FIELD}
layout(location = 0) in vec2 aGrid;
uniform mat4 uViewProj;
uniform vec4 uArea;
out vec2 vGround;
out vec3 vWorld;
void main() {
  vec2 ground = uArea.xy + aGrid * uArea.zw;
  vec3 f = field(ground);
  vWorld = vec3(ground.x, f.x, ground.y);
  vGround = ground;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
${FIELD}
uniform vec3 uEye;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uSecond;
uniform vec3 uLightA;
uniform vec3 uLightB;
uniform float uTile;
uniform float uAngle;
uniform float uGap;
uniform float uRound;
uniform float uSoftness;
uniform float uBulge;
uniform float uGloss;
uniform vec2 uRange;
uniform float uBrightness;
uniform vec4 uReveal;
in vec2 vGround;
in vec3 vWorld;
out vec4 outColor;
float smoother(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}
float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
void main() {
  vec3 f = field(vGround);
  vec3 n0 = normalize(vec3(-f.y, 1.0, -f.z));
  vec3 tx = normalize(vec3(1.0, f.y, 0.0));
  vec3 tz = normalize(cross(tx, n0));
  tx = normalize(cross(n0, tz));
  float c = cos(uAngle);
  float s = sin(uAngle);
  mat2 toTile = mat2(c, -s, s, c);
  vec2 q = toTile * vGround / uTile;
  vec2 cell = floor(q);
  vec2 local = q - cell - 0.5;
  float footprint = max(length(fwidth(q)), 1e-5);
  float on = 1.0;
  if (uReveal.w < 1.0) {
    vec2 centre = transpose(toTile) * (cell + 0.5) * uTile;
    vec2 dg;
    float d = reachOf(centre - uReveal.xy, dg);
    float delay = hash(vec3(cell, 7.0)) * 1.1;
    on = max(smoother((uReveal.z - d - delay) / 1.6), uReveal.w);
  }
  float half_ = (0.5 - uGap * 0.5) * mix(0.62, 1.0, on);
  float radius = min(uRound * half_, half_);
  vec2 dd = abs(local) - (half_ - radius);
  float d = length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0) - radius;
  vec2 outward = dd.x > 0.0 || dd.y > 0.0 ? normalize(max(dd, 0.0) * sign(local)) : (dd.x > dd.y ? vec2(sign(local.x), 0.0) : vec2(0.0, sign(local.y)));
  float bevelWidth = max(mix(0.04, 0.42, uSoftness) * half_, footprint * 1.5);
  float edge = clamp((d + bevelWidth) / bevelWidth, 0.0, 1.0);
  float dome = uBulge * 0.5 * length(local) / max(half_, 1e-3);
  float theta = edge * edge * mix(0.7, 1.35, uSoftness) + dome;
  vec2 outwardGround = transpose(toTile) * outward;
  vec2 domeGround = transpose(toTile) * (local / max(length(local), 1e-4));
  vec3 bend = normalize(tx * mix(domeGround.x, outwardGround.x, edge) + tz * mix(domeGround.y, outwardGround.y, edge));
  float crowd = smoothstep(0.08, 0.3, footprint);
  theta *= 1.0 - crowd;
  vec3 n = normalize(n0 * cos(theta) + bend * sin(theta));
  float inside = 1.0 - smoothstep(-footprint * 0.75, footprint * 0.75, d);
  float area = (2.0 * half_) * (2.0 * half_) - (4.0 - 3.14159) * radius * radius;
  inside = mix(inside, area, crowd) * on;
  vec3 toEye = uEye - vWorld;
  float dist = length(toEye);
  vec3 v = toEye / dist;
  vec3 la = uLightA - vWorld;
  vec3 lb = uLightB - vWorld;
  float da = length(la);
  float db = length(lb);
  la /= da;
  lb /= db;
  float fa = 1.0 / (1.0 + da * da * 0.02);
  float fb = 1.0 / (1.0 + db * db * 0.02);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 ha = normalize(la + v);
  vec3 hb = normalize(lb + v);
  float shine = mix(10.0, 90.0, uGloss);
  float norm = (shine + 8.0) / 60.0;
  float specA = pow(max(dot(n, ha), 0.0), shine) * norm;
  float specB = pow(max(dot(n, hb), 0.0), shine) * norm;
  float sheenA = pow(max(dot(n, ha), 0.0), 8.0);
  float sheenB = pow(max(dot(n, hb), 0.0), 8.0);
  float diffA = max(dot(n, la), 0.0);
  float diffB = max(dot(n, lb), 0.0);
  vec3 r = reflect(-v, n);
  float rim = exp((dot(r, normalize(vec3(0.15, 0.55, -1.0))) - 1.0) * 6.0);
  float occlusion = mix(1.0, 0.35, edge * edge);
  float edgeLight = edge * edge;
  float luma = dot(uColor, vec3(0.299, 0.587, 0.114));
  vec3 body = mix(vec3(luma), uColor, 0.35) + vec3(0.02);
  vec3 lit = body * 0.25;
  lit += body * (uAccent * diffA * fa + uSecond * diffB * fb) * 14.0;
  lit += uAccent * (specA * (0.55 + 1.6 * edgeLight) + sheenA * 0.3) * fa * 9.0 * uGloss;
  lit += uSecond * (specB * (0.55 + 1.6 * edgeLight) + sheenB * 0.3) * fb * 9.0 * uGloss;
  lit += mix(uSecond, vec3(1.0), 0.4) * rim * fresnel * 0.35 * uGloss;
  lit *= occlusion;
  vec3 color = lit * inside;
  float alpha = inside;
  float fade = 1.0 - smoother((dist - uRange.x) / max(uRange.y - uRange.x, 1e-3));
  alpha *= fade;
  color = 1.0 - exp(-color * uBrightness * 1.1);
  outColor = vec4(clamp(color, 0.0, 1.0) * alpha, alpha);
}`;

const UNIFORMS = [
  "uRipples",
  "uWave",
  "uClock",
  "uSwell",
  "uIntro",
  "uViewProj",
  "uArea",
  "uEye",
  "uColor",
  "uAccent",
  "uSecond",
  "uLightA",
  "uLightB",
  "uTile",
  "uAngle",
  "uGap",
  "uRound",
  "uSoftness",
  "uBulge",
  "uGloss",
  "uRange",
  "uBrightness",
  "uReveal",
] as const;

type Mat4 = number[];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const ease = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const glide = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function perspective(
  fov: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 {
  const f = 1 / Math.tan(fov / 2);
  const nf = 1 / (near - far);
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ];
}

function lookAt(eye: readonly number[], target: readonly number[]): Mat4 {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;
  let xx = zz;
  let xz = -zx;
  len = Math.hypot(xx, xz) || 1;
  xx /= len;
  xz /= len;
  const yx = zy * xz;
  const yy = zz * xx - zx * xz;
  const yz = -zy * xx;
  return [
    xx,
    yx,
    zx,
    0,
    0,
    yy,
    zy,
    0,
    xz,
    yz,
    zz,
    0,
    -(xx * eye[0] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ];
}

function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++)
      out[col * 4 + row] =
        a[row] * b[col * 4] +
        a[4 + row] * b[col * 4 + 1] +
        a[8 + row] * b[col * 4 + 2] +
        a[12 + row] * b[col * 4 + 3];
  return out;
}

/** The ripples rolling out at `t`: [x, z, start, strength] each. */
export function ripplesAt(t: number): Float32Array {
  const travel = 3 * TILES.pulseSpeed + 1.2;
  const lifetime = 46 / travel + 1;
  const period = BEAT * RIPPLE_EVERY;
  const data = new Float32Array(MAX_RIPPLES * 4);
  let slot = 0;
  for (
    let k = Math.floor(t / period + 1e-6);
    k >= 1 && slot < MAX_RIPPLES;
    k--
  ) {
    const start = k * period;
    if (t - start >= lifetime) break;
    data.set([ORIGIN[0], ORIGIN[1], start, 1], slot * 4);
    slot++;
  }
  return data;
}

type State = {
  surface: Program<(typeof UNIFORMS)[number]>;
  vao: WebGLVertexArrayObject;
  count: number;
};

function setUp(gl: WebGL2RenderingContext): State | null {
  const surface = makeProgram(gl, FRAGMENT, UNIFORMS, VERTEX);
  const vao = gl.createVertexArray();
  const points = gl.createBuffer();
  const indices = gl.createBuffer();
  if (!surface || !vao || !points || !indices) return null;
  const grid = new Float32Array((MESH + 1) * (MESH + 1) * 2);
  let o = 0;
  for (let j = 0; j <= MESH; j++)
    for (let i = 0; i <= MESH; i++) {
      grid[o++] = i / MESH;
      grid[o++] = j / MESH;
    }
  const order = new Uint32Array(MESH * MESH * 6);
  o = 0;
  for (let j = 0; j < MESH; j++)
    for (let i = 0; i < MESH; i++) {
      const a = j * (MESH + 1) + i;
      const b = a + 1;
      const c = a + MESH + 1;
      const d = c + 1;
      order.set([a, c, b, b, c, d], o);
      o += 6;
    }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, points);
  gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { surface, vao, count: order.length };
}

export const AcidSquares = ({
  style,
}: {
  readonly style: AcidSquaresStyle;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const canvas = useGl(
    setUp,
    (gl, { surface, vao, count }) => {
      const aspect = CANVAS_WIDTH / CANVAS_HEIGHT;
      const distance = 8 / TILES.zoom;
      const pitch = 1.5 - TILES.tilt * 1.26;
      const target = [ORIGIN[0], 0, ORIGIN[1]];
      const eye = [
        target[0],
        target[1] + Math.sin(pitch) * distance,
        target[2] + Math.cos(pitch) * distance,
      ];
      const viewProj = multiply(
        perspective(0.8, aspect, 0.1, 400),
        lookAt(eye, target),
      );
      const revealing = t < INTRO_SECONDS;
      const revealRadius = glide(t / REVEAL_SECONDS) * REVEAL_REACH;
      const settle = ease(t / INTRO_SECONDS);
      const orbit = t * TILES.speed * 0.6;
      const reach = distance / 8;
      const lightLevel = 0.35 + 0.65 * settle;
      const [first, second] = LIGHTS;

      gl.viewport(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(surface.program);
      const u = surface.uniforms;
      gl.uniform4fv(u.uRipples, ripplesAt(t));
      gl.uniform4f(
        u.uWave,
        0.55 * TILES.pulse,
        3 * TILES.pulseSpeed + 1.2,
        1.6 * TILES.pulseWidth,
        46,
      );
      gl.uniform1f(u.uClock, t);
      gl.uniform4f(
        u.uSwell,
        1.3 * TILES.waves * (0.25 + 0.75 * settle),
        1.9 / TILES.waveScale,
        0,
        t * TILES.speed,
      );
      gl.uniform4f(
        u.uIntro,
        ORIGIN[0],
        ORIGIN[1],
        revealRadius,
        revealing ? 0.9 * (1 - smoothstep(0.55, 1, t / INTRO_SECONDS)) : 0,
      );
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform4f(
        u.uArea,
        AREA[0] + ORIGIN[0],
        AREA[1] + ORIGIN[1],
        AREA[2],
        AREA[3],
      );
      gl.uniform3f(u.uEye, eye[0], eye[1], eye[2]);
      gl.uniform3f(u.uColor, ...rgb(style.color));
      gl.uniform3f(u.uAccent, ...rgb(style.accent));
      gl.uniform3f(u.uSecond, ...rgb(style.second));
      gl.uniform3f(
        u.uLightA,
        target[0] + (first[0] + Math.sin(orbit * 0.7) * first[3]) * reach,
        first[1] * reach * lightLevel + 0.6,
        target[2] + (first[2] + Math.cos(orbit * 0.5) * first[4]) * reach,
      );
      gl.uniform3f(
        u.uLightB,
        target[0] + (second[0] + Math.cos(orbit * 0.6) * second[3]) * reach,
        second[1] * reach * lightLevel + 0.6,
        target[2] + (second[2] + Math.sin(orbit * 0.45) * second[4]) * reach,
      );
      gl.uniform1f(u.uTile, 1.2 * TILES.tileSize);
      gl.uniform1f(u.uAngle, TILES.rotation);
      gl.uniform1f(u.uGap, TILES.gap);
      gl.uniform1f(u.uRound, TILES.roundness);
      gl.uniform1f(u.uSoftness, TILES.softness);
      gl.uniform1f(u.uBulge, TILES.bulge);
      gl.uniform1f(u.uGloss, TILES.gloss);
      const far = Math.min(TILES.depth * 3.2 * reach, AREA[3] * 0.62);
      gl.uniform2f(u.uRange, far * 0.5, far);
      gl.uniform1f(u.uBrightness, TILES.brightness * (style.brightness ?? 1));
      gl.uniform4f(
        u.uReveal,
        ORIGIN[0],
        ORIGIN[1],
        revealRadius,
        revealing ? 0 : 1,
      );
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    },
    "mesh",
  );

  return <ShaderCanvas canvas={canvas} opacity={style.opacity} />;
};
