"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
import type { ApexOptions } from "apexcharts";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHeading } from "@/components/admin/section-heading";
import { ApexChart } from "@/app/admin/analytics/_components/primitives";
import {
  barGap,
  baseOptions,
  chartModeFrom,
  chartTokens,
} from "@/app/admin/analytics/_lib/chart-theme";
import { format, parseISO } from "date-fns";
import { formatInNZT } from "@/lib/timezone";
import {
  percent,
  REACH_STEPS,
  type ReachStep,
  type ServedEngagement,
} from "@/lib/year-in-review-engagement";
import { count, plural } from "./video-state";

/**
 * A chart day, already an NZ date (yyyy-MM-dd), read as that calendar day
 * wherever the browser is.
 */
const formatDay = (date: string, pattern: string) =>
  format(parseISO(date), pattern);

/** How each step of the reach reads, widest first. */
const STEP_META: Record<
  ReachStep,
  { label: string; ofPrevious: string | null }
> = {
  opened: { label: "Opened their video", ofPrevious: null },
  played: { label: "Pressed play", ofPrevious: "of those who opened it" },
  finished: {
    label: "Watched to the end",
    ofPrevious: "of those who pressed play",
  },
  kept: { label: "Downloaded or shared it", ofPrevious: null },
};

/**
 * How Everybody Eats, Served is landing: of everyone with a video, how many
 * opened, watched and kept theirs, how that grew day by day, and whether
 * casual volunteers take to it as well as regulars do.
 */
export function EngagementPanel({
  engagement,
  released,
}: {
  /** Undefined while loading. */
  readonly engagement: ServedEngagement | undefined;
  readonly released: boolean;
}) {
  return (
    <Card data-testid="year-in-review-engagement">
      <CardContent className="space-y-8">
        {engagement === undefined ? (
          <EngagementSkeleton />
        ) : engagement.trackedSince === null ? (
          <Empty engagement={engagement} released={released} />
        ) : (
          <Landing engagement={engagement} />
        )}
      </CardContent>
    </Card>
  );
}

function Heading({ since }: { readonly since?: string | null }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <SectionHeading>How it&apos;s landing</SectionHeading>
      {since && (
        <p className="text-sm text-muted-foreground">
          Counted since {formatInNZT(since, "d MMMM")}, each person once
        </p>
      )}
    </div>
  );
}

function Empty({
  engagement,
  released,
}: {
  readonly engagement: ServedEngagement;
  readonly released: boolean;
}) {
  return (
    <div className="space-y-2" data-testid="year-in-review-engagement-empty">
      <Heading />
      <p className="max-w-2xl text-sm text-muted-foreground">
        {released
          ? `No one has opened their ${engagement.year} video yet. As people watch, download and share theirs, it shows up here.`
          : `Once ${engagement.year} is released, you'll see how many people open, watch and share their video. Admins checking theirs beforehand aren't counted.`}
      </p>
    </div>
  );
}

function Landing({ engagement }: { readonly engagement: ServedEngagement }) {
  const { people, reach } = engagement;
  return (
    <>
      <div className="space-y-4">
        <Heading since={engagement.trackedSince} />
        <div>
          <p
            className="display text-4xl leading-tight text-forest-700 tabular-nums sm:text-5xl dark:text-cream-50"
            data-testid="year-in-review-engagement-headline"
          >
            {percent(reach.opened, people)}% have opened theirs
          </p>
          <p className="mt-2 text-muted-foreground">
            {count(reach.opened)} of {plural(people, "person", "people")} with a
            video. {count(reach.kept)} downloaded or shared it to post.
          </p>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
        <Reach engagement={engagement} />
        <Daily engagement={engagement} />
      </div>

      <Facts engagement={engagement} />
      <Bands engagement={engagement} />
    </>
  );
}

/**
 * Each step as a bar against everyone with a video, so the drop from one
 * step to the next is the gap between bars.
 */
function Reach({ engagement }: { readonly engagement: ServedEngagement }) {
  const { people, reach } = engagement;
  return (
    <section aria-labelledby="engagement-reach-heading" className="space-y-4">
      <h3 id="engagement-reach-heading" className="text-sm font-semibold">
        How far people got
      </h3>
      <ol className="space-y-4" data-testid="year-in-review-engagement-reach">
        {REACH_STEPS.map((step, i) => {
          const meta = STEP_META[step];
          const value = reach[step];
          const previous = i > 0 ? reach[REACH_STEPS[i - 1]] : null;
          return (
            <li key={step} data-step={step} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{meta.label}</span>
                <span className="tabular-nums">
                  <span className="font-semibold">{count(value)}</span>
                  <span className="ml-2 inline-block w-10 text-right text-muted-foreground">
                    {percent(value, people)}%
                  </span>
                </span>
              </div>
              <div
                className="h-2.5 overflow-hidden rounded-full bg-stone-200/70 dark:bg-white/10"
                role="presentation"
              >
                <div
                  className="h-full rounded-full bg-forest-500 dark:bg-forest-300"
                  style={{ width: `${percent(value, people)}%` }}
                />
              </div>
              {meta.ofPrevious && previous !== null && previous > 0 && (
                <p className="text-xs text-muted-foreground">
                  {percent(value, previous)}% {meta.ofPrevious}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** People coming to theirs for the first time, day by day. */
function Daily({ engagement }: { readonly engagement: ServedEngagement }) {
  const { resolvedTheme } = useTheme();
  const tokens = useMemo(
    () => chartTokens(chartModeFrom(resolvedTheme)),
    [resolvedTheme],
  );
  const { daily } = engagement;

  const options = useMemo<ApexOptions>(() => {
    const base = baseOptions(tokens);
    return {
      ...base,
      chart: { ...base.chart, type: "bar", id: "served-engagement-daily" },
      colors: [tokens.palette.guests, tokens.palette.koha],
      stroke: barGap(tokens),
      plotOptions: {
        bar: {
          columnWidth: daily.length > 20 ? "80%" : "55%",
          borderRadius: 2,
        },
      },
      xaxis: {
        categories: daily.map((day) => day.date),
        tickAmount: Math.min(daily.length, 8),
        labels: {
          rotate: 0,
          hideOverlappingLabels: true,
          style: tokens.catStyle,
          formatter: (value: string) =>
            value ? formatDay(value, "d MMM") : value,
        },
        axisBorder: { show: false },
        axisTicks: { show: false },
        tooltip: { enabled: false },
      },
      yaxis: {
        min: 0,
        forceNiceScale: true,
        labels: {
          style: tokens.axisStyle,
          formatter: (value: number) => count(Math.round(value)),
        },
      },
      tooltip: {
        ...base.tooltip,
        shared: true,
        intersect: false,
        x: {
          formatter: (_value: number, opts) => {
            const day = daily[opts?.dataPointIndex ?? -1];
            return day ? formatDay(day.date, "EEEE d MMMM") : "";
          },
        },
        y: { formatter: (value: number) => plural(value, "person", "people") },
      },
    };
  }, [tokens, daily]);

  const series = useMemo(
    () => [
      { name: "Opened theirs", data: daily.map((day) => day.opened) },
      { name: "Downloaded or shared", data: daily.map((day) => day.kept) },
    ],
    [daily],
  );

  const busiest = daily.reduce(
    (best, day) => (day.opened > best.opened ? day : best),
    daily[0],
  );

  return (
    <section aria-labelledby="engagement-daily-heading" className="space-y-2">
      <h3 id="engagement-daily-heading" className="text-sm font-semibold">
        New each day
      </h3>
      <p className="sr-only">
        {busiest
          ? `The busiest day was ${formatDay(busiest.date, "d MMMM")}, when ${plural(busiest.opened, "person", "people")} opened theirs for the first time.`
          : "No one has opened theirs yet."}
      </p>
      <div aria-hidden data-testid="year-in-review-engagement-daily">
        <ApexChart type="bar" height={240} options={options} series={series} />
      </div>
    </section>
  );
}

/** Where people watch, how often, and how they keep it. */
function Facts({ engagement }: { readonly engagement: ServedEngagement }) {
  const { platforms, plays, reach, downloaded, shared } = engagement;
  const facts = [
    {
      term: "On the web",
      value: count(platforms.web),
      detail: `${percent(platforms.web, reach.opened)}% of those who opened theirs`,
    },
    {
      term: "In the app",
      value: count(platforms.app),
      detail:
        platforms.both > 0
          ? `${percent(platforms.app, reach.opened)}%, ${count(platforms.both)} used both`
          : `${percent(platforms.app, reach.opened)}% of those who opened theirs`,
    },
    {
      term: "Times watched",
      value: count(plays),
      detail:
        reach.played > 0
          ? `${(plays / reach.played).toLocaleString("en-NZ", { maximumFractionDigits: 1 })} each, on average`
          : "Not played yet",
    },
    {
      term: "Shared",
      value: count(shared),
      detail: `Including the app's Save or share. ${plural(downloaded, "person", "people")} downloaded it from the web page`,
    },
  ];
  return (
    <dl
      className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-border/70 pt-6 lg:grid-cols-4"
      data-testid="year-in-review-engagement-facts"
    >
      {facts.map((fact) => (
        <div key={fact.term} className="space-y-0.5">
          <dt className="text-sm text-muted-foreground">{fact.term}</dt>
          <dd className="font-accent text-2xl font-semibold tabular-nums">
            {fact.value}
          </dd>
          <dd className="text-xs text-muted-foreground">{fact.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Whether people who came a few times take to it like the regulars do. */
function Bands({ engagement }: { readonly engagement: ServedEngagement }) {
  const bands = engagement.bands.filter((band) => band.people > 0);
  if (bands.length === 0) return null;
  return (
    <section aria-labelledby="engagement-bands-heading" className="space-y-3">
      <h3 id="engagement-bands-heading" className="text-sm font-semibold">
        By how many shifts they did
      </h3>
      <div className="overflow-x-auto">
        <table
          className="w-full min-w-[28rem] text-sm"
          data-testid="year-in-review-engagement-bands"
        >
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">
                Shifts in {engagement.year}
              </th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">
                People
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Opened theirs
              </th>
              <th scope="col" className="py-2 font-medium">
                Downloaded or shared
              </th>
            </tr>
          </thead>
          <tbody>
            {bands.map((band) => (
              <tr key={band.label} className="border-b last:border-0">
                <th scope="row" className="py-2.5 pr-4 text-left font-medium">
                  {band.label}
                </th>
                <td className="py-2.5 pr-4 text-right tabular-nums">
                  {count(band.people)}
                </td>
                <td className="py-2.5 pr-4">
                  <Share part={band.opened} total={band.people} />
                </td>
                <td className="py-2.5">
                  <Share part={band.kept} total={band.people} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A percentage with a short bar behind it, so the column scans as a shape. */
function Share({
  part,
  total,
}: {
  readonly part: number;
  readonly total: number;
}) {
  const value = percent(part, total);
  return (
    <div className="flex items-center gap-3">
      <div
        className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-stone-200/70 dark:bg-white/10"
        role="presentation"
      >
        <div
          className="h-full rounded-full bg-forest-500 dark:bg-forest-300"
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="tabular-nums">
        {value}%
        <span className="ml-1.5 text-muted-foreground">({count(part)})</span>
      </span>
    </div>
  );
}

function EngagementSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-6 w-44" />
      <Skeleton className="h-12 w-80 max-w-full" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Skeleton className="h-56" />
        <Skeleton className="h-56" />
      </div>
    </div>
  );
}
