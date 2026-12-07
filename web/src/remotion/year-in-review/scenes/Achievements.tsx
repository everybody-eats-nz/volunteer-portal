import { random, useCurrentFrame, useVideoConfig } from "remotion";
import { CountUp, Rise, Scene } from "../components/motion";
import { Sound } from "../components/sound";
import { display, italic, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fitFontSize, fonts, layout } from "../theme";
import { beats } from "../timeline";

type Achievement = YearInReviewProps["achievements"][number];

/** Seconds into the scene the list starts, and the longest it takes to fill. */
const LIST_FROM = beats(2);
const LIST_SPAN = beats(3);
/** Lists this long or longer split into two columns. */
const TWO_COLUMNS_FROM = 8;
const COLUMN_GAP = 40;
const CONTENT_WIDTH = layout.width - layout.gutter * 2;
/**
 * Height the list may fill: the frame's safe area less the lead line, the
 * headline and the space under it.
 */
const LIST_HEIGHT =
  layout.height - layout.marginTop - layout.marginBottom - 300;

/** When each row of the list rises in, in unlock order. */
function rowDelay(index: number, count: number): number {
  const stagger = count > 1 ? Math.min(beats(0.5), LIST_SPAN / (count - 1)) : 0;
  return LIST_FROM + index * stagger;
}

/**
 * Every achievement unlocked this year, in the order they were unlocked:
 * one column for a short list, two from {@link TWO_COLUMNS_FROM}, with the
 * type sized so the longest name fits its column on one line.
 */
const List = ({ achievements }: { readonly achievements: Achievement[] }) => {
  const count = achievements.length;
  const columns = count >= TWO_COLUMNS_FROM ? 2 : 1;
  const columnWidth = (CONTENT_WIDTH - COLUMN_GAP * (columns - 1)) / columns;
  const longest = Math.max(...achievements.map((a) => a.name.length));
  // The icon takes about 1.6 font sizes of the row, the name the rest.
  const fontSize = Math.min(
    columns === 1 ? 84 : 40,
    Math.floor(columnWidth / (longest * 0.55 + 1.6)),
  );
  const rows = Math.ceil(count / columns);
  // Rows spread to fill the frame's middle, up to a generous gap.
  const rowHeight = fontSize * 1.2;
  const rowGap =
    rows > 1
      ? Math.min(fontSize * 1.4, (LIST_HEIGHT - rows * rowHeight) / (rows - 1))
      : 0;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, 1fr)`,
        gridTemplateRows: `repeat(${rows}, auto)`,
        // Down the first column, then the second, so it reads in order.
        gridAutoFlow: "column",
        columnGap: COLUMN_GAP,
        rowGap,
      }}
    >
      {achievements.map((achievement, i) => (
        <Rise
          key={achievement.name}
          delay={rowDelay(i, count)}
          distance={36}
          style={{ display: "flex", alignItems: "center", gap: fontSize * 0.4 }}
        >
          <div
            style={{
              fontSize: fontSize * 1.2,
              lineHeight: 1,
              width: fontSize * 1.2,
              textAlign: "center",
              flexShrink: 0,
            }}
          >
            {achievement.icon}
          </div>
          <div
            style={{
              fontFamily: fonts.body,
              fontWeight: 600,
              fontSize,
              lineHeight: 1.15,
              whiteSpace: "nowrap",
            }}
          >
            {achievement.name}
          </div>
        </Rise>
      ))}
    </div>
  );
};

/**
 * When the tings play: one per row while rows arrive at least a fifth of
 * a second apart, otherwise one per half beat while the list fills, so a
 * long list doesn't turn into a buzz.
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
      // Centred, so a short list sits in the middle rather than up top.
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
        <List achievements={achievements} />
      </div>
    </Scene>
  );
};
