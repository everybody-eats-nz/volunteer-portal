"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Player, type PlayerRef, type RenderPoster } from "@remotion/player";
import { YearInReview } from "@/remotion/year-in-review/YearInReview";
import type { YearInReviewProps } from "@/remotion/year-in-review/schema";
import { FPS, getDurationInFrames } from "@/remotion/year-in-review/timeline";
import { colors, layout } from "@/remotion/year-in-review/theme";

/**
 * The intro opens on an empty frame, so the player waits on the intro once
 * it has settled (name and year on the plate) and jumps back to the start
 * on first play.
 */
const POSTER_FRAME = Math.round(2.5 * FPS);

/** The play button over the waiting frame. */
const POSTER_BUTTON = 72;

/** The player's canvas, named so a tap on the video can be told from one on the controls. */
const CANVAS_CLASS = "served-canvas";

/** A tap on the video or on the waiting frame plays or pauses; the controls look after themselves. */
const TAP_TARGETS = `.${CANVAS_CLASS}, [data-served-poster]`;

/**
 * Whether the player's own click-to-play starts the video on a touch screen.
 *
 * With the Fullscreen API it acts when the finger lifts. Without it (iPhone,
 * and web views that don't allow fullscreen) it acts on `pointerdown`, which
 * browsers don't count as a user gesture for touch: the sound is refused, and
 * the video waits on its sound for good, stuck on the empty first frame.
 */
function playerStartsOnTap(): boolean {
  const doc = document as Document & { webkitFullscreenEnabled?: boolean };
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

/** The waiting frame dimmed under a play button in the middle. */
const renderPoster: RenderPoster = function Poster() {
  const size = POSTER_BUTTON;
  return (
    <div
      data-served-poster
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: "rgba(14, 42, 28, 0.35)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          backgroundColor: colors.sun,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "0 12px 32px rgba(0, 0, 0, 0.3)",
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width={size * 0.42}
          height={size * 0.42}
          aria-hidden
          style={{ marginLeft: size * 0.06 }}
        >
          <path d="M6 4.5v15l13-7.5z" fill={colors.forest700} />
        </svg>
      </div>
    </div>
  );
};

/**
 * The "Everybody Eats, Served" video, played live from the same composition the
 * download renders. Loaded with `next/dynamic` (no SSR) by
 * {@link YearInReviewPlayerFrame}, so Remotion stays out of the server bundle.
 */
export default function YearInReviewPlayer({
  data,
}: {
  readonly data: YearInReviewProps;
}) {
  const playerRef = useRef<PlayerRef>(null);
  const started = useRef(false);
  const [playerHandlesTaps] = useState(playerStartsOnTap);

  // Where the player's own click-to-play can't start the sound, it is turned
  // off and taps toggle here instead, on `click`, which always counts as a
  // user gesture.
  const onTap = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target as Element).closest(TAP_TARGETS)) return;
    playerRef.current?.toggle(event);
  }, []);

  const onPlay = useCallback(() => {
    if (started.current) return;
    started.current = true;
    playerRef.current?.seekTo(0);
  }, []);

  // Back to the waiting frame at the end, ready to play from the top again.
  const onEnded = useCallback(() => {
    started.current = false;
    playerRef.current?.seekTo(POSTER_FRAME);
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    player?.addEventListener("play", onPlay);
    player?.addEventListener("ended", onEnded);
    return () => {
      player?.removeEventListener("play", onPlay);
      player?.removeEventListener("ended", onEnded);
    };
  }, [onPlay, onEnded]);

  return (
    <div
      className="h-full w-full"
      onClick={playerHandlesTaps ? undefined : onTap}
    >
      <Player
        ref={playerRef}
        component={YearInReview}
        inputProps={data}
        durationInFrames={getDurationInFrames(data)}
        fps={FPS}
        compositionWidth={layout.width}
        compositionHeight={layout.height}
        initialFrame={POSTER_FRAME}
        renderPoster={renderPoster}
        showPosterWhenUnplayed
        controls
        clickToPlay={playerHandlesTaps}
        overrideInternalClassName={CANVAS_CLASS}
        doubleClickToFullscreen
        allowFullscreen
        spaceKeyToPlayOrPause
        // On phones the player plays audio through a pool of <audio> tags
        // unlocked on the first tap; the badges scene can stack the music,
        // confetti, five medal tings and a whip at once.
        numberOfSharedAudioTags={16}
        acknowledgeRemotionLicense
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
