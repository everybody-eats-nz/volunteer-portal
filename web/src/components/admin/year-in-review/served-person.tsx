"use client";

import useSWR from "swr";
import { Card, CardContent } from "@/components/ui/card";
import { YearInReviewPlayerFrame } from "@/components/year-in-review/year-in-review-player-frame";
import { YearInReviewSharePanel } from "@/components/year-in-review/year-in-review-share-panel";
import type { ServerVideo } from "@/components/year-in-review/use-server-video";
import { TwinRanking } from "@/components/admin/year-in-review/twin-ranking";
import { formatInNZT } from "@/lib/timezone";
import type { VideoState } from "@/lib/year-in-review-batch";
import type { YearInReviewProps } from "@/remotion/year-in-review/schema";
import { STATE_META, VideoStateBadge } from "./video-state";

/**
 * One person's video for an admin: the player, the MP4 (download it or make
 * it again), and the ranking behind their twin.
 */
export function ServedPerson({
  userId,
  year,
  name,
  state: initialState,
  renderedAt,
  error,
  data,
}: {
  readonly userId: string;
  readonly year: number;
  readonly name: string;
  readonly state: VideoState;
  readonly renderedAt: string | null;
  readonly error: string | null;
  /** Null when they have no completed shifts that year. */
  readonly data: YearInReviewProps | null;
}) {
  // The share panel polls this same address while the video renders, so the
  // badge follows along without a request of its own.
  const { data: video } = useSWR<ServerVideo>(
    data ? `/api/year-in-review/video?userId=${userId}&year=${year}` : null,
  );
  // The server knows "out of date"; the poll only knows the stages of making.
  const state: VideoState =
    !video || video.status === "NONE" || video.status === "READY"
      ? video?.status === "READY" && initialState !== "OUTDATED"
        ? "READY"
        : initialState
      : video.status;

  if (!data) {
    return (
      <Card data-testid="year-in-review-preview">
        <CardContent>
          <p
            className="text-sm text-muted-foreground"
            data-testid="year-in-review-preview-empty"
          >
            {name} has no completed shifts in {year}, so there&apos;s no video.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card data-testid="year-in-review-preview">
      <CardContent className="space-y-8">
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <YearInReviewPlayerFrame
            data={data}
            className="mx-auto max-w-[340px] lg:mx-0"
          />
          <div className="space-y-5">
            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground"
              data-testid="year-in-review-person-status"
            >
              <VideoStateBadge
                state={state}
                progress={
                  video?.status === "RENDERING" ? video.progress : undefined
                }
              />
              <span>
                {state === "FAILED" && error
                  ? error
                  : (state === "READY" || state === "OUTDATED") && renderedAt
                    ? `${STATE_META[state].hint}. Made ${formatInNZT(renderedAt, "d MMM yyyy 'at' h:mm a")}.`
                    : `${STATE_META[state].hint}.`}
              </span>
            </div>
            <YearInReviewSharePanel
              year={year}
              userId={userId}
              heading={`${name}'s ${year}`}
              canRegenerate
            />
          </div>
        </div>

        <TwinRanking userId={userId} year={year} name={name} />
      </CardContent>
    </Card>
  );
}
