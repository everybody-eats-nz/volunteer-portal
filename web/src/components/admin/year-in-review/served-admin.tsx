"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { fetchJson } from "@/lib/swr";
import type {
  ServedOverview,
  ServedPeoplePage,
} from "@/lib/year-in-review-admin.server";
import type { YearInReviewSettings } from "@/lib/year-in-review-settings";
import { PeoplePanel, type PeopleFilter } from "./people-panel";
import { ReleasePanel } from "./release-panel";
import { RenderingPanel } from "./rendering-panel";

/** How often the page re-reads the overview while videos are being made. */
const ACTIVE_POLL_MS = 4000;
/** And while nothing is: a volunteer can still ask for theirs at any time. */
const IDLE_POLL_MS = 30_000;

const isWorking = (overview?: ServedOverview) =>
  Boolean(
    overview &&
    (overview.rendering ||
      overview.waiting.requested > 0 ||
      (!overview.paused && (overview.batch || overview.waiting.batch > 0))),
  );

/**
 * The admin page for Everybody Eats, Served, top to bottom in the order the
 * work happens: whether it's released, making the videos, then everyone's
 * video.
 */
export function ServedAdmin({
  initialSettings,
  initialOverview,
  initialPeople,
  initialFilter,
  years,
}: {
  readonly initialSettings: YearInReviewSettings;
  readonly initialOverview: ServedOverview;
  readonly initialPeople: ServedPeoplePage;
  readonly initialFilter: PeopleFilter;
  readonly years: number[];
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [saving, setSaving] = useState(false);
  const { year } = settings;
  const sameYear = year === initialOverview.year;

  const { data: overview, mutate } = useSWR<ServedOverview>(
    `/api/admin/year-in-review/overview?year=${year}`,
    {
      fallbackData: sameYear ? initialOverview : undefined,
      refreshInterval: (latest) =>
        isWorking(latest) ? ACTIVE_POLL_MS : IDLE_POLL_MS,
    },
  );

  // Roll back if the save fails; the panel says what changed when it lands.
  const save = async (next: YearInReviewSettings) => {
    const previous = settings;
    setSettings(next);
    setSaving(true);
    try {
      await fetchJson("/api/admin/year-in-review", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      return true;
    } catch {
      setSettings(previous);
      toast.error("Couldn't save. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <ReleasePanel
        settings={settings}
        years={years}
        people={overview?.people ?? null}
        made={
          overview ? overview.counts.READY + overview.counts.OUTDATED : null
        }
        saving={saving}
        onSave={save}
      />
      {overview && (
        <RenderingPanel
          overview={overview}
          onChange={(optimistic) =>
            optimistic
              ? mutate({ ...overview, ...optimistic }, { revalidate: true })
              : mutate()
          }
        />
      )}
      <PeoplePanel
        // A different year is a different list: start its filter afresh.
        key={year}
        year={year}
        overview={overview}
        initialFilter={
          sameYear ? initialFilter : { state: null, query: "", page: 1 }
        }
        initialPeople={sameYear ? initialPeople : undefined}
      />
    </div>
  );
}
