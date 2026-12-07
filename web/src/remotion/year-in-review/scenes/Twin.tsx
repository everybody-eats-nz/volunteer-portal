import type { ReactNode } from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { Avatar } from "../components/avatar";
import {
  clamp,
  easeOut,
  Rise,
  Scene,
  useSquash,
  Words,
} from "../components/motion";
import { Sound } from "../components/sound";
import { body, display, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fitFontSize, fonts, MONTHS, WEEKDAYS } from "../theme";
import { beats } from "../timeline";

/** Each face of the twins icon, and how far the two overlap once met. */
const FACE = 220;
const OVERLAP = 56;
/** The twins glide in and meet on beat three. */
const MEET = beats(3);
const PLACE_FROM = MEET + 0.25;
const FACTS_FROM = beats(5);
const SHARED_AT = beats(8.5);

/**
 * The twins icon: the volunteer's face and their twin's initials gliding in
 * from either side and bumping together on the beat, a glow behind them,
 * each named underneath. A twin with no name on file is a question mark.
 */
const Twins = ({
  firstName,
  photoUrl,
  initials,
}: {
  readonly firstName: string;
  readonly photoUrl: string | null;
  readonly initials: string | null;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const glide = interpolate(frame, [0.1 * fps, MEET * fps], [0, 1], {
    ...clamp,
    easing: easeOut,
  });
  const squash = useSquash(MEET, 0.12);
  const lit = interpolate(
    frame,
    [MEET * fps, (MEET + 0.4) * fps],
    [0, 1],
    clamp,
  );
  const apart = 300 * (1 - glide);

  const person = (face: ReactNode, label: string, side: -1 | 1) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: FACE,
        marginLeft: side === 1 ? -OVERLAP : 0,
        // The twin sits in front: two initials need the whole circle, where
        // one initial or a photo can lose an edge.
        zIndex: side === 1 ? 1 : 0,
        translate: `${side * apart}px 0px`,
      }}
    >
      <div style={{ scale: `1 ${squash}`, transformOrigin: "50% 100%" }}>
        {face}
      </div>
      <div
        style={{
          fontFamily: fonts.body,
          fontWeight: 700,
          fontSize: 38,
          marginTop: 20,
        }}
      >
        {label}
      </div>
    </div>
  );

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        justifyContent: "center",
        opacity: interpolate(frame, [0.1 * fps, 0.4 * fps], [0, 1], clamp),
      }}
    >
      {/* The glow behind them once they've met. */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: FACE / 2,
          width: 520,
          height: 520,
          translate: "-50% -50%",
          borderRadius: "50%",
          background: `radial-gradient(closest-side, ${colors.sun}, transparent)`,
          opacity: lit * 0.4,
        }}
      />
      {person(
        <Avatar name={firstName} photoUrl={photoUrl} size={FACE} />,
        "You",
        -1,
      )}
      {person(
        <Avatar
          name="Twin"
          photoUrl={null}
          initials={initials ?? "?"}
          fill={colors.peach}
          size={FACE}
        />,
        "Twin",
        1,
      )}
    </div>
  );
};

const Fact = ({
  label,
  value,
  delay,
}: {
  readonly label: string;
  readonly value: string;
  readonly delay: number;
}) => (
  <Rise delay={delay} distance={30}>
    <div style={{ ...body, fontSize: 34, color: colors.forest200 }}>
      {label}
    </div>
    <div
      style={{
        ...display(fitFontSize(value, 70, 400)),
        color: colors.cream,
        marginTop: 6,
      }}
    >
      {value}
    </div>
  </Rise>
);

/**
 * What the volunteer and their twin have in common, most specific first,
 * falling back to the mahi itself.
 */
function sharedLine(
  props: YearInReviewProps,
  twin: NonNullable<YearInReviewProps["twin"]>,
): string {
  const sameRole = props.roles[0]?.name === twin.role;
  const sameNight = props.rhythm.favouriteWeekday === twin.weekday;
  const night = WEEKDAYS[twin.weekday];
  if (sameRole && sameNight) {
    return `You're both ${night} ${twin.role} regulars.`;
  }
  if (sameRole) return `You're both ${twin.role} regulars.`;
  if (sameNight) return `You both never miss a ${night}.`;
  if (props.rhythm.busiestMonth === twin.busiestMonth) {
    return `You were both flat out in ${MONTHS[twin.busiestMonth]}.`;
  }
  return "Same mahi, different kitchen.";
}

/**
 * Their "mahi twin", after Spotify Wrapped's Audio Twin: the volunteer at
 * another restaurant whose year was most like theirs, known only by their
 * initials. Who they are stays a mystery; where they are and how they
 * volunteer doesn't.
 */
export const Twin = (props: YearInReviewProps) => {
  const twin = props.twin;
  if (!twin) return null;

  return (
    <Scene id="twin">
      <Sound name="plate-down" at={MEET} volume={0.5} />
      <Sound name="page-turn" at={FACTS_FROM} volume={0.3} />
      <Sound name="medal" at={SHARED_AT} volume={0.35} />
      <Words
        text={["Your volunteer", { italic: "twin" }]}
        delay={0.05}
        stagger={0.05}
        style={{
          ...display(fitFontSize("Your volunteer twin", 110, undefined, 0.58)),
          textAlign: "center",
        }}
      />
      <div style={{ marginTop: 48 }}>
        <Twins
          firstName={props.firstName}
          photoUrl={props.photoUrl}
          initials={twin.initials}
        />
      </div>
      <Words
        text="They volunteer at"
        delay={PLACE_FROM}
        stagger={0.05}
        style={{ ...lead, marginTop: 44, textAlign: "center" }}
      />
      <Words
        text={[{ italic: twin.place }]}
        delay={PLACE_FROM + 0.25}
        style={{
          ...display(fitFontSize(twin.place, 130, undefined, 0.6, 80)),
          color: colors.sun,
          marginTop: 10,
          textAlign: "center",
        }}
      />
      <div
        style={{
          marginTop: 56,
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          columnGap: 40,
          rowGap: 34,
        }}
      >
        <Fact label="Go-to mahi" value={twin.role} delay={FACTS_FROM} />
        <Fact
          label="Usually on"
          value={`${WEEKDAYS[twin.weekday]}s`}
          delay={FACTS_FROM + 0.12}
        />
        <Fact
          label="Shifts this year"
          value={String(twin.shifts)}
          delay={FACTS_FROM + 0.24}
        />
        <Fact
          label="Volunteering since"
          value={String(twin.since)}
          delay={FACTS_FROM + 0.36}
        />
      </div>
      <Rise delay={SHARED_AT} distance={30} style={{ marginTop: 52 }}>
        <div
          style={{
            ...body,
            fontWeight: 600,
            color: colors.sun,
            textAlign: "center",
            margin: "0 auto",
          }}
        >
          {sharedLine(props, twin)}
        </div>
      </Rise>
    </Scene>
  );
};
