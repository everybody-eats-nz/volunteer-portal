import { Avatar } from "../components/avatar";
import { Rise, Scene, Words } from "../components/motion";
import { Sound } from "../components/sound";
import { display, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fitFontSize, MONTHS, WEEKDAYS } from "../theme";
import { beats } from "../timeline";

type Regular = YearInReviewProps["crew"]["friends"][number];

const AVATAR = 170;
/** The first regular lands here, then one a beat. */
const ROWS_FROM = beats(1.5);
const ROW_EVERY = beats(1);

/**
 * The gist of their shared nights: the night they usually shared, and the
 * shift they most often worked together.
 */
export function sharedLine(regular: Regular): string {
  const night = WEEKDAYS[regular.weekday];
  const on = regular.role ? ` on ${regular.role}` : "";
  if (regular.nights === 1) {
    const month = MONTHS[regular.months.findIndex((n) => n > 0)];
    return `A ${night} in ${month}${on}`;
  }
  return `Mostly ${night}s${on}`;
}

const Row = ({
  regular,
  delay,
}: {
  readonly regular: Regular;
  readonly delay: number;
}) => (
  <Rise
    delay={delay}
    distance={40}
    style={{ display: "flex", alignItems: "center", gap: 36 }}
  >
    <Avatar name={regular.name} photoUrl={regular.photoUrl} size={AVATAR} />
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          ...display(72),
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {regular.name}
      </div>
      <div style={{ ...lead, fontWeight: 700, color: colors.sun }}>
        {regular.nights} {regular.nights === 1 ? "night" : "nights"} together
      </div>
      <div style={{ ...lead, fontSize: 38 }}>{sharedLine(regular)}</div>
    </div>
  </Rise>
);

/**
 * Their regular crew: the friends they shared the most nights with, how
 * many, and when and on what they usually worked together.
 */
export const Regulars = ({ crew }: YearInReviewProps) => {
  const regulars = crew.friends;
  if (regulars.length === 0) return null;

  return (
    <Scene id="regulars" style={{ justifyContent: "center" }}>
      {regulars.map((regular, i) => (
        <Sound
          key={regular.name}
          name="plate-down"
          at={ROWS_FROM + i * ROW_EVERY}
          volume={0.35}
        />
      ))}
      <Words
        text={["Your regular", { italic: "crew" }]}
        delay={0.1}
        style={{
          ...display(fitFontSize("Your regular crew", 120, undefined, 0.58)),
          marginBottom: 72,
        }}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 64 }}>
        {regulars.map((regular, i) => (
          <Row
            key={regular.name}
            regular={regular}
            delay={ROWS_FROM + i * ROW_EVERY}
          />
        ))}
      </div>
    </Scene>
  );
};
