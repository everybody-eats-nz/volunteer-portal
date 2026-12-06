import { describe, it, expect, vi } from "vitest";

vi.stubEnv("NEXTAUTH_URL", "https://volunteers.example.org/");

import {
  apiPhotoUrl,
  createApiPhotoUrlResolver,
  decodeInlinePhoto,
  inlinePhotoHash,
  withSenderPhotoUrls,
} from "./profile-photo-urls";

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const inline = (type = "image/jpeg", bytes = JPEG_BYTES) =>
  `data:${type};base64,${bytes.toString("base64")}`;

describe("apiPhotoUrl", () => {
  it("swaps an inline photo for a URL on the photo route", () => {
    const photo = inline();
    expect(apiPhotoUrl("user-1", photo)).toBe(
      `https://volunteers.example.org/api/photos/user-1/${inlinePhotoHash(photo)}`
    );
  });

  it("passes hosted URLs through untouched", () => {
    const hosted =
      "https://project.supabase.co/storage/v1/object/public/profile-photos/a.jpg";
    expect(apiPhotoUrl("user-1", hosted)).toBe(hosted);
  });

  it("maps a missing photo to null", () => {
    expect(apiPhotoUrl("user-1", null)).toBeNull();
    expect(apiPhotoUrl("user-1", undefined)).toBeNull();
    expect(apiPhotoUrl("user-1", "")).toBeNull();
  });

  it("changes the URL when the photo changes", () => {
    const before = apiPhotoUrl("user-1", inline());
    const after = apiPhotoUrl(
      "user-1",
      inline("image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe1]))
    );
    expect(after).not.toBe(before);
  });

  it("keeps the payload small whatever the photo's size", () => {
    const big = inline("image/jpeg", Buffer.alloc(40_000, 7));
    expect(apiPhotoUrl("user-1", big)!.length).toBeLessThan(120);
  });
});

describe("createApiPhotoUrlResolver", () => {
  it("resolves the same user to the same URL", () => {
    const photoUrl = createApiPhotoUrlResolver();
    const photo = inline();
    expect(photoUrl("user-1", photo)).toBe(photoUrl("user-1", photo));
    expect(photoUrl("user-1", photo)).toBe(apiPhotoUrl("user-1", photo));
  });

  it("passes hosted and missing photos through", () => {
    const photoUrl = createApiPhotoUrlResolver();
    expect(photoUrl("user-1", "https://example.org/a.png")).toBe(
      "https://example.org/a.png"
    );
    expect(photoUrl("user-2", null)).toBeNull();
  });
});

describe("withSenderPhotoUrls", () => {
  it("rewrites each sender's photo and keeps the rest of the row", () => {
    const photo = inline();
    const [row] = withSenderPhotoUrls([
      { id: "m1", body: "Kia ora", sender: { id: "u1", profilePhotoUrl: photo } },
    ]);
    expect(row.body).toBe("Kia ora");
    expect(row.sender.profilePhotoUrl).toBe(apiPhotoUrl("u1", photo));
  });
});

describe("decodeInlinePhoto", () => {
  it("decodes a JPEG", () => {
    const decoded = decodeInlinePhoto(inline());
    expect(decoded?.contentType).toBe("image/jpeg");
    expect(decoded?.body.equals(JPEG_BYTES)).toBe(true);
  });

  it("normalises image/jpg", () => {
    expect(decodeInlinePhoto(inline("image/jpg"))?.contentType).toBe(
      "image/jpeg"
    );
  });

  it("refuses SVG, which could run script from our origin", () => {
    expect(
      decodeInlinePhoto(inline("image/svg+xml", Buffer.from("<svg/>")))
    ).toBeNull();
  });

  it("refuses anything that isn't a base64 image", () => {
    expect(decodeInlinePhoto("data:text/html;base64,PGgxPg==")).toBeNull();
    expect(decodeInlinePhoto("data:image/png,raw")).toBeNull();
    expect(decodeInlinePhoto("data:image/png;base64,")).toBeNull();
    expect(decodeInlinePhoto("https://example.org/a.png")).toBeNull();
  });
});
