"use client";

import { Fragment, useMemo, useState } from "react";
import useSWR from "swr";
import { ChevronDown, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  TWIN_PARTS,
  rankByParts,
  twinWeightShares,
  type TwinWeight,
  type TwinWeighting,
} from "@/lib/year-in-review";
import { MONTHS, WEEKDAYS } from "@/remotion/year-in-review/theme";
import type {
  TwinCandidateView,
  TwinRanking as Ranking,
  TwinYearView,
} from "@/lib/year-in-review.server";

/** The score parts, in the order the table shows them. */
const PARTS: {
  key: TwinWeight;
  label: string;
  /** What the weight changes, under its slider. */
  hint: string;
  /** What the column's score means, under its heading. */
  column: string;
}[] = [
  {
    key: "roles",
    label: "Mahi",
    hint: "The mix of shift types they worked",
    column: "How alike their shift types were",
  },
  {
    key: "weekdays",
    label: "Night",
    hint: "The nights of the week they came in",
    column: "How alike their nights were",
  },
  {
    key: "months",
    label: "Months",
    hint: "The months they were busy",
    column: "How alike their busy months were",
  },
  {
    key: "volume",
    label: "Size of year",
    hint: "How many shifts each put in",
    column: "How close in size the two years were",
  },
];

/** How many of the ranking the table shows before "Show more". */
const FIRST_PAGE = 12;
const SECOND_PAGE = 50;

const percent = (value: number) => `${Math.round(value * 100)}%`;

const count = (n: number) => n.toLocaleString("en-NZ");

const shifts = (n: number) => `${count(n)} ${n === 1 ? "shift" : "shifts"}`;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

const sameWeighting = (a: TwinWeighting, b: TwinWeighting) =>
  a.floor === b.floor && TWIN_PARTS.every((p) => a.weights[p] === b.weights[p]);

/** Months with at least one shift: the spread the months score compares. */
const monthsWorked = (months: number[]) => months.filter((m) => m > 0).length;

/**
 * Who the video picked as this person's twin, and everyone it weighed up:
 * each candidate's score broken into its parts, with the counts behind every
 * part. Admin-only, for tuning the match, so it names people the video
 * itself never would.
 */
export function TwinRanking({
  userId,
  year,
  name,
}: {
  readonly userId: string;
  readonly year: number;
  readonly name: string;
}) {
  const { data, isLoading, mutate } = useSWR<{ ranking: Ranking }>(
    `/api/admin/year-in-review/${userId}/twin?year=${year}`,
    // The ranking scores every volunteer in the country against this one, so
    // don't re-run it just because the window regained focus.
    { revalidateOnFocus: false },
  );
  const ranking = data?.ranking;

  // What videos are being made with, and what the admin is trying instead.
  const saved = useMemo<TwinWeighting | null>(
    () => (ranking ? { weights: ranking.weights, floor: ranking.floor } : null),
    [ranking],
  );
  const [tuned, setTuned] = useState<TwinWeighting | null>(null);
  const weighting = tuned ?? saved;
  const dirty = Boolean(tuned && saved && !sameWeighting(tuned, saved));

  return (
    <section
      data-testid="year-in-review-twin-ranking"
      aria-labelledby="twin-ranking-heading"
      className="border-t pt-6"
    >
      <h3 id="twin-ranking-heading" className="font-semibold">
        Why this twin
      </h3>
      <p className="mt-1.5 max-w-3xl text-sm text-muted-foreground">
        The twin scene pairs {name} with whoever&apos;s year was most like
        theirs at another restaurant. Each part of the year is scored from 0 to
        100% against {firstName(name)}&apos;s, then weighted. A year too
        different in size to be a twin is ranked below every comparable one,
        however well the habits line up.
      </p>
      <div className="mt-5">
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Working out the ranking
          </p>
        ) : !ranking || !weighting || !saved ? (
          <p className="text-sm text-muted-foreground">
            {name} has no home restaurant for {year}, so their video has no twin
            scene.
          </p>
        ) : (
          <Tuner
            ranking={ranking}
            saved={saved}
            weighting={weighting}
            dirty={dirty}
            onChange={setTuned}
            onSaved={async (next) => {
              setTuned(null);
              await mutate(
                (current) =>
                  current?.ranking
                    ? {
                        ranking: {
                          ...current.ranking,
                          weights: next.weights,
                          floor: next.floor,
                        },
                      }
                    : current,
                { revalidate: true },
              );
            }}
          />
        )}
      </div>
    </section>
  );
}

/** The weighting controls and the ranking they produce. */
function Tuner({
  ranking,
  saved,
  weighting,
  dirty,
  onChange,
  onSaved,
}: {
  readonly ranking: NonNullable<Ranking>;
  readonly saved: TwinWeighting;
  readonly weighting: TwinWeighting;
  readonly dirty: boolean;
  readonly onChange: (weighting: TwinWeighting) => void;
  readonly onSaved: (weighting: TwinWeighting) => Promise<void>;
}) {
  const [showing, setShowing] = useState(FIRST_PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const total = TWIN_PARTS.reduce((sum, p) => sum + weighting.weights[p], 0);
  const shares = twinWeightShares(weighting.weights);

  // The parts never move with the weighting, so the whole pool re-ranks here
  // rather than asking the server again on every nudge of a slider.
  const ranked = useMemo(
    () =>
      rankByParts(
        ranking.me.shifts,
        ranking.candidates.map((candidate) => ({
          ...candidate,
          parts: {
            roles: candidate.score.roles,
            weekdays: candidate.score.weekdays,
            months: candidate.score.months,
            volume: candidate.score.volume,
          },
        })),
        weighting,
      ),
    [ranking, weighting],
  );

  const top = ranked[0];
  const inBand = ranked.filter((r) => r.score.inBand).length;
  const pickedNow = ranking.candidates.find((c) => c.picked);
  // Only ever a claim about a weighting an admin is trying. Left to the
  // saved weighting this ranking is the video's own, so a disagreement
  // there could only come from the last decimal place of a score, and
  // saying the pick would change would be noise rather than news.
  const wouldChange =
    dirty && top && pickedNow && top.userId !== pickedNow.userId;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/year-in-review/twin-weighting", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(weighting),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await onSaved(weighting);
      toast.success(
        "Saved. Videos already made keep their twin until they're generated again.",
      );
    } catch {
      toast.error("Couldn't save the weighting. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div
        className="rounded-xl border bg-muted/30 p-5"
        data-testid="twin-weighting"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h4 className="text-sm font-semibold">What a match is scored on</h4>
          <p className="text-xs text-muted-foreground">
            The four are relative, so they always add up to 100%.
          </p>
        </div>

        <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
          {PARTS.map((part) => (
            <WeightSlider
              key={part.key}
              id={`twin-weight-${part.key}`}
              label={part.label}
              hint={part.hint}
              share={total > 0 ? shares[part.key] : null}
              value={weighting.weights[part.key]}
              onChange={(value) =>
                onChange({
                  ...weighting,
                  weights: { ...weighting.weights, [part.key]: value },
                })
              }
            />
          ))}
        </div>

        <div className="mt-5 max-w-sm border-t pt-5">
          <WeightSlider
            id="twin-weight-floor"
            label="Too different in size below"
            hint="Years under this on size rank below every comparable one"
            share={null}
            value={weighting.floor}
            onChange={(floor) => onChange({ ...weighting, floor })}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-5">
          <Button
            size="sm"
            disabled={!dirty || saving || total <= 0}
            onClick={save}
            data-testid="twin-weighting-save"
          >
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            Use this for every video
          </Button>
          {dirty && (
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => onChange(saved)}
            >
              Undo
            </Button>
          )}
          {!sameWeighting(weighting, ranking.defaults) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => onChange(ranking.defaults)}
            >
              <RotateCcw aria-hidden />
              Original weighting
            </Button>
          )}
          <p className="text-xs text-muted-foreground">
            {total <= 0
              ? "At least one part has to count for something."
              : dirty
                ? "Not saved yet. The table below already uses it."
                : "Videos are being made with this weighting."}
          </p>
        </div>
      </div>

      {wouldChange && top && (
        <p
          className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
          data-testid="twin-weighting-effect"
        >
          With this weighting the video would pick{" "}
          <span className="font-semibold">{top.name}</span>, not{" "}
          {pickedNow.name}.
        </p>
      )}

      <p className="text-sm text-muted-foreground">
        {count(ranking.considered)} volunteers at other restaurants were weighed
        up, {count(inBand)} of them a comparable size.
      </p>

      <div className="overflow-x-auto">
        <Table>
          <TableCaption>
            The closest {count(Math.min(showing, ranked.length))} of{" "}
            {count(ranked.length)}. Each part is how alike the two years were, 0
            to 100%, with the counts behind it.
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Volunteer</TableHead>
              <TableHead>Restaurant</TableHead>
              {PARTS.map((part) => (
                <TableHead
                  key={part.key}
                  className="w-32 py-3 text-right align-top whitespace-normal"
                >
                  {part.label}
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {part.column}
                  </span>
                </TableHead>
              ))}
              <TableHead className="w-28 py-3 text-right align-top whitespace-normal">
                Score
                <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                  The four, weighted
                </span>
              </TableHead>
              <TableHead className="w-10">
                <span className="sr-only">Breakdown</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableCell className="font-medium">
                {ranking.me.name}
                <span className="block text-xs font-normal text-muted-foreground">
                  The year being matched
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {ranking.me.place}
              </TableCell>
              {PARTS.map((part) => (
                <TableCell key={part.key} className="text-right">
                  <span className="text-sm tabular-nums">
                    {figure(part.key, ranking.me)}
                  </span>
                </TableCell>
              ))}
              <TableCell className="text-right text-muted-foreground">
                -
              </TableCell>
              <TableCell />
            </TableRow>

            {ranked.slice(0, showing).map((candidate, i) => {
              const expanded = open === candidate.userId;
              const bandStarts =
                !candidate.score.inBand &&
                ranked[i - 1]?.score.inBand !== false;
              return (
                <Fragment key={candidate.userId}>
                  {/* One line where the band ends, rather than the same badge
                      down every row: below it the years are the wrong size,
                      whatever they score. */}
                  {bandStarts && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={4 + PARTS.length}
                        className="pt-6 text-sm font-medium text-muted-foreground"
                      >
                        Too different in size to be a twin
                      </TableCell>
                    </TableRow>
                  )}
                  <TableRow
                    className={cn(
                      expanded && "border-b-0",
                      candidate.picked || (wouldChange && i === 0)
                        ? "bg-primary/10 hover:bg-primary/10"
                        : !candidate.score.inBand && "text-muted-foreground",
                    )}
                  >
                    <TableCell className="font-medium">
                      <span className="flex flex-wrap items-center gap-2">
                        {candidate.name}
                        {candidate.picked && (
                          <Badge variant="success">In the video</Badge>
                        )}
                        {wouldChange && i === 0 && (
                          <Badge variant="outline">Would be picked</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {candidate.place}
                    </TableCell>
                    {PARTS.map((part) => (
                      <TableCell key={part.key} className="text-right">
                        <span className="block font-medium tabular-nums">
                          {percent(candidate.score[part.key])}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {figure(part.key, candidate)}
                        </span>
                      </TableCell>
                    ))}
                    <TableCell className="text-right align-top font-semibold tabular-nums">
                      {percent(candidate.score.total)}
                    </TableCell>
                    <TableCell className="align-top">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={`twin-breakdown-${candidate.userId}`}
                        aria-label={`${expanded ? "Hide" : "Show"} how ${candidate.name}'s year compares`}
                        onClick={() =>
                          setOpen(expanded ? null : candidate.userId)
                        }
                        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "size-4 transition-transform duration-150",
                            expanded && "rotate-180",
                          )}
                        />
                      </button>
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={4 + PARTS.length}
                        className="bg-muted/30 p-0"
                        id={`twin-breakdown-${candidate.userId}`}
                      >
                        <Breakdown me={ranking.me} them={candidate} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {showing < ranked.length && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            setShowing(showing < SECOND_PAGE ? SECOND_PAGE : ranked.length)
          }
        >
          Show more
        </Button>
      )}
    </div>
  );
}

/** The count behind one part of the score, for one volunteer's year. */
function figure(part: TwinWeight, year: TwinYearView): string {
  switch (part) {
    case "roles": {
      const top = year.roles[0];
      return top ? `${top.name} ${count(top.count)}` : "No shifts";
    }
    case "weekdays":
      return `${WEEKDAYS[year.weekday].slice(0, 3)} ${count(
        year.weekdays[year.weekday],
      )}`;
    case "months":
      return `${count(monthsWorked(year.months))} of 12 months`;
    case "volume":
      return shifts(year.shifts);
  }
}

/** One weighting control: a share of the score, or the size floor. */
function WeightSlider({
  id,
  label,
  hint,
  value,
  share,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly value: number;
  /** The share this weight actually counts for, or null for the floor. */
  readonly share: number | null;
  readonly onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={id} className="text-sm">
          {label}
        </Label>
        <span className="text-sm font-semibold tabular-nums">
          {share === null ? percent(value) : percent(share)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="mt-2 h-5 w-full cursor-pointer rounded accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

/**
 * The counts behind a match, side by side: the mahi each did, the nights
 * they came in and the months they were busy. A part can score low on two
 * years that look alike in one line, and this is where you see why.
 */
function Breakdown({
  me,
  them,
}: {
  readonly me: TwinYearView;
  readonly them: TwinCandidateView;
}) {
  const roles = [...new Set([...me.roles, ...them.roles].map((r) => r.name))];
  const countOf = (year: TwinYearView, role: string) =>
    year.roles.find((r) => r.name === role)?.count ?? 0;
  const names = [firstName(me.name), firstName(them.name)] as const;

  return (
    <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <div>
        <h5 className="text-sm font-semibold">Mahi</h5>
        <p className="text-xs text-muted-foreground">Shifts by type</p>
        <div className="mt-2 space-y-1 text-xs">
          <div className="grid grid-cols-[minmax(0,1fr)_3rem_3rem] gap-1">
            <span />
            {names.map((name) => (
              <span
                key={name}
                className="truncate text-center font-medium"
                title={name}
              >
                {name}
              </span>
            ))}
          </div>
          {roles.map((role) => {
            const counts = [countOf(me, role), countOf(them, role)];
            const peak = Math.max(
              1,
              ...roles.map((r) => Math.max(countOf(me, r), countOf(them, r))),
            );
            return (
              <div
                key={role}
                className="grid grid-cols-[minmax(0,1fr)_3rem_3rem] items-center gap-1"
              >
                <span className="truncate pr-2" title={role}>
                  {role}
                </span>
                {counts.map((value, i) => (
                  <Count
                    key={names[i]}
                    value={value}
                    peak={peak}
                    mine={i === 0}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <div className="min-w-0 space-y-5">
        <Spread
          title="Nights"
          caption="Shifts by night of the week"
          labels={WEEKDAYS.map((day) => day.slice(0, 3))}
          mine={me.weekdays}
          theirs={them.weekdays}
          names={names}
        />
        <Spread
          title="Months"
          caption="Shifts by month"
          labels={MONTHS.map((month) => month.slice(0, 3))}
          mine={me.months}
          theirs={them.months}
          names={names}
        />
      </div>
    </div>
  );
}

/** Two years' counts across the same buckets, with a bar for the shape. */
function Spread({
  title,
  caption,
  labels,
  mine,
  theirs,
  names,
}: {
  readonly title: string;
  readonly caption: string;
  readonly labels: string[];
  readonly mine: number[];
  readonly theirs: number[];
  readonly names: readonly [string, string];
}) {
  const peak = Math.max(1, ...mine, ...theirs);
  const columns = `minmax(4rem,6rem) repeat(${labels.length}, minmax(0,1fr))`;

  return (
    <div>
      <h5 className="text-sm font-semibold">{title}</h5>
      <p className="text-xs text-muted-foreground">{caption}</p>
      <div className="mt-2 space-y-1 text-xs">
        <div className="grid gap-1" style={{ gridTemplateColumns: columns }}>
          <span />
          {labels.map((label) => (
            <span key={label} className="truncate text-center" title={label}>
              {label}
            </span>
          ))}
        </div>
        {[mine, theirs].map((values, row) => (
          <div
            key={names[row]}
            className="grid items-center gap-1"
            style={{ gridTemplateColumns: columns }}
          >
            <span className="truncate pr-1 font-medium" title={names[row]}>
              {names[row]}
            </span>
            {values.map((value, i) => (
              <Count
                key={labels[i]}
                value={value}
                peak={peak}
                mine={row === 0}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** One count, with a bar behind it for how it compares to the biggest. */
function Count({
  value,
  peak,
  mine,
}: {
  readonly value: number;
  readonly peak: number;
  readonly mine: boolean;
}) {
  return (
    <span className="relative flex h-6 items-center justify-center overflow-hidden rounded bg-background/60">
      <span
        aria-hidden
        className={cn(
          "absolute inset-x-0 bottom-0",
          mine ? "bg-muted-foreground/25" : "bg-primary/25",
        )}
        style={{ height: `${(value / peak) * 100}%` }}
      />
      <span
        className={cn(
          "relative tabular-nums",
          value === 0 && "text-muted-foreground/70",
        )}
      >
        {value}
      </span>
    </span>
  );
}
