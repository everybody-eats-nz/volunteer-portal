"use client";

import { useEffect, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";

interface DeletedBatch {
  id: string;
  firstDate: string;
  firstDateLabel: string;
  lastDateLabel: string;
  deletedAtLabel: string;
  shiftCount: number;
  volunteerCount: number;
  roles: string[];
}

interface RestoreShiftsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  location: string;
  onRestored: (shiftCount: number, firstDate: string) => void;
}

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

export function RestoreShiftsDialog({
  open,
  onOpenChange,
  location,
  onRestored,
}: RestoreShiftsDialogProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className="sm:max-w-lg"
        data-testid="restore-shifts-dialog"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Restore deleted shifts</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Shifts deleted from {location} in the last 30 days. Restoring brings
            back their signups too, without emailing or notifying anyone.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        {/* Mounted only while open, so the list is fetched fresh each time */}
        <DeletedBatchList
          location={location}
          onRestored={(count, date) => {
            onOpenChange(false);
            onRestored(count, date);
          }}
        />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function DeletedBatchList({
  location,
  onRestored,
}: Pick<RestoreShiftsDialogProps, "location" | "onRestored">) {
  const [batches, setBatches] = useState<DeletedBatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/shifts/deleted?location=${encodeURIComponent(location)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!cancelled) setBatches(data.batches);
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            "Couldn't load deleted shifts. Close this and try opening it again.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [location]);

  const restore = async (batch: DeletedBatch) => {
    setRestoringId(batch.id);
    setError(null);
    try {
      const response = await fetch("/api/admin/shifts/deleted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: batch.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      onRestored(data.shiftCount, batch.firstDate);
    } catch (restoreError) {
      setError(
        (restoreError instanceof Error && restoreError.message) ||
          "Failed to restore shifts",
      );
      setRestoringId(null);
    }
  };

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {!batches && !error && (
        <div className="flex justify-center py-8">
          <Loader2
            className="h-5 w-5 animate-spin text-muted-foreground"
            aria-label="Loading deleted shifts"
          />
        </div>
      )}
      {batches?.length === 0 && (
        <p
          className="py-6 text-center text-sm text-muted-foreground"
          data-testid="restore-shifts-empty"
        >
          Nothing to restore. Shifts you delete will show up here.
        </p>
      )}
      {batches && batches.length > 0 && (
        <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-xl border">
          {batches.map((batch) => (
            <li
              key={batch.id}
              className="flex items-center justify-between gap-3 p-3"
              data-testid="restore-shifts-item"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {batch.firstDateLabel === batch.lastDateLabel
                    ? batch.firstDateLabel
                    : `${batch.firstDateLabel} to ${batch.lastDateLabel}`}
                </p>
                <p className="text-sm">{batch.roles.join(", ")}</p>
                <p className="text-sm text-muted-foreground">
                  {plural(batch.shiftCount, "shift")},{" "}
                  {plural(batch.volunteerCount, "signup")}. Deleted{" "}
                  {batch.deletedAtLabel}
                </p>
              </div>
              <Button
                variant="outline"
                className="h-11 shrink-0"
                disabled={restoringId !== null}
                onClick={() => restore(batch)}
                data-testid="restore-shifts-button"
              >
                {restoringId === batch.id ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="mr-2 h-4 w-4" />
                )}
                Restore
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
