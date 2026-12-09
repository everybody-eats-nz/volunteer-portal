import {
  CircleCheck,
  CircleDashed,
  Clock,
  History,
  Loader2,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { StatusBadge } from "@/components/admin/status-badge";
import type { StatusTone } from "@/lib/status-styles";
import type { BatchScope, VideoState } from "@/lib/year-in-review-batch";

/**
 * How each video state reads on the admin page: its name, the status tone
 * for chips, and the solid colour of its slice of the coverage bar.
 */
export const STATE_META: Record<
  VideoState,
  {
    label: string;
    hint: string;
    tone: StatusTone;
    bar: string;
    icon: LucideIcon;
  }
> = {
  READY: {
    label: "Ready",
    hint: "Made and up to date",
    tone: "confirmed",
    bar: "bg-forest-500 dark:bg-forest-300",
    icon: CircleCheck,
  },
  OUTDATED: {
    label: "Out of date",
    hint: "Made before the latest design",
    tone: "pending",
    bar: "bg-amber-500 dark:bg-amber-400",
    icon: History,
  },
  RENDERING: {
    label: "Rendering",
    hint: "Being made now",
    tone: "waitlisted",
    bar: "bg-sky-600 dark:bg-sky-400",
    icon: Loader2,
  },
  QUEUED: {
    label: "Waiting",
    hint: "Next in line to be made",
    tone: "waitlisted",
    bar: "bg-sky-300 dark:bg-sky-700",
    icon: Clock,
  },
  FAILED: {
    label: "Failed",
    hint: "The last try went wrong",
    tone: "danger",
    bar: "bg-red-600 dark:bg-red-400",
    icon: TriangleAlert,
  },
  NONE: {
    label: "Not made",
    hint: "Made when they open theirs, or in a batch",
    tone: "neutral",
    bar: "bg-stone-300 dark:bg-white/20",
    icon: CircleDashed,
  },
};

/** Who each kind of batch makes videos for. */
export const SCOPE_META: Record<
  BatchScope,
  { label: string; hint: string; phrase: string }
> = {
  MISSING: {
    label: "People without a video",
    hint: "Never made, or the last try failed",
    phrase: "people without a video",
  },
  OUTDATED: {
    label: "Videos made before the latest design",
    hint: "Made again so they match the current video",
    phrase: "out of date videos",
  },
  ALL: {
    label: "Everyone",
    hint: "Makes every video again, up to date or not",
    phrase: "everyone's video",
  },
};

export function VideoStateBadge({
  state,
  progress,
}: {
  readonly state: VideoState;
  /** 0-100, shown while rendering. */
  readonly progress?: number;
}) {
  const meta = STATE_META[state];
  const Icon = meta.icon;
  return (
    <StatusBadge tone={meta.tone} data-state={state}>
      <Icon
        aria-hidden
        className={
          state === "RENDERING" ? "motion-safe:animate-spin" : undefined
        }
      />
      {meta.label}
      {state === "RENDERING" && progress !== undefined && (
        <span className="tabular-nums">{progress}%</span>
      )}
    </StatusBadge>
  );
}

export const count = (n: number) => n.toLocaleString("en-NZ");

export const plural = (n: number, one: string, many: string) =>
  `${count(n)} ${n === 1 ? one : many}`;
