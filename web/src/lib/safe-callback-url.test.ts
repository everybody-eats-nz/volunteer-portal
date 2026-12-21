import { describe, expect, it } from "vitest";
import { safeCallbackUrl } from "./safe-callback-url";

const ORIGIN = "https://volunteers.example.org";

describe("safeCallbackUrl", () => {
  it.each([
    "/",
    "/dashboard",
    "/admin/shifts/new",
    "/admin/shifts/cm1abc23/edit",
    "/v/cm1abc23?start=1",
    "/drive/register?van=cm1abc23",
    "/shifts?location=Glen%20Innes&date=2026-12-03",
    "/shifts/details#signups",
    "/admin/volunteers/u1?from=%2Fadmin%2Fusers",
    "/search?next=https://elsewhere.example",
    "/resources/a%2Fb",
    "/resources/100%",
  ])("keeps the path %s", (value) => {
    expect(safeCallbackUrl(value)).toBe(value);
  });

  it.each([
    // Absolute URLs and other schemes
    "https://elsewhere.example",
    "http://elsewhere.example/dashboard",
    "HTTPS://elsewhere.example",
    "https:/elsewhere.example",
    "https:elsewhere.example",
    "javascript:alert(1)",
    "data:text/html,hello",
    "mailto:someone@elsewhere.example",
    // Not rooted
    "elsewhere.example",
    "dashboard",
    "?next=/dashboard",
    "#top",
    " /dashboard",
    // Protocol-relative
    "//elsewhere.example",
    "///elsewhere.example",
    "//elsewhere.example/dashboard",
    // Backslashes
    "\\\\elsewhere.example",
    "/\\elsewhere.example",
    "\\/elsewhere.example",
    "/dashboard\\..\\elsewhere",
    "/search?q=a\\b",
    // Characters that URL parsers strip
    "/\t/elsewhere.example",
    "/\n/elsewhere.example",
    "/\r\\elsewhere.example",
    "/dashboard\u0000",
    // Encoded
    "%2F%2Felsewhere.example",
    "/%2Felsewhere.example",
    "/%2f%2felsewhere.example",
    "/%5Celsewhere.example",
    "/%255Celsewhere.example",
    "/%252Felsewhere.example",
    "/%09/elsewhere.example",
    "https%3A%2F%2Felsewhere.example",
    // Dot segments that collapse into a protocol-relative path
    "/..//elsewhere.example",
    "/.//elsewhere.example",
    "/dashboard/..//elsewhere.example",
    "/%2e%2e//elsewhere.example",
    "/..%2F%2Felsewhere.example",
  ])("rejects %j", (value) => {
    expect(safeCallbackUrl(value)).toBe("/dashboard");
    expect(safeCallbackUrl(value, { origin: ORIGIN })).toBe("/dashboard");
  });

  it.each([null, undefined, ""])("falls back for %j", (value) => {
    expect(safeCallbackUrl(value)).toBe("/dashboard");
  });

  it("uses the fallback it is given", () => {
    expect(safeCallbackUrl(null, { fallback: "/admin" })).toBe("/admin");
    expect(
      safeCallbackUrl("https://elsewhere.example", { fallback: "/admin" })
    ).toBe("/admin");
  });

  describe("with the site's origin", () => {
    it.each([
      [ORIGIN, "/"],
      [`${ORIGIN}/`, "/"],
      [`${ORIGIN}/admin/shifts/new`, "/admin/shifts/new"],
      [`${ORIGIN}/v/abc?start=1#top`, "/v/abc?start=1#top"],
      ["/dashboard", "/dashboard"],
    ])("turns %s into %s", (value, expected) => {
      expect(safeCallbackUrl(value, { origin: ORIGIN })).toBe(expected);
    });

    it.each([
      `${ORIGIN}.elsewhere.example/`,
      `${ORIGIN}@elsewhere.example/`,
      `${ORIGIN}:8443/dashboard`,
      `${ORIGIN}//elsewhere.example`,
      `${ORIGIN}/\\elsewhere.example`,
      "http://volunteers.example.org/dashboard",
    ])("rejects %s", (value) => {
      expect(safeCallbackUrl(value, { origin: ORIGIN })).toBe("/dashboard");
    });

    it("is not assumed when no origin is passed", () => {
      expect(safeCallbackUrl(`${ORIGIN}/admin`)).toBe("/dashboard");
    });
  });
});
