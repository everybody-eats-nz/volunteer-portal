import { existsSync, readdirSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { adminRosterHref, adminShiftHref } from "./admin-shift-links";

const APP_DIR = path.join(__dirname, "..", "app");

/**
 * Whether an App Router page renders at `pathname`: walks src/app matching each
 * segment to a static folder or a `[param]` folder, looking through route
 * groups like `(dashboard)`.
 */
function hasPage(pathname: string): boolean {
  const segments = pathname.split("?")[0].split("/").filter(Boolean);

  function match(dir: string, rest: string[]): boolean {
    if (rest.length === 0 && existsSync(path.join(dir, "page.tsx"))) {
      return true;
    }
    const entries = readdirSync(dir, { withFileTypes: true }).filter((e) =>
      e.isDirectory()
    );
    const [segment, ...tail] = rest;
    return entries.some((e) => {
      const next = path.join(dir, e.name);
      if (/^\(.+\)$/.test(e.name)) return match(next, rest);
      if (segment === undefined) return false;
      if (e.name === segment) return match(next, tail);
      if (/^\[[^.]+\]$/.test(e.name)) return match(next, tail);
      return false;
    });
  }

  return match(APP_DIR, segments);
}

describe("adminShiftHref", () => {
  it("is the permanent /admin/shifts/{id} link", () => {
    expect(adminShiftHref("shift_123")).toBe("/admin/shifts/shift_123");
  });

  // Admin notifications store this link; it once pointed at a route with no
  // page, so every click 404'd.
  it("resolves to a real page", () => {
    expect(hasPage(adminShiftHref("shift_123"))).toBe(true);
  });
});

describe("adminRosterHref", () => {
  const shift = {
    id: "shift_123",
    // 9:30pm UTC on 3 Dec is 10:30am on 4 Dec in Auckland (NZDT, UTC+13)
    start: new Date("2026-12-03T21:30:00Z"),
    location: "Wellington",
  };

  it("points at the roster for the shift's NZ day and restaurant", () => {
    expect(adminRosterHref(shift)).toBe(
      "/admin/shifts?date=2026-12-04&location=Wellington"
    );
  });

  it("names the shift to highlight when asked", () => {
    expect(adminRosterHref(shift, { highlight: true })).toBe(
      "/admin/shifts?date=2026-12-04&location=Wellington&shiftId=shift_123"
    );
  });

  it("encodes free-text pop-up venue names", () => {
    const href = adminRosterHref({ ...shift, location: "Tom & Jo's Pop-up" });
    expect(new URL(href, "http://x").searchParams.get("location")).toBe(
      "Tom & Jo's Pop-up"
    );
  });

  it("leaves the location out when the shift has none", () => {
    expect(adminRosterHref({ ...shift, location: null })).toBe(
      "/admin/shifts?date=2026-12-04"
    );
  });

  it("resolves to a real page", () => {
    expect(hasPage(adminRosterHref(shift))).toBe(true);
  });
});
