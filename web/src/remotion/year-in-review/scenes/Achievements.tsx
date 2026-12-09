import { useMemo } from "react";
import {
  interpolate,
  random,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { clamp, CountUp, easeOut, Rise, Scene } from "../components/motion";
import { Sound } from "../components/sound";
import { body, display, italic, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fitFontSize, fonts, layout } from "../theme";
import { beats } from "../timeline";

type Achievement = YearInReviewProps["achievements"][number];

/** Seconds into the scene the first plate lands, and the longest they take. */
const LIST_FROM = beats(2);
const LIST_SPAN = beats(3);
const CONTENT_WIDTH = layout.width - layout.gutter * 2;
/**
 * Height the plates may fill: the frame's safe area less the lead line, the
 * headline and the space under it.
 */
const TABLE_HEIGHT =
  layout.height - layout.marginTop - layout.marginBottom - 300;
const MAX_COLUMNS = 6;
/** The biggest a plate gets, however few there are. */
const MAX_PLATE = 400;
const MIN_PLATE = 60;
/** A lone achievement gets a bigger plate, a headline name and its story. */
const SOLO_PLATE = 460;

/** When each plate is set down, in unlock order. */
function rowDelay(index: number, count: number): number {
  const stagger = count > 1 ? Math.min(beats(0.5), LIST_SPAN / (count - 1)) : 0;
  return LIST_FROM + index * stagger;
}

/** The name under a plate: its type size, and the room two lines take. */
const labelSize = (plate: number) =>
  Math.round(Math.max(28, Math.min(46, plate * 0.17)));
const labelHeight = (plate: number) => 16 + labelSize(plate) * 1.12 * 2;

export type PlateLayout = {
  readonly columns: number;
  readonly plate: number;
  readonly gap: number;
};

/**
 * How `count` plates are laid on the table: the column count that gives
 * the biggest plates with their names fitting underneath, leaning towards
 * a fuller last row so a lone plate isn't left over. Plates stay 90px or
 * more up to 30 achievements (there are fewer than that to unlock); past
 * that they shrink towards {@link MIN_PLATE} and may run off the table.
 */
export function plateLayout(count: number): PlateLayout {
  let best: PlateLayout & { score: number } = {
    columns: 1,
    plate: MIN_PLATE,
    gap: 24,
    score: 0,
  };
  for (let columns = 1; columns <= Math.min(MAX_COLUMNS, count); columns++) {
    const rows = Math.ceil(count / columns);
    const gap = columns <= 3 ? 36 : 24;
    const cell = (CONTENT_WIDTH - gap * (columns - 1)) / columns;
    let plate = Math.min(MAX_PLATE, Math.floor(cell) - 8);
    while (
      plate > MIN_PLATE &&
      rows * (plate + labelHeight(plate)) + (rows - 1) * gap > TABLE_HEIGHT
    ) {
      plate -= 2;
    }
    const lastRow = count - (rows - 1) * columns;
    const score = plate * (0.85 + 0.15 * (lastRow / columns));
    if (score > best.score) best = { columns, plate, gap, score };
  }
  return { columns: best.columns, plate: best.plate, gap: best.gap };
}

/**
 * One achievement served up: its emoji on a plate, set down from a little
 * height with a ring of light as it lands, and its name underneath.
 */
const Plate = ({
  achievement,
  size,
  delay,
  width,
  solo = false,
}: {
  readonly achievement: Achievement;
  readonly size: number;
  readonly delay: number;
  readonly width: number;
  /** The only plate on the table: its name goes big, with what it's for. */
  readonly solo?: boolean;
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const land = spring({
    frame,
    fps,
    delay: delay * fps,
    config: { damping: 12, stiffness: 190 },
  });
  // The ring leaves the rim as the plate touches down, and is gone in
  // under half a second.
  const ring = interpolate(
    frame,
    [(delay + 0.12) * fps, (delay + 0.55) * fps],
    [0, 1],
    { ...clamp, easing: easeOut },
  );
  const font = labelSize(size);

  return (
    <div
      style={{
        width,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
      }}
    >
      <div
        style={{
          position: "relative",
          width: size,
          height: size,
          opacity: interpolate(land, [0, 0.2], [0, 1], clamp),
          scale: `${interpolate(land, [0, 1], [1.5, 1])}`,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            border: `${Math.max(4, size * 0.03)}px solid ${colors.sun}`,
            opacity: ring > 0 ? 1 - ring : 0,
            scale: `${1 + ring * 0.4}`,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            backgroundColor: colors.cream,
            boxShadow: `0 ${size * 0.05}px ${size * 0.12}px rgba(6, 24, 15, 0.38)`,
          }}
        />
        {/* The well: a fine line inside the rim, as a plate has. */}
        <div
          style={{
            position: "absolute",
            inset: size * 0.11,
            borderRadius: "50%",
            backgroundColor: colors.paper,
            border: `${Math.max(1.5, size * 0.008)}px solid rgba(14, 42, 28, 0.14)`,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: size * 0.4,
            lineHeight: 1,
          }}
        >
          {achievement.icon}
        </div>
      </div>
      {solo ? (
        <>
          <Rise delay={delay + 0.12} distance={30} style={{ marginTop: 40 }}>
            <div style={{ ...display(84), textAlign: "center" }}>
              {achievement.name}
            </div>
          </Rise>
          <Rise delay={delay + 0.3} distance={30} style={{ marginTop: 20 }}>
            <div style={{ ...body, textAlign: "center", maxWidth: 720 }}>
              {achievement.description}
            </div>
          </Rise>
        </>
      ) : (
        <Rise delay={delay + 0.12} distance={20} style={{ marginTop: 16 }}>
          <div
            style={{
              fontFamily: fonts.body,
              fontWeight: 700,
              fontSize: font,
              lineHeight: 1.12,
              textAlign: "center",
              textWrap: "balance",
              // Room for two lines, so a row's plates stay level.
              minHeight: font * 1.12 * 2,
            }}
          >
            {achievement.name}
          </div>
        </Rise>
      )}
    </div>
  );
};

/**
 * Every achievement unlocked this year as a plate on the table, in the
 * order they were unlocked. Rows are centred, so a short last row sits in
 * the middle.
 */
const Table = ({ achievements }: { readonly achievements: Achievement[] }) => {
  const count = achievements.length;
  const { columns, plate, gap } = useMemo(() => plateLayout(count), [count]);
  const cell = (CONTENT_WIDTH - gap * (columns - 1)) / columns;

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap,
      }}
    >
      {achievements.map((achievement, i) => (
        <Plate
          key={achievement.name}
          achievement={achievement}
          size={count === 1 ? SOLO_PLATE : plate}
          width={cell}
          delay={rowDelay(i, count)}
          solo={count === 1}
        />
      ))}
    </div>
  );
};

/**
 * When the tings play: one per plate while they land at least a fifth of
 * a second apart, otherwise one per half beat while the table fills, so a
 * long run doesn't turn into a buzz.
 */
function tingTimes(count: number): number[] {
  const delays = Array.from({ length: count }, (_, i) => rowDelay(i, count));
  if (count < 2 || delays[1] - delays[0] >= 0.2) return delays;
  const last = delays[count - 1];
  const times: number[] = [];
  for (let t = LIST_FROM; t <= last + 1e-6; t += beats(0.5)) times.push(t);
  return times;
}

const CONFETTI = 90;
const CONFETTI_AT = 0.3;
const CONFETTI_COLORS = [
  colors.sun,
  colors.peach,
  colors.cream,
  colors.forest200,
];

/**
 * A burst of confetti thrown up from below the frame, falling and fluttering
 * under gravity. Seeded, so every render throws it the same way.
 */
const Confetti = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps - CONFETTI_AT;
  if (t < 0) return null;

  return (
    <>
      {Array.from({ length: CONFETTI }, (_, i) => {
        const seed = (k: string) => random(`confetti-${i}-${k}`);
        const fromLeft = seed("side") < 0.5;
        const x0 = fromLeft ? -40 : layout.width + 40;
        const y0 = layout.height * (0.55 + seed("y") * 0.2);
        const speed = 1100 + seed("speed") * 800;
        // Thrown up and in towards the middle, up to 40 degrees off vertical.
        const lean = (fromLeft ? 1 : -1) * (0.1 + seed("angle") * 0.6);
        const vx = Math.sin(lean) * speed;
        const vy = -Math.cos(lean) * speed;
        // Air drag slows the throw, gravity takes over, paper flutters.
        const drag = 1.6;
        const decay = (1 - Math.exp(-drag * t)) / drag;
        const x = x0 + vx * decay + Math.sin(t * 7 + i) * 30;
        const y = y0 + vy * decay + 1400 * t * t * 0.5;
        const w = 16 + seed("w") * 14;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: w,
              height: w * 0.45,
              borderRadius: 3,
              backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              rotate: `${t * (200 + seed("spin") * 400) * (i % 2 ? 1 : -1)}deg`,
              // Tumbling: the strip turns edge-on and back.
              scale: `1 ${Math.cos(t * (6 + seed("tumble") * 8))}`,
            }}
          />
        );
      })}
    </>
  );
};

export const Achievements = ({ achievements }: YearInReviewProps) => {
  const count = achievements.length;
  const word = count === 1 ? "achievement" : "achievements";
  const headline = `${count} ${word}`;

  return (
    <Scene
      id="achievements"
      backdrop={<Confetti />}
      // Centred, so a few plates sit in the middle rather than up top.
      style={{ justifyContent: "center" }}
    >
      <Sound name="confetti" at={CONFETTI_AT} volume={0.4} />
      {tingTimes(count).map((at) => (
        <Sound key={at} name="medal" at={at + 0.3} volume={0.18} />
      ))}
      <Rise delay={0}>
        <div style={lead}>Ka pai! This year you unlocked</div>
      </Rise>
      <Rise delay={0.2} distance={80} style={{ marginTop: 12 }}>
        <div
          style={{
            ...display(fitFontSize(headline, 200, undefined, 0.58)),
            color: colors.sun,
          }}
        >
          <CountUp value={count} delay={0.2} duration={0.7} />{" "}
          <span style={italic}>{word}</span>
        </div>
      </Rise>
      <div style={{ marginTop: 64 }}>
        <Table achievements={achievements} />
      </div>
    </Scene>
  );
};
