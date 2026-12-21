"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Player, type PlayerRef, type RenderPoster } from "@remotion/player";
import { YearInReview } from "@/remotion/year-in-review/YearInReview";
import type { YearInReviewProps } from "@/remotion/year-in-review/schema";
import { FPS, getDurationInFrames } from "@/remotion/year-in-review/timeline";
import { colors, layout } from "@/remotion/year-in-review/theme";
import { reportServedEvent } from "./report-served-event";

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
 * Taps this close together count as one, so a double tap plays or pauses
 * once instead of doing both. iPhone reports each tap of a double tap as a
 * click of its own, so the click count can't tell them apart.
 */
const DOUBLE_TAP_MS = 300;

/**
 * Whether the browser can put the player in fullscreen itself. iPhone can't
 * (only a real <video> goes fullscreen there), nor can a web view that
 * doesn't allow it, such as the mobile app's.
 *
 * Two things hang off this. The player's own fullscreen button only shows
 * with the Fullscreen API, so without it the player gets one that fills the
 * page instead. And the player's own click-to-play only works with it: it
 * then acts when the finger lifts, but without it acts on `pointerdown`,
 * which browsers don't count as a user gesture for touch. The sound is
 * refused, and the video waits on its sound for good, stuck on the empty
 * first frame.
 */
function hasFullscreenApi(): boolean {
  const doc = document as Document & { webkitFullscreenEnabled?: boolean };
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

/**
 * Tells the mobile app, when this page is in its web view, that the video
 * fills the page, so the app can clear its header and share bar out of the
 * way. Keep the message in step with `mobile/app/year-in-review.tsx`.
 */
function tellApp(expanded: boolean) {
  const app = (
    window as Window & {
      ReactNativeWebView?: { postMessage: (message: string) => void };
    }
  ).ReactNativeWebView;
  app?.postMessage(JSON.stringify({ type: "served-fullscreen", expanded }));
}

/**
 * Fullscreen without the Fullscreen API: the player is fixed over the whole
 * page, and Escape leaves. The page behind is held still by pinning the body
 * where it is. Hiding the root's overflow is not enough: iOS Safari scrolls
 * the page under a fixed layer all the same, and its touch moves can't be
 * cancelled. A pinned body leaves nothing to scroll.
 */
function usePageFullscreen() {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const { body } = document;
    const scrollY = window.scrollY;
    const { position, top, width } = body.style;
    body.style.position = "fixed";
    body.style.top = `${-scrollY}px`;
    body.style.width = "100%";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    tellApp(true);
    return () => {
      body.style.position = position;
      body.style.top = top;
      body.style.width = width;
      window.scrollTo({ top: scrollY, behavior: "instant" });
      window.removeEventListener("keydown", onKeyDown);
      tellApp(false);
    };
  }, [expanded]);

  const toggle = useCallback(() => setExpanded((value) => !value), []);
  return { expanded, toggle };
}

/**
 * The player's own fullscreen icon, redrawn: four corners that point out to
 * expand and in to shrink, so the button looks the same on every device.
 */
function FullscreenIcon({ expanded }: { readonly expanded: boolean }) {
  const size = 32;
  const stroke = 6;
  // Each corner is an L drawn through three points: `out` and `inset` are the
  // two ends, `middle` the elbow. To expand, the elbow sits in the corner of
  // the box; to shrink, it moves inwards and the ends reach the box's edge.
  const out = expanded ? 0 : stroke / 2;
  const middle = expanded ? stroke * 1.6 : stroke / 2;
  const inset = expanded ? stroke * 1.6 : stroke * 2;
  const corner = (x: (n: number) => number, y: (n: number) => number) =>
    `M ${x(out)} ${y(inset)} L ${x(middle)} ${y(middle)} L ${x(inset)} ${y(out)}`;
  const near = (n: number) => n;
  const far = (n: number) => size - n;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={16} height={16} aria-hidden>
      {[corner(near, near), corner(far, near), corner(near, far), corner(far, far)].map(
        (d) => (
          <path key={d} d={d} stroke="#fff" strokeWidth={stroke} fill="none" />
        )
      )}
    </svg>
  );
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
  eventToken = null,
}: {
  readonly data: YearInReviewProps;
  /** Reports plays and finishes; see reportServedEvent. */
  readonly eventToken?: string | null;
}) {
  const playerRef = useRef<PlayerRef>(null);
  const started = useRef(false);
  const lastTap = useRef(-Infinity);
  const [nativeFullscreen] = useState(hasFullscreenApi);
  const { expanded, toggle: toggleExpanded } = usePageFullscreen();

  // Without the Fullscreen API the player's own click-to-play can't start the
  // sound, so it is turned off and taps toggle here instead, on `click`,
  // which always counts as a user gesture.
  const onTap = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target as Element).closest(TAP_TARGETS)) return;
    const sinceLastTap = event.timeStamp - lastTap.current;
    lastTap.current = event.timeStamp;
    if (sinceLastTap < DOUBLE_TAP_MS) return;
    playerRef.current?.toggle(event);
  }, []);

  // A watch from the top counts once, however often it's paused on the way.
  const onPlay = useCallback(() => {
    if (started.current) return;
    started.current = true;
    playerRef.current?.seekTo(0);
    reportServedEvent(eventToken, "PLAYED");
  }, [eventToken]);

  // Back to the waiting frame at the end, ready to play from the top again.
  const onEnded = useCallback(() => {
    started.current = false;
    playerRef.current?.seekTo(POSTER_FRAME);
    reportServedEvent(eventToken, "FINISHED");
  }, [eventToken]);

  useEffect(() => {
    const player = playerRef.current;
    player?.addEventListener("play", onPlay);
    player?.addEventListener("ended", onEnded);
    return () => {
      player?.removeEventListener("play", onPlay);
      player?.removeEventListener("ended", onEnded);
    };
  }, [onPlay, onEnded]);

  // Sits where the player's own fullscreen button would, at the end of the
  // control bar. The hit area reaches past the 16px icon to a thumb's width.
  const renderPageFullscreenButton = useCallback(
    () => (
      <button
        type="button"
        aria-label={expanded ? "Exit full screen" : "Full screen"}
        title={expanded ? "Exit full screen" : "Full screen"}
        onClick={toggleExpanded}
        className="relative inline-flex h-[37px] cursor-pointer appearance-none items-center rounded-sm border-0 bg-transparent p-0 outline-offset-4 before:absolute before:-inset-x-3.5 before:-inset-y-1 before:content-[''] focus-visible:outline-2 focus-visible:outline-white"
      >
        <FullscreenIcon expanded={expanded} />
      </button>
    ),
    [expanded, toggleExpanded]
  );

  return (
    <div className="h-full w-full">
      {/*
        The black behind the video is its own element, there only while the
        video fills the page. Safari colours the strip behind its toolbar from
        a fixed element that touches the screen edge, and keeps that colour
        for as long as the element lives, fixed or not: one black layer
        around the player leaves a black bar over the page after leaving. So
        the player, which stays mounted, keeps clear of the top and bottom
        edges, and the layer that does touch them goes away on exit.
      */}
      {expanded ? (
        <div aria-hidden className="fixed inset-0 z-100 bg-black" />
      ) : null}
      <div
        className={
          expanded
            ? "fixed inset-x-0 inset-y-3 z-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            : "h-full w-full"
        }
        onClick={nativeFullscreen ? undefined : onTap}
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
          clickToPlay={nativeFullscreen}
          overrideInternalClassName={CANVAS_CLASS}
          doubleClickToFullscreen
          allowFullscreen
          renderCustomControls={
            nativeFullscreen ? undefined : renderPageFullscreenButton
          }
          spaceKeyToPlayOrPause
          // On phones the player plays audio through a pool of <audio> tags
          // unlocked on the first tap; the badges scene can stack the music,
          // confetti, five medal tings and a whip at once.
          numberOfSharedAudioTags={16}
          acknowledgeRemotionLicense
          style={{ width: "100%", height: "100%" }}
        />
      </div>
    </div>
  );
}
