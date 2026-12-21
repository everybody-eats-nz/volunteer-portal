import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { Avatar } from "../components/avatar";
import {
  clamp,
  Pop,
  Rise,
  Scene,
  useSquash,
  Words,
} from "../components/motion";
import { Sound } from "../components/sound";
import { display, lead } from "../components/type";
import type { YearInReviewProps } from "../schema";
import { colors, fonts, formatNumber, layout } from "../theme";
import { beats } from "../timeline";

const MAX_AVATAR = 170;
const AVATAR_GAP = 28;
const CONTENT_WIDTH = layout.width - layout.gutter * 2;

/** The count climbs from here and lands, squashing, on beat three. */
const COUNT_START = 0.15;
const COUNT_END = beats(3);
/** The new friends pop in once the count has landed. */
const FACES_FROM = COUNT_END + 0.3;

/** Climbs fast then eases in, squashing into place as it lands. */
const CrowdCount = ({ value }: { readonly value: number }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seconds = frame / fps;
  const shown = interpolate(seconds, [COUNT_START, COUNT_END], [0, 1], clamp);
  const current = Math.round(value * shown * shown);
  const squash = useSquash(COUNT_END, 0.16);

  return (
    <div
      style={{
        ...display(value >= 1000 ? 340 : value >= 100 ? 420 : 500),
        color: colors.sun,
        marginTop: 20,
        fontVariantNumeric: "tabular-nums",
        scale: `1 ${squash}`,
        transformOrigin: "left bottom",
      }}
    >
      {formatNumber(Math.min(value, Math.max(value > 0 ? 1 : 0, current)))}
    </div>
  );
};

/**
 * The friends they made this year, face by face in the order they were
 * made, with a bubble for any more (or private) ones.
 */
const NewFriends = ({ crew }: { readonly crew: YearInReviewProps["crew"] }) => {
  const faces = crew.newFriendFaces;
  const more = crew.newFriends - faces.length;
  if (faces.length === 0) return null;
  const slots = faces.length + (more > 0 ? 1 : 0);
  const size = Math.min(
    MAX_AVATAR,
    Math.floor((CONTENT_WIDTH - AVATAR_GAP * (slots - 1)) / slots),
  );
  const label = (text: string) => (
    <div
      style={{
        fontFamily: fonts.body,
        fontWeight: 700,
        // Never under 32px: about 11pt on a phone.
        fontSize: Math.max(32, Math.round(size * 0.26)),
        marginTop: 14,
        width: size,
        textAlign: "center",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        // The liquid's bright colour drifts behind the names.
        textShadow: "0 1px 8px rgba(11, 43, 24, 0.8)",
      }}
    >
      {text}
    </div>
  );

  return (
    <div style={{ display: "flex", gap: AVATAR_GAP }}>
      {faces.map((friend, i) => (
        <Pop key={`${friend.name}-${i}`} delay={FACES_FROM + i * 0.12}>
          <Avatar name={friend.name} photoUrl={friend.photoUrl} size={size} />
          {label(friend.name)}
        </Pop>
      ))}
      {more > 0 && (
        <Pop delay={FACES_FROM + faces.length * 0.12}>
          <div
            style={{
              width: size,
              height: size,
              borderRadius: "50%",
              border: `${Math.round(size * 0.042)}px solid ${colors.forest200}`,
              color: colors.cream,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              ...display(Math.round(size * 0.36)),
            }}
          >
            +{formatNumber(more)}
          </div>
          {label("more")}
        </Pop>
      )}
    </div>
  );
};

/**
 * Everyone they volunteered alongside, and the friends they made this year.
 * Their regular crew has a scene of its own (`Regulars.tsx`).
 */
export const Crew = ({ crew }: YearInReviewProps) => {
  const others = crew.alongside === 1 ? "volunteer" : "volunteers";

  return (
    <Scene id="crew">
      <Sound name="bloom" at={COUNT_START} volume={0.3} />
      <Words
        text="You cooked, served and scrubbed alongside"
        delay={0.05}
        stagger={0.04}
        style={lead}
      />
      <CrowdCount value={crew.alongside} />
      <Words
        text={["other", { italic: others }]}
        delay={0.3}
        style={{ ...display(130), marginTop: -16 }}
      />
      {crew.newFriends > 0 && (
        <Rise delay={COUNT_END - 0.3} distance={30} style={{ marginTop: 40 }}>
          <div style={lead}>
            and made{" "}
            <span
              style={{
                color: colors.sun,
                fontWeight: 700,
                whiteSpace: "nowrap",
              }}
            >
              {formatNumber(crew.newFriends)} new{" "}
              {crew.newFriends === 1 ? "friend" : "friends"}
            </span>
          </div>
        </Rise>
      )}
      <div style={{ marginTop: 48 }}>
        <NewFriends crew={crew} />
      </div>
    </Scene>
  );
};
