import { describe, expect, it, vi } from "vitest";
import { BEAT } from "../timeline";
import { ripplesAt } from "./acid-squares";
import { liftFor, swingAt } from "./aurora";
import { groundAt, swellsAt } from "./gradient-waves";
import { fallAt, warpAt } from "./lightfall";
import { surgeAt } from "./light-tunnel";
import { spiralClock } from "./line-spiral";
import { strokesAt } from "./liquid-ether";
import { makeProgram, recentBeats } from "./webgl";

// theme.ts registers the brand fonts when it loads; there are none in Node.
// (vi.mock is hoisted above the imports.)
vi.mock("@remotion/fonts", () => ({ loadFont: () => undefined }));

describe("recentBeats", () => {
  it("lists the latest beats newest first, never before the scene", () => {
    expect(recentBeats(0, BEAT, 1, 3)).toEqual([0]);
    expect(recentBeats(1.2, BEAT, 1, 3)).toEqual([1, 0.5, 0]);
    expect(recentBeats(2.1, BEAT, 2, 2)).toEqual([2, 1]);
  });

  it("counts a beat that lands exactly on a frame", () => {
    expect(recentBeats(BEAT * 4, BEAT, 1, 1)).toEqual([BEAT * 4]);
  });
});

describe("makeProgram", () => {
  /**
   * Just enough of a context for a program that fails where asked. A lost
   * context answers null to everything.
   */
  const context = (fails: "compile" | "link", lost: boolean) =>
    ({
      createShader: () => ({}),
      shaderSource: () => undefined,
      compileShader: () => undefined,
      getShaderParameter: () => (lost ? null : fails !== "compile"),
      getShaderInfoLog: () => (lost ? null : "ERROR: 0:1: syntax error"),
      deleteShader: () => undefined,
      createProgram: () => ({}),
      attachShader: () => undefined,
      linkProgram: () => undefined,
      getProgramParameter: () => (lost ? null : false),
      getProgramInfoLog: () => (lost ? null : "ERROR: varyings don't match"),
      isContextLost: () => lost,
    }) as unknown as WebGL2RenderingContext;

  /** A context whose shaders compile, then is lost before they link. */
  const lostBeforeLinking = () => {
    let linked = false;
    return {
      ...context("link", false),
      linkProgram: () => {
        linked = true;
      },
      getProgramParameter: () => null,
      getProgramInfoLog: () => null,
      isContextLost: () => linked,
    } as unknown as WebGL2RenderingContext;
  };

  const logged = (gl: WebGL2RenderingContext) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(makeProgram(gl, "void main() {}", [])).toBeNull();
    const calls = error.mock.calls.map(([message]) => message);
    error.mockRestore();
    return calls;
  };

  it("says why a shader didn't compile", () => {
    // Once for the vertex shader, once for the fragment shader.
    expect(logged(context("compile", false))).toEqual([
      "ERROR: 0:1: syntax error",
      "ERROR: 0:1: syntax error",
    ]);
  });

  it("says why a program didn't link", () => {
    expect(logged(context("link", false))).toEqual([
      "ERROR: varyings don't match",
    ]);
  });

  it("stays quiet on a lost context, which has no reason to give", () => {
    expect(logged(context("compile", true))).toEqual([]);
    expect(logged(lostBeforeLinking())).toEqual([]);
  });
});

describe("Light Tunnel surge", () => {
  it("restarts every other beat", () => {
    expect(surgeAt(0)[1]).toBe(0);
    const [depth, level] = surgeAt(0.3);
    const [nextDepth, nextLevel] = surgeAt(0.3 + BEAT * 2);
    expect(nextDepth).toBeCloseTo(depth, 9);
    expect(nextLevel).toBeCloseTo(level, 9);
  });

  it("rushes inwards and dies away before the next", () => {
    const [early, bright] = surgeAt(0.15);
    const [late, dim] = surgeAt(0.9);
    expect(late).toBeGreaterThan(early);
    expect(dim).toBeLessThan(bright);
  });
});

describe("Gradient Waves swells", () => {
  it("finds the calm sea under the lower half of the frame", () => {
    expect(groundAt([0.5, 0.85], 9 / 16)).not.toBeNull();
  });

  it("raises a swell every other beat", () => {
    const peak = (t: number) => swellsAt(t).peak;
    expect(peak(0)).toBe(0);
    expect(peak(0.4)).toBeGreaterThan(0);
    // Each new swell rises from nothing; the last is still rolling.
    expect(swellsAt(BEAT * 2 + 0.4).data[5]).toBeGreaterThan(0);
  });
});

describe("Line Spiral clock", () => {
  it("is the same whenever it's asked", () => {
    expect(spiralClock(3.2)).toEqual(spiralClock(3.2));
  });

  it("surges on the beat", () => {
    const pace = (t: number) =>
      (spiralClock(t + 1 / 30).travel - spiralClock(t).travel) * 30;
    // Just after a kick it travels faster than just before the next.
    expect(pace(BEAT * 4)).toBeGreaterThan(pace(BEAT * 5 - 1 / 30));
  });
});

describe("Lightfall warp", () => {
  it("kicks on every beat and dies away between", () => {
    expect(warpAt(BEAT * 3 + 0.01)).toBeGreaterThan(warpAt(BEAT * 4 - 0.01));
  });

  it("only ever falls forward, fastest in the opening rush", () => {
    expect(fallAt(1)).toBeGreaterThan(fallAt(0.5));
    expect(fallAt(0.5) - fallAt(0)).toBeGreaterThan(fallAt(6) - fallAt(5.5));
  });
});

describe("Liquid Ether strokes", () => {
  it("stirs the same way every render", () => {
    expect(strokesAt(200)).toEqual(strokesAt(200));
  });

  it("adds a burst every other beat after the opening sweep", () => {
    const perBurst = Math.round(BEAT * 2 * 60);
    expect(strokesAt(perBurst * 3)).toHaveLength(2);
    expect(strokesAt(perBurst * 3 + 1)).toHaveLength(1);
  });

  it("leaves the bursts out for a scene that wants it calm", () => {
    const perBurst = Math.round(BEAT * 2 * 60);
    expect(strokesAt(perBurst * 3, false)).toHaveLength(1);
  });
});

describe("Acid Squares ripples", () => {
  it("rolls one out every other beat, newest first", () => {
    const at = BEAT * 6 + 0.1;
    const data = ripplesAt(at);
    expect(data[2]).toBeCloseTo(BEAT * 6, 9);
    expect(data[6]).toBeCloseTo(BEAT * 4, 9);
    expect(data[10]).toBeCloseTo(BEAT * 2, 9);
    expect(data[15]).toBe(0);
  });
});

describe("Aurora", () => {
  it("hangs the curtain's edge where asked", () => {
    // React Bits' own lift of 0.2 puts the edge about 43% down.
    expect(liftFor(0.43)).toBeCloseTo(0.193, 3);
    // Lower edge, larger lift.
    expect(liftFor(0.5)).toBeGreaterThan(liftFor(0.3));
  });

  it("swings on every other beat and nearly settles in between", () => {
    expect(swingAt(0.001)).toBeLessThan(0.01);
    expect(swingAt(0.2)).toBeGreaterThan(0.1);
    // A lift outlasts the gap to the next, leaving only a small tail.
    expect(swingAt(BEAT * 2 - 0.01)).toBeLessThan(0.02);
    expect(swingAt(BEAT * 4 + 0.2)).toBeCloseTo(swingAt(BEAT * 2 + 0.2), 9);
  });
});
