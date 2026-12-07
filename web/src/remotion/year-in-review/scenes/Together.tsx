import { CountUp, Rise, Scene, Words } from "../components/motion";
import { Climb } from "../components/climb";
import { body, display, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fitFontSize, formatNumber } from "../theme";
import { beats } from "../timeline";

/** The meals count lands on beat four. */
const COUNT_LANDS = beats(4);

const Count = ({ value }: { readonly value: number }) => {
  return (
    <div
      style={{
        ...display(fitFontSize(formatNumber(value), 290, undefined, 0.6)),
        color: colors.sun,
        marginTop: 16,
      }}
    >
      <Climb value={value} start={0.35} land={COUNT_LANDS} />
    </div>
  );
};

const Stat = ({
  value,
  label,
  delay,
  numberWidth,
}: {
  readonly value: number;
  readonly label: string;
  readonly delay: number;
  readonly numberWidth: number;
}) => (
  <Rise delay={delay} distance={30}>
    <div style={{ display: "flex", alignItems: "baseline", gap: 24 }}>
      <div style={{ ...display(96), color: colors.sun, minWidth: numberWidth }}>
        <CountUp value={value} delay={delay} duration={0.9} />
      </div>
      <div style={{ ...body, fontWeight: 500 }}>{label}</div>
    </div>
  </Rise>
);

export const Together = ({ year, organisation }: YearInReviewProps) => {
  // Line the labels up just past the widest number.
  const numberWidth =
    Math.max(
      ...[
        organisation.serviceNights,
        organisation.volunteers,
        organisation.volunteerHours,
      ].map((n) => formatNumber(n).length),
    ) * 54;

  return (
    <Scene id="together">
      <Words
        text="Together, Everybody Eats served"
        delay={0.05}
        stagger={0.05}
        style={{ ...lead, color: colors.forest200 }}
      />
      <Count value={organisation.mealsServed} />
      <Words
        text={["meals in", { italic: String(year) }]}
        delay={0.4}
        style={display(120)}
      />
      <div
        style={{
          marginTop: 48,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <Stat
          value={organisation.serviceNights}
          label="service nights"
          delay={COUNT_LANDS + 0.1}
          numberWidth={numberWidth}
        />
        <Stat
          value={organisation.volunteers}
          label="volunteers"
          delay={COUNT_LANDS + 0.3}
          numberWidth={numberWidth}
        />
        <Stat
          value={organisation.volunteerHours}
          label="hours of mahi"
          delay={COUNT_LANDS + 0.5}
          numberWidth={numberWidth}
        />
      </div>
    </Scene>
  );
};
