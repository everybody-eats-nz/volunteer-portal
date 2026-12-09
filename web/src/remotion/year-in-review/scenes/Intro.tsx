import { Img, staticFile } from "remotion";
import { Avatar } from "../components/avatar";
import { Pop, Rise, Scene, useSquash, Words } from "../components/motion";
import { Sound } from "../components/sound";
import { display, halo, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fitFontSize, layout } from "../theme";
import { beats } from "../timeline";

const LOGO_WIDTH = 220;
/** The volunteer's photo, or their initial, above the greeting. */
const AVATAR = 230;
const GREETING_MAX = 150;
const GREETING_MIN = 104;
/** Figtree's average glyph width, generous so a wrap is never missed. */
const GREETING_CHAR_WIDTH = 0.58;
/** Seconds into the scene the year lands: beat three. */
const YEAR_LANDS = beats(3);

/** The year, as big as the frame allows, landing with a thump. */
const Year = ({ year }: { readonly year: number }) => {
  const squash = useSquash(YEAR_LANDS, 0.14);
  return (
    <div style={{ scale: `1 ${squash}`, transformOrigin: "50% 100%" }}>
      <Words
        text={String(year)}
        delay={YEAR_LANDS - 0.55}
        style={{
          ...display(
            fitFontSize(
              String(year),
              440,
              layout.width - layout.gutter * 2,
              0.62,
            ),
          ),
          color: colors.sun,
        }}
      />
      <Sound name="mouse-click" at={YEAR_LANDS} volume={0.3} />
    </div>
  );
};

export const Intro = ({ firstName, photoUrl, year }: YearInReviewProps) => {
  const greeting = `Kia ora, ${firstName}`;

  return (
    <Scene
      id="intro"
      reveal={0}
      style={{ alignItems: "center", textAlign: "center" }}
    >
      <Rise delay={0.1} distance={24}>
        <Img
          src={staticFile("logo.svg")}
          style={{ width: LOGO_WIDTH, display: "block" }}
        />
      </Rise>
      {/* One poster under the logo: who, which year, and what this is. */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Pop delay={0.2}>
          {/* Peach behind an initial, so the year stays the only sun. */}
          <Avatar
            name={firstName}
            photoUrl={photoUrl}
            size={AVATAR}
            fill={colors.peach}
          />
        </Pop>
        <Words
          text={["Kia ora,", { italic: firstName }]}
          delay={0.4}
          style={{
            ...display(
              fitFontSize(
                greeting,
                GREETING_MAX,
                undefined,
                GREETING_CHAR_WIDTH,
                GREETING_MIN,
              ),
            ),
            marginTop: 36,
          }}
        />
        <div style={{ marginTop: 28 }}>
          <Year year={year} />
        </div>
        <Rise delay={1.3} style={{ marginTop: 20 }}>
          <div
            style={{
              ...lead,
              fontSize: 58,
              fontWeight: 700,
              color: colors.paper,
              // The spiral's bright strands run behind this line.
              ...halo,
            }}
          >
            Here&apos;s your year, served
          </div>
        </Rise>
      </div>
    </Scene>
  );
};
