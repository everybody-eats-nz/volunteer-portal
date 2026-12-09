import { type RefObject, useLayoutEffect, useRef } from "react";
import { AbsoluteFill } from "remotion";
import { layout } from "../theme";

/**
 * Shared plumbing for the shader backgrounds. Each one is adapted from a
 * React Bits background (reactbits.dev, MIT + Commons Clause) and made
 * deterministic: a video frame must look the same however, whenever and in
 * whatever order it's drawn, so time comes from the frame number, the
 * mouse and wall clock are gone, and clicks become beats of the music.
 */

/**
 * Canvases draw at half the frame's resolution and are scaled up: the
 * backgrounds are soft, and it quarters the work for software WebGL on the
 * render server and for phones playing the video live.
 */
export const RESOLUTION = 0.5;
export const CANVAS_WIDTH = Math.round(layout.width * RESOLUTION);
export const CANVAS_HEIGHT = Math.round(layout.height * RESOLUTION);

/**
 * Canvas pixels per CSS pixel of a phone showing the frame (about 390 CSS
 * pixels across). The React Bits originals size their lines in CSS pixels;
 * this keeps them as fine as they look on a web page, not hairlines.
 */
export const CANVAS_PER_CSS_PIXEL = CANVAS_WIDTH / 390;

/** One triangle covering the viewport, positioned from gl_VertexID. */
export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export type Program<U extends string> = {
  readonly program: WebGLProgram;
  readonly uniforms: Record<U, WebGLUniformLocation | null>;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    // On a lost context every call fails and there is no log to show;
    // useGl sets up again once the context is back.
    if (!gl.isContextLost()) console.error(gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Compiles and links a fragment shader, over the full-screen triangle
 * unless given its own vertex shader, and finds its uniforms.
 */
export function makeProgram<U extends string>(
  gl: WebGL2RenderingContext,
  fragmentSource: string,
  names: readonly U[],
  vertexSource = VERTEX,
): Program<U> | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(program));
    return null;
  }
  const uniforms = Object.fromEntries(
    names.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Record<U, WebGLUniformLocation | null>;
  return { program, uniforms };
}

/** "#rrggbb" to 0-1 channels. */
export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Up to `max` colours packed for a vec3 array uniform. */
export function packColors(colors: readonly string[], max: number) {
  const data = new Float32Array(max * 3);
  colors.slice(0, max).forEach((c, i) => data.set(rgb(c), i * 3));
  return data;
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Start times of the beats (every `every` beats) up to `t`, newest first. */
export function recentBeats(
  t: number,
  beat: number,
  every: number,
  max: number,
): number[] {
  const period = beat * every;
  const last = Math.floor(t / period + 1e-6);
  const starts: number[] = [];
  for (let k = 0; k < max && last - k >= 0; k++)
    starts.push((last - k) * period);
  return starts;
}

/** What `setUp` made, and the context and function it was made with. */
type Built<T> = {
  readonly gl: WebGL2RenderingContext;
  readonly setUp: (gl: WebGL2RenderingContext) => T | null;
  readonly value: T;
};

function build<T>(
  gl: WebGL2RenderingContext,
  setUp: (gl: WebGL2RenderingContext) => T | null,
): Built<T> | null {
  // Nothing can be made on a lost context; the restored event builds then.
  if (gl.isContextLost()) return null;
  // A null on a live context is final (an extension the GPU lacks, a shader
  // that won't compile), so it isn't asked for again on every frame.
  const value = setUp(gl);
  return value === null ? null : { gl, setUp, value };
}

/**
 * A WebGL2 canvas the size of the frame (at {@link RESOLUTION}), set up
 * once with `setUp` and redrawn with `draw` before every paint, so the
 * frame the renderer captures always shows its own picture. `setUp` must
 * be a stable (module-level) function. `surface` asks for a depth buffer
 * and antialiasing, for backgrounds drawn as 3D meshes.
 *
 * A canvas only ever has the one context, so it is kept for as long as the
 * canvas is on the page and handed back when the canvas leaves it. If the
 * browser takes the context away (a GPU reset, too many contexts, a tab
 * left in the background), everything is set up and drawn again when it
 * comes back.
 */
export function useGl<T>(
  setUp: (gl: WebGL2RenderingContext) => T | null,
  draw: (gl: WebGL2RenderingContext, state: T) => void,
  surface: "flat" | "mesh" = "flat",
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const built = useRef<Built<T> | null>(null);
  const latest = useRef({ setUp, draw });
  const watched = useRef<HTMLCanvasElement | null>(null);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const gl = element.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: surface === "mesh",
      depth: surface === "mesh",
      stencil: false,
      // The renderer screenshots the page after drawing; keep what was drawn.
      preserveDrawingBuffer: true,
    });
    if (!gl) return;

    // These listen for as long as the canvas lives, not just while this
    // effect is on: React turns effects off under a hidden page, and a
    // context lost with nobody listening is never given back. So they are
    // added once per canvas and deliberately never removed; they go with it.
    if (watched.current !== element) {
      watched.current = element;
      element.addEventListener("webglcontextlost", (event) => {
        // Asks the browser to restore the context when it can.
        event.preventDefault();
        built.current = null;
      });
      element.addEventListener("webglcontextrestored", () => {
        // If the context goes again part-way through, that loss brings its
        // own pair of events, so nothing is tried again from here.
        const current = build(gl, latest.current.setUp);
        built.current = current;
        // A paused video isn't rendering; put its frame back now.
        if (current) latest.current.draw(gl, current.value);
      });
    }

    // React runs effects again over the same canvas (Strict Mode, a page
    // hidden and shown again, Fast Refresh): keep what is already set up.
    if (built.current?.gl !== gl || built.current.setUp !== setUp)
      built.current = build(gl, setUp);

    return () => {
      // The clean-up also runs when React only hides the canvas or is about
      // to run the effect again, and a context that is given up can't be
      // had again on the same canvas. Hand it back, since browsers keep
      // only a handful alive, once the canvas has really left the page.
      queueMicrotask(() => {
        if (element.isConnected) return;
        if (built.current?.gl === gl) built.current = null;
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      });
    };
  }, [setUp, surface]);

  useLayoutEffect(() => {
    latest.current = { setUp, draw };
    const current = built.current;
    if (current && !current.gl.isContextLost()) draw(current.gl, current.value);
  });

  return canvas;
}

/** The canvas {@link useGl} draws into, stretched over the frame. */
export const ShaderCanvas = ({
  canvas,
  opacity = 1,
}: {
  readonly canvas: RefObject<HTMLCanvasElement | null>;
  readonly opacity?: number;
}) => (
  <AbsoluteFill style={{ pointerEvents: "none", opacity }}>
    <canvas
      ref={canvas}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      style={{ width: "100%", height: "100%" }}
    />
  </AbsoluteFill>
);

// Bloom for the line spiral: keep the bright parts, halve the picture a few
// times, blurring each level, then add the levels back up from the
// smallest.

const DOWN = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uExposure;
uniform float uFirst;
uniform float uCap;
out vec4 outColor;
vec3 pick(vec2 at) {
  vec3 c = texture(uSource, at).rgb * uExposure;
  // Only the bright parts go into the glow; the smaller levels are
  // already just those.
  if (uFirst > 0.5) {
    float peak = max(max(c.r, c.g), c.b);
    c *= smoothstep(0.3, 1.4, peak);
  }
  return c;
}
void main() {
  vec2 uv = gl_FragCoord.xy * 2.0 * uTexel;
  vec3 c = pick(uv + vec2(-0.5, -0.5) * uTexel);
  c += pick(uv + vec2(0.5, -0.5) * uTexel);
  c += pick(uv + vec2(-0.5, 0.5) * uTexel);
  c += pick(uv + vec2(0.5, 0.5) * uTexel);
  outColor = vec4(min(c * 0.25, vec3(uCap)), 1.0);
}`;

const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uStep;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 c = texture(uSource, uv).rgb * 0.2270270;
  c += texture(uSource, uv + uStep * 1.3846154).rgb * 0.3162162;
  c += texture(uSource, uv - uStep * 1.3846154).rgb * 0.3162162;
  c += texture(uSource, uv + uStep * 3.2307692).rgb * 0.0702703;
  c += texture(uSource, uv - uStep * 3.2307692).rgb * 0.0702703;
  outColor = vec4(c, 1.0);
}`;

const UP = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform sampler2D uBase;
uniform vec2 uSize;
uniform float uGain;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  outColor = vec4(texture(uBase, uv).rgb + texture(uSource, uv).rgb * uGain, 1.0);
}`;

export type Target = {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
};

/** An offscreen colour target; half floats where the GPU can render them. */
export function makeTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): Target | null {
  const float = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  if (!texture || !framebuffer) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    float ? gl.RGBA16F : gl.RGBA8,
    width,
    height,
    0,
    gl.RGBA,
    float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
    null,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texture, framebuffer, width, height };
}

/** Draws `program` (already in use) into `target`, or the canvas if null. */
export function drawTo(gl: WebGL2RenderingContext, target: Target | null) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
  gl.viewport(
    0,
    0,
    target ? target.width : gl.drawingBufferWidth,
    target ? target.height : gl.drawingBufferHeight,
  );
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

export function bindTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  texture: WebGLTexture,
) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
}

export type BloomOptions = {
  /** Brightness the picture is scaled by on the way down. */
  readonly exposure: number;
  /** Largest value a level may hold, so a hot spot can't blow out. */
  readonly cap: number;
  /** How much of each smaller level is added back to the one above. */
  readonly gain: number;
};

export type Bloom = {
  /** Blooms `source` and returns the texture holding the glow. */
  readonly run: (source: Target, options: BloomOptions) => WebGLTexture;
};

export function makeBloom(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  levelCount: number,
): Bloom | null {
  const down = makeProgram(gl, DOWN, [
    "uSource",
    "uTexel",
    "uExposure",
    "uFirst",
    "uCap",
  ]);
  const blur = makeProgram(gl, BLUR, ["uSource", "uStep", "uSize"]);
  const up = makeProgram(gl, UP, ["uSource", "uBase", "uSize", "uGain"]);
  if (!down || !blur || !up) return null;
  const levels: { a: Target; b: Target }[] = [];
  let w = width;
  let h = height;
  for (let i = 0; i < levelCount; i++) {
    w = Math.max(1, Math.round(w / 2));
    h = Math.max(1, Math.round(h / 2));
    const a = makeTarget(gl, w, h);
    const b = makeTarget(gl, w, h);
    if (!a || !b) return null;
    levels.push({ a, b });
  }

  const run = (scene: Target, options: BloomOptions) => {
    let source = scene;
    levels.forEach((level, index) => {
      gl.useProgram(down.program);
      bindTexture(gl, 0, source.texture);
      gl.uniform1i(down.uniforms.uSource, 0);
      gl.uniform2f(down.uniforms.uTexel, 1 / source.width, 1 / source.height);
      gl.uniform1f(down.uniforms.uExposure, index === 0 ? options.exposure : 1);
      gl.uniform1f(down.uniforms.uFirst, index === 0 ? 1 : 0);
      gl.uniform1f(down.uniforms.uCap, options.cap);
      drawTo(gl, level.a);
      gl.useProgram(blur.program);
      gl.uniform1i(blur.uniforms.uSource, 0);
      gl.uniform2f(blur.uniforms.uSize, level.a.width, level.a.height);
      bindTexture(gl, 0, level.a.texture);
      gl.uniform2f(blur.uniforms.uStep, 1 / level.a.width, 0);
      drawTo(gl, level.b);
      bindTexture(gl, 0, level.b.texture);
      gl.uniform2f(blur.uniforms.uStep, 0, 1 / level.a.height);
      drawTo(gl, level.a);
      source = level.a;
    });
    // Add each level into the one above, writing to its spare target so a
    // pass never reads the texture it writes.
    const glow = levels.map((level) => level.a);
    for (let i = levels.length - 2; i >= 0; i--) {
      const level = levels[i];
      gl.useProgram(up.program);
      bindTexture(gl, 0, glow[i + 1].texture);
      bindTexture(gl, 1, level.a.texture);
      gl.uniform1i(up.uniforms.uSource, 0);
      gl.uniform1i(up.uniforms.uBase, 1);
      gl.uniform2f(up.uniforms.uSize, level.b.width, level.b.height);
      gl.uniform1f(up.uniforms.uGain, options.gain);
      drawTo(gl, level.b);
      glow[i] = level.b;
    }
    return glow[0].texture;
  };

  return { run };
}
