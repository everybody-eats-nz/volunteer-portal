import type { CSSProperties } from "react";
import { fonts } from "../theme";

// Figtree throughout, heavy enough to read over the moving backgrounds:
// extra-bold headlines set tight with an italic phrase, sentences at
// medium and semi-bold. Sizes are for the 1080px-wide frame.

/** The short line that sets up each scene's hero number or phrase. */
export const lead: CSSProperties = {
  fontFamily: fonts.body,
  fontWeight: 600,
  fontSize: 50,
  lineHeight: 1.25,
  textWrap: "balance",
};

/** Supporting sentences under the hero. */
export const body: CSSProperties = {
  fontFamily: fonts.body,
  fontWeight: 500,
  fontSize: 44,
  lineHeight: 1.4,
  maxWidth: 860,
  textWrap: "balance",
};

/** Headline and hero-number type; pass a size per use. */
export const display = (fontSize: number): CSSProperties => ({
  fontFamily: fonts.display,
  fontWeight: 800,
  fontSize,
  lineHeight: 0.96,
  letterSpacing: "-0.03em",
  textWrap: "balance",
});

/** The italic phrase inside a display line. */
export const italic: CSSProperties = {
  fontStyle: "italic",
};
