"use client";

import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionHeading } from "@/components/admin/section-heading";
import { StatusBadge } from "@/components/admin/status-badge";
import type { YearInReviewSettings } from "@/lib/year-in-review-settings";
import { count, plural } from "./video-state";

/** A change to the settings that's waiting on the admin to confirm it. */
type Pending =
  { kind: "release" } | { kind: "take-down" } | { kind: "year"; year: number };

/**
 * Whether volunteers can see their video, and for which year. Releasing
 * reaches everyone at once, so it's a button with a confirmation rather than
 * a switch, and it says how many videos are made before anyone commits.
 */
export function ReleasePanel({
  settings,
  years,
  people,
  made,
  saving,
  onSave,
}: {
  readonly settings: YearInReviewSettings;
  readonly years: number[];
  /** People with a video for the year, and how many are made already. */
  readonly people: number | null;
  readonly made: number | null;
  readonly saving: boolean;
  readonly onSave: (next: YearInReviewSettings) => Promise<boolean>;
}) {
  // `pending` outlives `open`, so the dialog keeps its wording while it
  // animates shut.
  const [pending, setPending] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const { enabled, year } = settings;
  const ask = (next: Pending) => {
    setPending(next);
    setOpen(true);
  };

  const confirm = async () => {
    if (!pending) return;
    const next =
      pending.kind === "year"
        ? { ...settings, year: pending.year }
        : { ...settings, enabled: pending.kind === "release" };
    const saved = await onSave(next);
    setOpen(false);
    if (!saved) return;
    toast.success(
      pending.kind === "year"
        ? `Showing ${pending.year}`
        : pending.kind === "release"
          ? `${year} is out for everyone`
          : `${year} taken down`,
    );
  };

  const changeYear = async (value: string) => {
    const nextYear = Number(value);
    if (nextYear === year) return;
    // Live, so everyone's video changes with it: check first.
    if (enabled) {
      ask({ kind: "year", year: nextYear });
    } else if (await onSave({ ...settings, year: nextYear })) {
      toast.success(`Showing ${nextYear}`);
    }
  };

  const readiness =
    people === null || made === null
      ? null
      : people === 0
        ? `No one has a completed shift in ${year} yet, so there are no videos to show.`
        : made >= people
          ? `All ${plural(people, "video is", "videos are")} made.`
          : `${count(made)} of ${plural(people, "video is", "videos are")} made. Anyone else's is made when they open it.`;

  return (
    <Card data-testid="year-in-review-settings">
      <CardContent className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <SectionHeading>
              {enabled
                ? `${year} is out for everyone`
                : `${year} isn't out yet`}
            </SectionHeading>
            <StatusBadge
              tone={enabled ? "confirmed" : "neutral"}
              data-testid="year-in-review-release-state"
              data-state={enabled ? "live" : "off"}
            >
              {enabled ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              {enabled ? "Live" : "Admins only"}
            </StatusBadge>
          </div>
          <p className="text-sm text-muted-foreground">
            {enabled
              ? `Everyone with a completed shift in ${year} sees their video on their dashboard and in the app.`
              : `Only admins can open theirs. Release it and everyone with a completed shift in ${year} gets their video on their dashboard and in the app.`}
          </p>
          {readiness && (
            <p className="text-sm" data-testid="year-in-review-readiness">
              {readiness}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="year-in-review-year">Year</Label>
            <Select
              value={String(year)}
              disabled={saving}
              onValueChange={changeYear}
            >
              <SelectTrigger
                id="year-in-review-year"
                className="w-28"
                data-testid="year-in-review-year-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            variant="outline"
            disabled={saving}
            data-testid="year-in-review-release-button"
            onClick={() => ask({ kind: enabled ? "take-down" : "release" })}
          >
            {saving ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : enabled ? (
              <EyeOff aria-hidden />
            ) : (
              <Eye aria-hidden />
            )}
            {enabled ? "Take it down" : `Release ${year}`}
          </Button>
        </div>
      </CardContent>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent data-testid="year-in-review-release-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === "year"
                ? `Show ${pending.year} instead?`
                : pending?.kind === "take-down"
                  ? `Take ${year} down?`
                  : `Release ${year} to everyone?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "year"
                ? `${year} is out for everyone. They'll see their ${pending.year} video in its place straight away.`
                : pending?.kind === "take-down"
                  ? "Volunteers won't see their video until it's released again. Videos already made are kept."
                  : people !== null && made !== null && people > 0
                    ? `${plural(people, "person", "people")} will see their ${year} video on their dashboard and in the app. ${count(made)} ${made === 1 ? "is" : "are"} made already; anyone else's is made when they open it, which takes a few minutes.`
                    : `Everyone with a completed shift in ${year} will see their video on their dashboard and in the app.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              data-testid="year-in-review-release-confirm"
              onClick={(event) => {
                // Stay open until the save lands.
                event.preventDefault();
                void confirm();
              }}
            >
              {pending?.kind === "year"
                ? `Show ${pending.year}`
                : pending?.kind === "take-down"
                  ? "Take it down"
                  : `Release ${year}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
