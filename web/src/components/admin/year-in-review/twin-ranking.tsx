"use client";

import { Fragment } from "react";
import useSWR from "swr";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { WEEKDAYS } from "@/remotion/year-in-review/theme";
import type { TwinRanking as Ranking } from "@/lib/year-in-review.server";

/** The score parts, in the order the table shows them. */
const PARTS = [
  { key: "roles", label: "Mahi" },
  { key: "weekdays", label: "Night" },
  { key: "months", label: "Months" },
  { key: "volume", label: "Size of year" },
] as const;

const percent = (value: number) => `${Math.round(value * 100)}%`;

const count = (n: number) => n.toLocaleString("en-NZ");

/**
 * Who the video picked as this person's twin, and everyone it weighed up:
 * each candidate's score broken into its parts. Admin-only, for tuning the
 * match, so it names people the video itself never would.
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
  const { data, isLoading } = useSWR<{ ranking: Ranking }>(
    `/api/admin/year-in-review/${userId}/twin?year=${year}`,
    // The ranking scores every volunteer in the country against this one, so
    // don't re-run it just because the window regained focus.
    { revalidateOnFocus: false },
  );
  const ranking = data?.ranking;

  return (
    <section
      data-testid="year-in-review-twin-ranking"
      aria-labelledby="twin-ranking-heading"
      className="border-t pt-6"
    >
      <h3 id="twin-ranking-heading" className="font-semibold">
        Why this twin
      </h3>
      <p className="mt-1.5 text-sm text-muted-foreground">
        The twin scene pairs {name} with whoever&apos;s year was most like
        theirs at another restaurant. Each part of the year is scored from 0 to
        100%, then weighted. A year too different in size to be a twin is ranked
        below every comparable one, however well the habits line up.
      </p>
      <div className="mt-5">
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Working out the ranking
          </p>
        ) : !ranking ? (
          <p className="text-sm text-muted-foreground">
            {name} has no home restaurant for {year}, so their video has no twin
            scene.
          </p>
        ) : (
          <div className="space-y-5">
            <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">{name}&apos;s year</dt>
                <dd className="font-medium">
                  {count(ranking.me.shifts)}{" "}
                  {ranking.me.shifts === 1 ? "shift" : "shifts"} at{" "}
                  {ranking.me.place}, mostly {ranking.me.role} on{" "}
                  {WEEKDAYS[ranking.me.weekday]}s
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Who was weighed up</dt>
                <dd className="font-medium">
                  {count(ranking.considered)} volunteers at other restaurants,{" "}
                  {count(ranking.inBand)} of them a comparable size
                </dd>
              </div>
            </dl>

            {ranking.candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No one at another restaurant volunteered in {year}, so their
                video has no twin scene.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableCaption>
                    Weighted{" "}
                    {PARTS.map(
                      (p) =>
                        `${p.label.toLowerCase()} ${percent(ranking.weights[p.key])}`,
                    ).join(", ")}
                    . A year scoring under {percent(ranking.floor)} on size
                    counts as too different.
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Volunteer</TableHead>
                      <TableHead>Their year</TableHead>
                      {PARTS.map((part) => (
                        <TableHead key={part.key} className="text-right">
                          {part.label}
                        </TableHead>
                      ))}
                      <TableHead className="text-right">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ranking.candidates.map((candidate, i) => (
                      <Fragment key={candidate.userId}>
                        {/* One line where the band ends, rather than the
                            same badge down every row: below it the years are
                            the wrong size, whatever they score. */}
                        {!candidate.score.inBand &&
                          ranking.candidates[i - 1]?.score.inBand !== false && (
                            <TableRow className="hover:bg-transparent">
                              <TableCell
                                colSpan={3 + PARTS.length}
                                className="pt-6 text-sm font-medium text-muted-foreground"
                              >
                                Too different in size to be a twin
                              </TableCell>
                            </TableRow>
                          )}
                        <TableRow
                          className={
                            candidate.picked
                              ? "bg-primary/10 hover:bg-primary/10"
                              : candidate.score.inBand
                                ? undefined
                                : "text-muted-foreground"
                          }
                        >
                          <TableCell className="font-medium">
                            <span className="flex flex-wrap items-center gap-2">
                              {candidate.name}
                              {candidate.picked && (
                                <Badge variant="success">In the video</Badge>
                              )}
                            </span>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {count(candidate.shifts)}{" "}
                            {candidate.shifts === 1 ? "shift" : "shifts"} at{" "}
                            {candidate.place}, {candidate.role} on{" "}
                            {WEEKDAYS[candidate.weekday]}s
                          </TableCell>
                          {PARTS.map((part) => (
                            <TableCell
                              key={part.key}
                              className="text-right tabular-nums"
                            >
                              {percent(candidate.score[part.key])}
                            </TableCell>
                          ))}
                          <TableCell className="text-right font-semibold tabular-nums">
                            {percent(candidate.score.total)}
                          </TableCell>
                        </TableRow>
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
