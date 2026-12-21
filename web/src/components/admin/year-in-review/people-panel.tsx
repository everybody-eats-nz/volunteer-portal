"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRight, Clapperboard, Search, SearchX } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/admin/empty-state";
import { SectionHeading } from "@/components/admin/section-heading";
import {
  describePageRange,
  TablePageNav,
} from "@/components/admin/table-page-nav";
import { formatInNZT } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { VIDEO_STATES, type VideoState } from "@/lib/year-in-review-batch";
import type {
  ServedOverview,
  ServedPeoplePage,
} from "@/lib/year-in-review-admin.server";
import { count, plural, STATE_META, VideoStateBadge } from "./video-state";

export type PeopleFilter = {
  state: VideoState | null;
  query: string;
  page: number;
};

const peopleUrl = (year: number, filter: PeopleFilter) => {
  const params = new URLSearchParams({ year: String(year) });
  if (filter.state) params.set("state", filter.state);
  if (filter.query.trim()) params.set("q", filter.query.trim());
  if (filter.page > 1) params.set("page", String(filter.page));
  return `/api/admin/year-in-review/people?${params}`;
};

/** The same filter in this page's own address, so a link or Back restores it. */
const pageUrl = (filter: PeopleFilter) => {
  const params = new URLSearchParams();
  if (filter.state) params.set("state", filter.state);
  if (filter.query.trim()) params.set("q", filter.query.trim());
  if (filter.page > 1) params.set("page", String(filter.page));
  return `/admin/year-in-review${params.size ? `?${params}` : ""}`;
};

/**
 * Everyone with a video for the year. The bar shows how the whole year
 * divides up; its legend filters the table underneath, and each row opens
 * that person's video.
 */
export function PeoplePanel({
  year,
  overview,
  initialFilter,
  initialPeople,
}: {
  readonly year: number;
  readonly overview: ServedOverview | undefined;
  readonly initialFilter: PeopleFilter;
  readonly initialPeople: ServedPeoplePage | undefined;
}) {
  const [filter, setFilter] = useState(initialFilter);
  const [search, setSearch] = useState(initialFilter.query);

  const apply = (next: PeopleFilter) => {
    setFilter(next);
    window.history.replaceState(null, "", pageUrl(next));
  };

  // Search as they type, once they pause.
  useEffect(() => {
    if (search === filter.query) return;
    const timer = setTimeout(
      () => apply({ ...filter, query: search, page: 1 }),
      250,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text restarts the timer
  }, [search]);

  const url = peopleUrl(year, filter);
  const isInitial =
    initialPeople !== undefined && url === peopleUrl(year, initialFilter);
  const { data, mutate, isLoading } = useSWR<ServedPeoplePage>(url, {
    fallbackData: isInitial ? initialPeople : undefined,
    keepPreviousData: true,
  });

  // The overview is polled while videos render; when its numbers move, the
  // rows on screen are stale too.
  const signature = overview
    ? `${VIDEO_STATES.map((state) => overview.counts[state]).join("-")}-${overview.rendering?.progress ?? ""}`
    : "";
  useEffect(() => {
    if (signature) void mutate();
  }, [signature, mutate]);

  const people = overview?.people ?? 0;
  const filtered = filter.state !== null || filter.query.trim() !== "";

  return (
    <Card data-testid="year-in-review-people">
      <CardContent className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <SectionHeading>Everyone&apos;s {year} video</SectionHeading>
            <p className="text-sm text-muted-foreground">
              {overview
                ? `${plural(people, "person has", "people have")} a completed shift in ${year}, so ${people === 1 ? "has" : "have"} a video. Open anyone to watch theirs, download it or make it again.`
                : "Open anyone to watch their video, download it or make it again."}
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Label htmlFor="year-in-review-person" className="sr-only">
              Search by name or email
            </Label>
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="year-in-review-person"
              type="search"
              data-testid="year-in-review-person-search"
              placeholder="Search by name or email"
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
            />
          </div>
        </div>

        {overview && people > 0 && (
          <Coverage
            overview={overview}
            selected={filter.state}
            onSelect={(state) => apply({ ...filter, state, page: 1 })}
          />
        )}

        {overview && people === 0 ? (
          <EmptyState
            icon={Clapperboard}
            title={`No one has a ${year} video yet`}
            description={`Videos are for people with a completed shift in ${year}.`}
            data-testid="year-in-review-people-empty"
          />
        ) : !data ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : data.total === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No one matches"
            description={
              filtered
                ? "Try another name, or pick a different kind of video above."
                : undefined
            }
            data-testid="year-in-review-people-empty"
          />
        ) : (
          <div className={cn("space-y-4", isLoading && "opacity-70")}>
            <Table data-testid="year-in-review-people-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">
                    Shifts
                  </TableHead>
                  <TableHead>Video</TableHead>
                  <TableHead className="hidden md:table-cell">Made</TableHead>
                  <TableHead className="hidden w-8 sm:table-cell">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.people.map((person) => (
                  <TableRow
                    key={person.userId}
                    data-testid="year-in-review-person-row"
                    className="relative"
                  >
                    <TableCell className="w-full max-w-0 sm:w-auto sm:max-w-none">
                      <Link
                        href={`/admin/year-in-review/${person.userId}?year=${year}`}
                        className="block truncate font-medium outline-none after:absolute after:inset-0 focus-visible:underline"
                      >
                        {person.name}
                      </Link>
                      {/* A phone has no room for the shifts column. */}
                      <span className="block truncate text-xs text-muted-foreground sm:hidden">
                        {plural(person.shifts, "shift", "shifts")}
                      </span>
                      <span className="hidden truncate text-xs text-muted-foreground sm:block">
                        {person.email}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {count(person.shifts)}
                    </TableCell>
                    <TableCell>
                      <VideoStateBadge
                        state={person.state}
                        progress={person.progress}
                      />
                      {person.state === "FAILED" && person.error && (
                        <span
                          className="mt-1 block max-w-xs truncate text-xs text-muted-foreground"
                          title={person.error}
                        >
                          {person.error}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                      {person.renderedAt
                        ? formatInNZT(person.renderedAt, "d MMM, h:mm a")
                        : ""}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      <ChevronRight className="size-4" aria-hidden />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {describePageRange(
                  data.page,
                  data.pageSize,
                  data.total,
                  data.total === 1 ? "person" : "people",
                )}
              </p>
              {data.total > data.pageSize && (
                <TablePageNav
                  currentPage={data.page}
                  totalPages={Math.ceil(data.total / data.pageSize)}
                  onPageChange={(page) => apply({ ...filter, page })}
                  label="People pages"
                  testIdPrefix="year-in-review-people"
                />
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The year's videos as one bar, a slice per state, over a legend that
 * doubles as the table's filter.
 */
function Coverage({
  overview,
  selected,
  onSelect,
}: {
  readonly overview: ServedOverview;
  readonly selected: VideoState | null;
  readonly onSelect: (state: VideoState | null) => void;
}) {
  const { counts, people } = overview;
  const present = VIDEO_STATES.filter((state) => counts[state] > 0);
  const summary = present
    .map(
      (state) =>
        `${count(counts[state])} ${STATE_META[state].label.toLowerCase()}`,
    )
    .join(", ");

  const chip = (active: boolean) =>
    cn(
      "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/70",
      active
        ? "border-primary bg-primary-light text-foreground"
        : "text-muted-foreground hover:border-primary/40 hover:text-foreground",
    );

  return (
    <div className="space-y-3" data-testid="year-in-review-coverage">
      <div
        role="img"
        aria-label={`Of ${plural(people, "video", "videos")}: ${summary}.`}
        className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full"
      >
        {present.map((state) => (
          <span
            key={state}
            className={cn(
              "h-full min-w-1.5 transition-[flex-grow] duration-500 motion-reduce:transition-none",
              STATE_META[state].bar,
              selected && selected !== state && "opacity-30",
            )}
            style={{ flexGrow: counts[state], flexBasis: 0 }}
          />
        ))}
      </div>
      <div
        role="group"
        aria-label="Show videos that are"
        className="flex flex-wrap gap-2"
      >
        <button
          type="button"
          aria-pressed={selected === null}
          className={chip(selected === null)}
          data-testid="year-in-review-filter-all"
          onClick={() => onSelect(null)}
        >
          Everyone
          <span className="tabular-nums">{count(people)}</span>
        </button>
        {VIDEO_STATES.filter(
          (state) => counts[state] > 0 || state === selected,
        ).map((state) => (
          <button
            key={state}
            type="button"
            aria-pressed={selected === state}
            title={STATE_META[state].hint}
            className={chip(selected === state)}
            data-testid={`year-in-review-filter-${state.toLowerCase()}`}
            onClick={() => onSelect(selected === state ? null : state)}
          >
            <span
              aria-hidden
              className={cn("size-2.5 rounded-full", STATE_META[state].bar)}
            />
            {STATE_META[state].label}
            <span className="tabular-nums">{count(counts[state])}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
