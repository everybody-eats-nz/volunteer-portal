"use client";

import { useState } from "react";
import useSWR from "swr";
import { Archive, AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { describeImpact } from "@/components/archive-user-dialog";
import { describeError, fetchJson } from "@/lib/swr";
import type { ArchiveImpact } from "@/lib/archive-service";

export interface BulkArchiveUser {
  id: string;
  email: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
}

interface BulkArchiveUsersDialogProps {
  users: BulkArchiveUser[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the ids the server actually archived. */
  onArchived: (archivedIds: string[]) => void;
}

const NOTE_MAX_LENGTH = 500;
const IMPACT_URL = "/api/admin/users/bulk-archive/impact";

function displayName(user: BulkArchiveUser): string {
  return (
    user.name ||
    `${user.firstName || ""} ${user.lastName || ""}`.trim() ||
    user.email
  );
}

function volunteers(count: number): string {
  return `${count} volunteer${count === 1 ? "" : "s"}`;
}

export function BulkArchiveUsersDialog({
  users,
  open,
  onOpenChange,
  onArchived,
}: BulkArchiveUsersDialogProps) {
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const count = users.length;
  const userIds = users.map((u) => u.id);

  // Same tri-state as the single archive dialog: a failed preview still lets
  // the admin archive, but a slow one holds the button so the warning can't
  // be clicked straight past.
  const {
    data: impactData,
    error: impactError,
    isValidating: impactValidating,
  } = useSWR<{ impact: Record<string, ArchiveImpact> }>(
    open && count > 0 ? [IMPACT_URL, userIds.join(",")] : null,
    () =>
      fetchJson(IMPACT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds }),
      }),
    { keepPreviousData: true, revalidateOnFocus: false },
  );
  const impactStatus: "loading" | "ready" | "failed" = impactValidating
    ? "loading"
    : impactData
      ? "ready"
      : impactError
        ? "failed"
        : "loading";
  const impact = impactStatus === "ready" ? (impactData?.impact ?? {}) : {};
  const impactedCount = users.filter((u) => impact[u.id]).length;

  const handleOpenChange = (next: boolean) => {
    if (isSubmitting) return;
    onOpenChange(next);
    if (!next) {
      setNote("");
      setError("");
    }
  };

  const handleArchive = async () => {
    setIsSubmitting(true);
    setError("");
    try {
      const trimmed = note.trim();
      const res = await fetchJson<{ archived: string[]; skipped: number }>(
        "/api/admin/users/bulk-archive",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userIds,
            ...(trimmed ? { note: trimmed } : {}),
          }),
        },
      );

      const archivedCount = res.archived.length;
      if (res.skipped > 0) {
        toast.success(
          `Archived ${volunteers(archivedCount)}. ${res.skipped} skipped because they were already archived or are admins.`,
        );
      } else {
        toast.success(`Archived ${volunteers(archivedCount)}`);
      }
      setNote("");
      onArchived(res.archived);
      onOpenChange(false);
    } catch (err) {
      setError(
        describeError(err, "Couldn't archive these volunteers. Try again."),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="bulk-archive-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <Archive className="h-5 w-5" />
            Archive {volunteers(count)}
          </DialogTitle>
          <DialogDescription className="text-base">
            They will not be able to sign in, and they drop out of active
            volunteer counts. Their history, signups, and achievements stay
            intact, and you can reactivate any of them later.
          </DialogDescription>
        </DialogHeader>

        {impactedCount > 0 && (
          <div
            className="flex items-start gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-800/60 dark:bg-amber-950/40"
            data-testid="bulk-archive-impact"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700 dark:text-amber-300" />
            <p className="text-amber-900 dark:text-amber-100">
              {impactedCount === 1
                ? "1 of these volunteers is still booked."
                : `${impactedCount} of these volunteers are still booked.`}{" "}
              Archiving leaves their shifts and regular slots in place - cancel
              or reassign them first if someone else needs to cover.
            </p>
          </div>
        )}

        <ul
          className="max-h-56 divide-y overflow-y-auto rounded-md border text-sm"
          aria-label="Volunteers to archive"
          data-testid="bulk-archive-list"
        >
          {users.map((user) => {
            const summary = impact[user.id]
              ? describeImpact(impact[user.id])
              : null;
            return (
              <li key={user.id} className="px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{displayName(user)}</span>
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {user.email}
                  </span>
                </div>
                {summary && (
                  <p
                    className="mt-0.5 flex items-center gap-1 text-xs text-amber-800 dark:text-amber-200"
                    data-testid={`bulk-archive-impact-${user.id}`}
                  >
                    <AlertTriangle className="h-3 w-3 flex-shrink-0" />
                    Still has {summary}
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        <div className="space-y-2">
          <Label htmlFor="bulk-archive-note" className="text-sm font-medium">
            Note{" "}
            <span className="font-normal text-muted-foreground">
              (optional, saved against each volunteer)
            </span>
          </Label>
          <Textarea
            id="bulk-archive-note"
            placeholder="e.g. Archiving profiles older than 2019"
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX_LENGTH))}
            disabled={isSubmitting}
            rows={2}
            data-testid="bulk-archive-note-input"
          />
          <p className="text-right text-xs text-muted-foreground">
            {note.length}/{NOTE_MAX_LENGTH}
          </p>
        </div>

        {error && (
          <Alert
            className="border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/20"
            data-testid="bulk-archive-error"
          >
            <AlertDescription className="text-red-800 dark:text-red-300">
              {error}
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isSubmitting}
            data-testid="bulk-archive-cancel-button"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleArchive}
            disabled={isSubmitting || impactStatus === "loading"}
            className="bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-600"
            data-testid="bulk-archive-confirm-button"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Archiving…
              </>
            ) : impactStatus === "loading" ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Checking shifts…
              </>
            ) : (
              <>
                <Archive className="mr-2 h-4 w-4" />
                Archive {volunteers(count)}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
