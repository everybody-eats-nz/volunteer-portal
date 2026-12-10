"use client";

import { useId, useState } from "react";
import { Loader2, Pause, Play, Square, Video } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { SectionHeading } from "@/components/admin/section-heading";
import { StatusBadge } from "@/components/admin/status-badge";
import { describeError, fetchJson } from "@/lib/swr";
import { formatInNZT } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import {
  BATCH_SCOPES,
  countWithShifts,
  describeBytes,
  describeDuration,
  MAX_MIN_SHIFTS,
  RENDER_PACES,
  TYPICAL_VIDEO_BYTES,
  type BatchScope,
  type RenderPace,
} from "@/lib/year-in-review-batch";
import type {
  BatchView,
  ServedOverview,
} from "@/lib/year-in-review-admin.server";
import { count, plural, SCOPE_META } from "./video-state";

const SIZE_PRESETS = [10, 25, 50, 100];

/** Who a batch was for, such as "people without a video, with 5+ shifts". */
const batchPhrase = (batch: Pick<BatchView, "scope" | "minShifts">) =>
  batch.minShifts > 1
    ? `${SCOPE_META[batch.scope].phrase}, with ${batch.minShifts}+ shifts`
    : SCOPE_META[batch.scope].phrase;

const PACE_LABEL: Record<RenderPace, string> = {
  gentle: "Gentle",
  steady: "Steady",
  fast: "Fast",
};

const PACE_NOTE: Record<RenderPace, string> = {
  gentle: "Slowest, and leaves the most room for the site.",
  steady: "The usual pace.",
  fast: "For quiet hours, when the site isn't busy.",
};

/** What the chosen pace means on this server, in cores. */
function paceHint({ pace, paceCores, cores, coresLimited }: ServedOverview) {
  if (cores === 1) {
    return "The server has one core, so every pace shares it. Videos give way to the site.";
  }
  if (!coresLimited) {
    return `This machine can't hold a video to some of its ${cores} cores, so the pace changes little here. Videos still give way to the site.`;
  }
  const used = paceCores[pace];
  return `Each video renders on ${used} of the server's ${cores} cores. ${PACE_NOTE[pace]} A change applies from the next video, and videos people ask for always render at the fast pace.`;
}

/** What one video weighs, going by the ones measured so far. */
const bytesPerVideo = ({ storage }: ServedOverview) =>
  storage.measured > 0 ? storage.bytes / storage.measured : TYPICAL_VIDEO_BYTES;

const startedAt = (iso: string) => formatInNZT(iso, "d MMM 'at' h:mm a");

/**
 * Making videos ahead of time. With no batch under way it's where one is
 * started (who, and how many); with one under way it follows it and can
 * pause or stop it. The pace and what's rendering now show either way.
 */
export function RenderingPanel({
  overview,
  onChange,
}: {
  readonly overview: ServedOverview;
  /** Re-reads the overview after something here changed it. */
  readonly onChange: (optimistic?: Partial<ServedOverview>) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (
    name: string,
    request: () => Promise<unknown>,
    {
      done,
      failed,
      optimistic,
    }: {
      done?: string;
      failed: string;
      optimistic?: Partial<ServedOverview>;
    },
  ) => {
    setBusy(name);
    try {
      await request();
      if (done) toast.success(done);
      await onChange(optimistic);
    } catch (error) {
      toast.error(describeError(error, failed));
      await onChange();
    } finally {
      setBusy(null);
    }
  };

  const setRender = (body: { paused?: boolean; pace?: RenderPace }) =>
    fetchJson("/api/admin/year-in-review/render", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const { batch, paused, pace } = overview;

  return (
    <Card data-testid="year-in-review-rendering">
      <CardContent className="space-y-6">
        <div className="max-w-2xl space-y-2">
          <SectionHeading>Making the videos</SectionHeading>
          <p className="text-sm text-muted-foreground">
            A video is made when its owner first opens it, which keeps them
            waiting a few minutes. A batch makes them ahead of time, one after
            another, so they&apos;re ready on the day.
          </p>
        </div>

        <NowRendering overview={overview} />

        {batch ? (
          <BatchMonitor
            batch={batch}
            paused={paused}
            secondsPerVideo={overview.secondsPerVideo}
            busy={busy}
            onPause={(next) =>
              act("pause", () => setRender({ paused: next }), {
                done: next ? "Batch paused" : "Batch resumed",
                failed: "Couldn't change that. Try again.",
                optimistic: { paused: next },
              })
            }
            onStop={() =>
              act(
                "stop",
                () =>
                  fetchJson("/api/admin/year-in-review/batch", {
                    method: "DELETE",
                  }),
                {
                  done: "Batch stopped",
                  failed: "Couldn't stop the batch. Try again.",
                },
              )
            }
          />
        ) : (
          <BatchComposer
            overview={overview}
            busy={busy === "start"}
            onStart={(scope, size, minShifts) =>
              act(
                "start",
                () =>
                  fetchJson("/api/admin/year-in-review/batch", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      year: overview.year,
                      scope,
                      size,
                      minShifts,
                    }),
                  }),
                {
                  done: `Batch started: ${plural(size, "video", "videos")}`,
                  failed: "Couldn't start the batch. Try again.",
                },
              )
            }
          />
        )}

        <div className="grid gap-6 border-t pt-6 lg:grid-cols-2">
          <div className="space-y-6">
            <PaceControl
              pace={pace}
              hint={paceHint(overview)}
              disabled={busy === "pace"}
              onChange={(next) =>
                act("pace", () => setRender({ pace: next }), {
                  failed: "Couldn't change the pace. Try again.",
                  optimistic: { pace: next },
                })
              }
            />
            <StorageNote overview={overview} />
          </div>
          <RecentBatches batches={overview.recentBatches} />
        </div>
      </CardContent>
    </Card>
  );
}

/** One line on what the renderer is doing this minute. */
function NowRendering({ overview }: { readonly overview: ServedOverview }) {
  const { rendering, waiting, paused, batch } = overview;
  const queued = waiting.requested + waiting.batch;

  return (
    <div
      aria-live="polite"
      data-testid="year-in-review-now"
      className="rounded-xl border bg-muted/40 px-4 py-3"
    >
      {rendering ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <span className="flex min-w-0 items-center gap-2 font-medium">
              <Loader2
                className="size-4 shrink-0 motion-safe:animate-spin"
                aria-hidden
              />
              <span className="truncate">
                Making {rendering.name}&apos;s {rendering.year} video
              </span>
              <StatusBadge tone={rendering.bulk ? "neutral" : "waitlisted"}>
                {rendering.bulk ? "Batch" : "Asked for"}
              </StatusBadge>
            </span>
            <span className="tabular-nums text-muted-foreground">
              {rendering.progress}%
            </span>
          </div>
          <Progress
            value={rendering.progress}
            aria-label={`${rendering.name}'s video`}
            className="h-1.5"
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {paused && (batch || waiting.batch > 0)
            ? "The batch is paused. Videos people ask for are still made."
            : "Nothing is being made right now."}
        </p>
      )}
      {queued > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          {plural(queued, "video is", "videos are")} waiting
          {waiting.requested > 0 && waiting.batch > 0
            ? `: ${count(waiting.requested)} asked for, ${count(waiting.batch)} from a batch.`
            : waiting.requested > 0
              ? ", asked for by their owners."
              : " from a batch."}
        </p>
      )}
    </div>
  );
}

function BatchComposer({
  overview,
  busy,
  onStart,
}: {
  readonly overview: ServedOverview;
  readonly busy: boolean;
  readonly onStart: (
    scope: BatchScope,
    size: number,
    minShifts: number,
  ) => void;
}) {
  const id = useId();
  const { scopeShifts, secondsPerVideo } = overview;
  // Kept as typed, so the field can be cleared on the way to a new number.
  const [minShiftsInput, setMinShiftsInput] = useState("1");
  const typed = Number(minShiftsInput);
  const minShifts =
    Number.isInteger(typed) && typed >= 1 ? Math.min(typed, MAX_MIN_SHIFTS) : 1;
  const scopeCounts = Object.fromEntries(
    BATCH_SCOPES.map((scope) => [
      scope,
      countWithShifts(scopeShifts[scope], minShifts),
    ]),
  ) as Record<BatchScope, number>;
  // A kind with no one in it at all can't be picked. One the shift cut-off
  // empties stays picked, so raising the number never switches it for you.
  const hasAnyone = (scope: BatchScope) => scopeShifts[scope].length > 0;
  const firstAvailable = BATCH_SCOPES.find(hasAnyone) ?? "MISSING";
  const [chosenScope, setChosenScope] = useState<BatchScope | null>(null);
  // Fall back if the chosen kind runs dry while the page is open.
  const scope =
    chosenScope && hasAnyone(chosenScope) ? chosenScope : firstAvailable;
  const available = scopeCounts[scope];

  const presets = SIZE_PRESETS.filter((preset) => preset < available);
  const [chosenSize, setChosenSize] = useState<number | "all">(25);
  // A preset that no longer fits (fewer people left than it asks for) means
  // everyone who's left.
  const size =
    chosenSize !== "all" && presets.includes(chosenSize)
      ? chosenSize
      : available;

  if (overview.people === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        There&apos;s no one to make a {overview.year} video for yet. Videos are
        for people with a completed shift that year.
      </p>
    );
  }

  return (
    <form
      data-testid="year-in-review-batch"
      className="grid gap-6 lg:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (available > 0) onStart(scope, size, minShifts);
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Make videos for</legend>
        {BATCH_SCOPES.map((option) => {
          const optionCount = scopeCounts[option];
          const disabled = !hasAnyone(option);
          return (
            <label
              key={option}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary-light has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/70",
                disabled
                  ? "cursor-not-allowed opacity-60"
                  : "hover:border-primary/40",
              )}
            >
              <input
                type="radio"
                name={`${id}-scope`}
                value={option}
                checked={scope === option}
                disabled={disabled}
                onChange={() => setChosenScope(option)}
                data-testid={`year-in-review-batch-scope-${option.toLowerCase()}`}
                className="mt-1 size-4 shrink-0 accent-forest-500"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3 text-sm font-medium">
                  {SCOPE_META[option].label}
                  <span className="tabular-nums text-muted-foreground">
                    {count(optionCount)}
                  </span>
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {SCOPE_META[option].hint}
                </span>
              </span>
            </label>
          );
        })}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-3">
          <Label htmlFor={`${id}-min-shifts`} className="font-normal">
            Only people with at least
          </Label>
          <Input
            id={`${id}-min-shifts`}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_MIN_SHIFTS}
            step={1}
            value={minShiftsInput}
            onChange={(event) => setMinShiftsInput(event.target.value)}
            onBlur={() => setMinShiftsInput(String(minShifts))}
            aria-describedby={`${id}-min-shifts-hint`}
            data-testid="year-in-review-batch-min-shifts"
            className="h-9 w-20 tabular-nums"
          />
          <span className="text-sm">
            {minShifts === 1 ? "shift" : "shifts"} in {overview.year}
          </span>
          <p
            id={`${id}-min-shifts-hint`}
            className="w-full text-sm text-muted-foreground"
          >
            {minShifts === 1
              ? "Everyone with a video did at least 1. Raise it to make the regulars' videos first, or only theirs."
              : `The counts above only include people with ${minShifts} or more shifts.`}
          </p>
        </div>
      </fieldset>

      <div className="flex flex-col gap-4">
        <fieldset disabled={available === 0}>
          <legend className="mb-2 text-sm font-medium">
            How many in this batch
          </legend>
          <div className="flex flex-wrap gap-2">
            {[...presets, "all" as const].map((option) => {
              const value = option === "all" ? available : option;
              return (
                <label
                  key={option}
                  className="cursor-pointer rounded-full border px-4 py-1.5 text-sm font-medium tabular-nums transition-colors hover:border-primary/40 has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/70 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
                >
                  <input
                    type="radio"
                    name={`${id}-size`}
                    className="sr-only"
                    checked={size === value}
                    onChange={() => setChosenSize(option)}
                    data-testid={`year-in-review-batch-size-${option}`}
                  />
                  {option === "all" ? `All ${count(available)}` : option}
                </label>
              );
            })}
          </div>
        </fieldset>

        <p className="text-sm text-muted-foreground">
          {available === 0
            ? minShifts > 1 && scopeShifts[scope].length > 0
              ? `No one left here did ${minShifts} or more shifts. Lower the number to include more people.`
              : "Every video is made and up to date. There's nothing for a batch to do."
            : `${
                secondsPerVideo
                  ? `${plural(size, "video takes", "videos take")} ${describeDuration(size * secondsPerVideo)}, going by recent ones,`
                  : `Each video takes a few minutes, and ${plural(size, "video takes", "videos take")}`
              } about ${describeBytes(size * bytesPerVideo(overview))} of storage. It starts with the people who did the most shifts, and a video someone asks for always goes first.`}
        </p>

        <div className="mt-auto">
          <Button
            type="submit"
            disabled={busy || available === 0}
            data-testid="year-in-review-batch-start"
          >
            {busy ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <Video aria-hidden />
            )}
            Start batch of {count(size)}
          </Button>
        </div>
      </div>
    </form>
  );
}

function BatchMonitor({
  batch,
  paused,
  secondsPerVideo,
  busy,
  onPause,
  onStop,
}: {
  readonly batch: BatchView;
  readonly paused: boolean;
  readonly secondsPerVideo: number | null;
  readonly busy: string | null;
  readonly onPause: (paused: boolean) => void;
  readonly onStop: () => void;
}) {
  const done = batch.ready + batch.failed;
  const toGo = Math.max(0, batch.size - done);

  return (
    <div data-testid="year-in-review-batch" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="flex flex-wrap items-center gap-2 font-sans font-medium">
            Batch of {count(batch.size)}: {batchPhrase(batch)}
            {paused && (
              <StatusBadge tone="pending">
                <Pause aria-hidden />
                Paused
              </StatusBadge>
            )}
          </h3>
          <p className="text-sm text-muted-foreground">
            Started {startedAt(batch.createdAt)}
            {batch.createdBy ? ` by ${batch.createdBy}` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy !== null}
            data-testid="year-in-review-batch-pause"
            onClick={() => onPause(!paused)}
          >
            {busy === "pause" ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : paused ? (
              <Play aria-hidden />
            ) : (
              <Pause aria-hidden />
            )}
            {paused ? "Resume" : "Pause"}
          </Button>
          <Button
            variant="ghost"
            disabled={busy !== null}
            data-testid="year-in-review-batch-stop"
            onClick={onStop}
          >
            {busy === "stop" ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <Square aria-hidden />
            )}
            Stop batch
          </Button>
        </div>
      </div>

      <Progress
        value={batch.size > 0 ? (done / batch.size) * 100 : 0}
        aria-label="Batch progress"
      />
      <p className="text-sm" data-testid="year-in-review-batch-status">
        <span className="font-medium">
          {count(batch.ready)} of {count(batch.size)} made
        </span>
        {batch.failed > 0 && (
          <span className="text-destructive">
            , {count(batch.failed)} failed
          </span>
        )}
        {toGo > 0 && (
          <span className="text-muted-foreground">
            , {count(toGo)} to go
            {secondsPerVideo && !paused
              ? `, ${describeDuration(toGo * secondsPerVideo)} left`
              : ""}
          </span>
        )}
        .
      </p>
      <p className="text-sm text-muted-foreground">
        {paused
          ? "Paused: nothing from this batch renders until you resume. It picks up where it left off."
          : "You can leave this page. Pause stops the video under way at once and holds the rest; stopping ends the batch, and one already started still finishes."}
      </p>
    </div>
  );
}

function PaceControl({
  pace,
  hint,
  disabled,
  onChange,
}: {
  readonly pace: RenderPace;
  readonly hint: string;
  readonly disabled: boolean;
  readonly onChange: (pace: RenderPace) => void;
}) {
  const id = useId();
  return (
    <fieldset disabled={disabled} data-testid="year-in-review-pace">
      <legend className="mb-2 text-sm font-medium">Batch pace</legend>
      <div className="inline-flex rounded-full border p-1">
        {RENDER_PACES.map((option) => (
          <label
            key={option}
            className="cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/70"
          >
            <input
              type="radio"
              name={`${id}-pace`}
              className="sr-only"
              checked={pace === option}
              onChange={() => onChange(option)}
              data-testid={`year-in-review-pace-${option}`}
            />
            {PACE_LABEL[option]}
          </label>
        ))}
      </div>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">{hint}</p>
    </fieldset>
  );
}

/** How much room the videos take, and what the whole year would. */
function StorageNote({ overview }: { readonly overview: ServedOverview }) {
  const { storage, people, year } = overview;
  const each = bytesPerVideo(overview);
  // Videos made before sizes were recorded count at the going rate.
  const used = storage.bytes + (storage.files - storage.measured) * each;
  return (
    <div data-testid="year-in-review-storage">
      <h3 className="mb-2 font-sans text-sm font-medium">Storage</h3>
      <p className="max-w-md text-sm text-muted-foreground">
        {storage.files === 0
          ? "No videos are stored yet."
          : `${plural(storage.files, "video is", "videos are")} stored, using about ${describeBytes(used)}.`}{" "}
        {people > 0 &&
          `At about ${describeBytes(each)} each, all ${count(people)} for ${year} would take about ${describeBytes(people * each)}.`}{" "}
        They&apos;re kept in the private year-in-review bucket in Supabase
        Storage, one per person, and a video made again replaces the last.
      </p>
    </div>
  );
}

function RecentBatches({ batches }: { readonly batches: BatchView[] }) {
  return (
    <div data-testid="year-in-review-recent-batches">
      <h3 className="mb-2 font-sans text-sm font-medium">Earlier batches</h3>
      {batches.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          None yet. Finished batches are listed here.
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {batches.map((batch) => (
            <li
              key={batch.id}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0"
            >
              <span>
                {count(batch.ready)} made
                {batch.failed > 0 && (
                  <span className="text-destructive">
                    , {count(batch.failed)} failed
                  </span>
                )}{" "}
                <span className="text-muted-foreground">
                  of {count(batch.size)} ({batchPhrase(batch)}, {batch.year})
                  {batch.cancelledAt ? ", stopped early" : ""}
                </span>
              </span>
              <span className="text-muted-foreground">
                {startedAt(batch.createdAt)}
                {batch.createdBy ? `, ${batch.createdBy}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
