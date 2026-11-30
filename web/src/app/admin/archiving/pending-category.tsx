"use client";

import { useCallback, useRef, useState } from "react";
import useSWR from "swr";
import { describeError, fetchJson } from "@/lib/swr";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { TableSkeleton } from "@/components/admin/admin-skeletons";
import { EmptyState } from "@/components/admin/empty-state";
import { CheckboxCell } from "@/components/admin/checkbox-cell";
import { SelectionActionBar } from "@/components/admin/selection-action-bar";
import {
  TablePageNav,
  describePageRange,
} from "@/components/admin/table-page-nav";
import {
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import type { ArchiveCategory } from "@/lib/archive-service";
import { BULK_ACTION_MAX_USERS } from "@/lib/bulk-user-ids-schema";
import { format, formatDistanceToNowStrict } from "date-fns";
import { volunteerProfileHref } from "@/lib/admin-navigation";

type PendingUser = {
  id: string;
  email: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  createdAt: string;
  migrationInvitationSentAt?: string | null;
  migrationInvitationCount?: number;
  effectiveLastActivityAt?: string | null;
  archiveWarningSentAt?: string | null;
};

type BulkResult = {
  succeeded: string[];
  skipped: string[];
  failed: Array<{ userId: string; message: string }>;
};

type ActionKind = "archive" | "warn" | "nudge";

/** Page sizes for the candidate list; the largest is one bulk request. */
const PAGE_SIZES = [25, 50, BULK_ACTION_MAX_USERS] as const;
const DEFAULT_PAGE_SIZE = 50;

function volunteers(count: number): string {
  return `${count} volunteer${count === 1 ? "" : "s"}`;
}

/** Button label for acting on several volunteers at once. */
function bulkLabel(kind: ActionKind, count: number): string {
  return kind === "archive"
    ? `Archive ${count}`
    : kind === "warn"
      ? `Send warning to ${count}`
      : `Send nudge to ${count}`;
}

/** What the confirm dialog asks, for one or many volunteers. */
function confirmTitle(kind: ActionKind, count: number): string {
  if (count === 1) {
    return kind === "archive"
      ? "Archive this volunteer?"
      : kind === "warn"
        ? "Send the warning email?"
        : "Send the nudge email?";
  }
  return kind === "archive"
    ? `Archive ${volunteers(count)}?`
    : kind === "warn"
      ? `Send the warning email to ${volunteers(count)}?`
      : `Send the nudge email to ${volunteers(count)}?`;
}

/** The success toast, using the same verb as the button that started it. */
function describeBulkResult(kind: ActionKind, result: BulkResult): string {
  const done = result.succeeded.length;
  const parts = [
    kind === "archive"
      ? `Archived ${volunteers(done)}`
      : `Sent the ${kind === "warn" ? "warning" : "nudge"} to ${volunteers(done)}`,
  ];
  if (result.skipped.length > 0) {
    parts.push(
      `${result.skipped.length} skipped because they no longer qualify`
    );
  }
  return `${parts.join(". ")}.`;
}

export function PendingCategory({
  category,
  description,
  action,
  onMutation,
}: {
  category: ArchiveCategory;
  description: string;
  action: {
    label: string;
    kind: ActionKind;
    reason?: string;
  };
  onMutation: () => void;
}) {
  const [workingUserId, setWorkingUserId] = useState<string | null>(null);
  const [confirmUser, setConfirmUser] = useState<PendingUser | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkWorking, setBulkWorking] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);

  const {
    data,
    isValidating: loading,
    mutate: refreshUsers,
  } = useSWR<{ users: PendingUser[] }>(
    `/api/admin/archiving/pending?category=${category}`,
    {
      onError: (e) =>
        toast.error(describeError(e, "Failed to load candidates")),
    }
  );
  const users = data?.users ?? null;

  // Paged on the client: the API returns the whole (oldest-first) list, and
  // acting on rows shrinks it, so the page is clamped rather than stored
  // past the end.
  const totalCount = users?.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageUsers =
    users?.slice((currentPage - 1) * pageSize, currentPage * pageSize) ?? [];

  // Only rows on screen count as selected, so acted-on (now gone) rows drop
  // out on their own after a refresh.
  const selectedUsers = pageUsers.filter((u) => selectedIds.has(u.id));
  const selectedCount = selectedUsers.length;
  const allOnPageSelected =
    pageUsers.length > 0 && selectedCount === pageUsers.length;

  const clearSelection = () => setSelectedIds(new Set());

  const toggleUser = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleAllOnPage = (checked: boolean) => {
    setSelectedIds(checked ? new Set(pageUsers.map((u) => u.id)) : new Set());
  };

  // Selection belongs to the page being viewed. The page buttons sit below
  // the table, so bring the new page's first rows back into view.
  const goToPage = (next: number) => {
    setPage(next);
    clearSelection();
    const table = tableRef.current;
    if (table && table.getBoundingClientRect().top < 0) {
      table.scrollIntoView({ block: "start" });
    }
  };

  const changePageSize = (value: string) => {
    setPageSize(Number(value));
    setPage(1);
    clearSelection();
  };

  const runAction = useCallback(
    async (user: PendingUser) => {
      setConfirmUser(null);
      setWorkingUserId(user.id);
      try {
        const body: Record<string, string> = {
          action: action.kind,
          userId: user.id,
        };
        if (action.reason) body.reason = action.reason;

        const res = await fetch("/api/admin/archiving/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Action failed");
        }
        toast.success(
          action.kind === "archive"
            ? "User archived"
            : action.kind === "warn"
            ? "Warning email sent"
            : "Nudge email sent"
        );
        await refreshUsers();
        onMutation();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Action failed");
      } finally {
        setWorkingUserId(null);
      }
    },
    [action, refreshUsers, onMutation]
  );

  const runBulkAction = async () => {
    setBulkWorking(true);
    try {
      const result = await fetchJson<BulkResult>("/api/admin/archiving/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk",
          category,
          userIds: selectedUsers.map((u) => u.id),
        }),
      });

      if (result.failed.length > 0) {
        const failedEmails = result.failed
          .map((f) => users?.find((u) => u.id === f.userId)?.email ?? f.userId)
          .join(", ");
        toast.error(
          `${describeBulkResult(action.kind, result)} ${result.failed.length} failed: ${failedEmails}. Try those again.`
        );
      } else {
        toast.success(describeBulkResult(action.kind, result));
      }
      setBulkOpen(false);
      clearSelection();
      await refreshUsers();
      onMutation();
    } catch (e) {
      toast.error(describeError(e, "That didn't go through. Try again."));
    } finally {
      setBulkWorking(false);
    }
  };

  const displayName = (u: PendingUser) =>
    u.name ||
    [u.firstName, u.lastName].filter(Boolean).join(" ") ||
    u.email.split("@")[0];

  return (
    <Card data-testid={`pending-${category}-card`}>
      <CardHeader className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div>
          <CardTitle>{action.label} — candidates</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refreshUsers()}
          disabled={loading}
          data-testid={`pending-${category}-refresh`}
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {users === null ? (
          <div aria-busy="true" className="overflow-hidden rounded-lg border">
            <span className="sr-only" role="status">
              Loading pending volunteers
            </span>
            <TableSkeleton
              card={false}
              rows={6}
              columns={["w-40", "w-24", "w-24", "w-20"]}
              avatar
              actions
            />
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Nothing pending here"
            description="Ka pai! Every volunteer in this group is up to date."
            className="rounded-lg border border-dashed py-10"
            data-testid={`pending-${category}-empty`}
          />
        ) : (
          <>
            <div
              ref={tableRef}
              className="scroll-mt-4 overflow-hidden rounded-lg border"
            >
              <Table data-testid={`pending-${category}-table`}>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 pr-0">
                      <CheckboxCell>
                        <Checkbox
                          checked={
                            allOnPageSelected
                              ? true
                              : selectedCount > 0
                                ? "indeterminate"
                                : false
                          }
                          onCheckedChange={(value) => toggleAllOnPage(!!value)}
                          disabled={bulkWorking}
                          aria-label="Select all volunteers on this page"
                          title="Select all volunteers on this page"
                          data-testid={`pending-${category}-select-all`}
                        />
                      </CheckboxCell>
                    </TableHead>
                    <TableHead>Volunteer</TableHead>
                    <TableHead>Signed up</TableHead>
                    {category.startsWith("inactive") && (
                      <>
                        <TableHead>Last activity</TableHead>
                        <TableHead>Inactive for</TableHead>
                        <TableHead>Warning sent</TableHead>
                      </>
                    )}
                    {category === "never-migrated" && (
                      <TableHead>Invite sent</TableHead>
                    )}
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageUsers.map((u) => (
                    <TableRow
                      key={u.id}
                      data-state={selectedIds.has(u.id) ? "selected" : undefined}
                      data-testid={`pending-${category}-row-${u.id}`}
                    >
                      <TableCell className="w-12 pr-0">
                        <CheckboxCell>
                          <Checkbox
                            checked={selectedIds.has(u.id)}
                            onCheckedChange={(value) =>
                              toggleUser(u.id, !!value)
                            }
                            disabled={bulkWorking}
                            aria-label={`Select ${displayName(u)}`}
                            data-testid={`pending-${category}-select-${u.id}`}
                          />
                        </CheckboxCell>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <Link
                            href={volunteerProfileHref(u.id, "/admin/archiving")}
                            className="font-medium hover:underline inline-flex items-center gap-1"
                          >
                            {displayName(u)}
                            <ExternalLink
                              className="h-3 w-3 opacity-60"
                              aria-hidden="true"
                            />
                          </Link>
                          <span className="text-xs text-muted-foreground">
                            {u.email}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {format(new Date(u.createdAt), "dd MMM yyyy")}
                      </TableCell>
                      {category.startsWith("inactive") && (
                        <>
                          <TableCell className="text-sm">
                            {u.effectiveLastActivityAt ? (
                              format(
                                new Date(u.effectiveLastActivityAt),
                                "dd MMM yyyy"
                              )
                            ) : (
                              <span className="text-muted-foreground">
                                Never
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {u.effectiveLastActivityAt
                              ? formatDistanceToNowStrict(
                                  new Date(u.effectiveLastActivityAt),
                                  { addSuffix: true }
                                )
                              : "—"}
                          </TableCell>
                          <TableCell>
                            {u.archiveWarningSentAt ? (
                              <Badge variant="secondary">
                                {format(
                                  new Date(u.archiveWarningSentAt),
                                  "dd MMM yyyy"
                                )}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                —
                              </span>
                            )}
                          </TableCell>
                        </>
                      )}
                      {category === "never-migrated" && (
                        <TableCell className="text-sm">
                          {u.migrationInvitationSentAt ? (
                            <div className="flex flex-col">
                              <span>
                                {format(
                                  new Date(u.migrationInvitationSentAt),
                                  "dd MMM yyyy"
                                )}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                ×{u.migrationInvitationCount ?? 0}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Never
                            </span>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant={
                            action.kind === "archive" ? "destructive" : "default"
                          }
                          disabled={workingUserId === u.id || bulkWorking}
                          onClick={() => setConfirmUser(u)}
                          data-testid={`pending-${category}-action-${u.id}`}
                        >
                          {workingUserId === u.id ? "Working…" : action.label}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4">
              <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2">
                <p
                  className="text-sm text-muted-foreground"
                  data-testid={`pending-${category}-range`}
                >
                  {describePageRange(
                    currentPage,
                    pageSize,
                    totalCount,
                    "volunteers"
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-sm whitespace-nowrap text-muted-foreground">
                    Items per page:
                  </span>
                  <Select
                    value={String(pageSize)}
                    onValueChange={changePageSize}
                  >
                    <SelectTrigger
                      className="w-[76px]"
                      size="sm"
                      aria-label="Items per page"
                      data-testid={`pending-${category}-page-size`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAGE_SIZES.map((size) => (
                        <SelectItem key={size} value={String(size)}>
                          {size}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <TablePageNav
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={goToPage}
                label="Candidate pages"
                testIdPrefix={`pending-${category}`}
              />
            </div>

            <SelectionActionBar
              selectedCount={selectedCount}
              onClear={clearSelection}
              testIdPrefix={`pending-${category}`}
            >
              <Button
                size="sm"
                variant={action.kind === "archive" ? "destructive" : "default"}
                onClick={() => setBulkOpen(true)}
                data-testid={`pending-${category}-bulk-action`}
              >
                {bulkLabel(action.kind, selectedCount)}
              </Button>
            </SelectionActionBar>
          </>
        )}
      </CardContent>

      <AlertDialog
        open={confirmUser !== null}
        onOpenChange={(open) => !open && setConfirmUser(null)}
      >
        <AlertDialogContent data-testid={`pending-${category}-confirm-dialog`}>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmTitle(action.kind, 1)}</AlertDialogTitle>
            <AlertDialogDescription>
              {action.kind === "archive"
                ? `Archive ${confirmUser?.email}? They'll be soft-archived and asked to reactivate on next login.`
                : action.kind === "warn"
                ? `Send the 11-month warning email to ${confirmUser?.email}?`
                : `Send the first-shift nudge email to ${confirmUser?.email}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmUser && runAction(confirmUser)}
              className={
                action.kind === "archive"
                  ? buttonVariants({ variant: "destructive" })
                  : undefined
              }
              data-testid={`pending-${category}-confirm-button`}
            >
              {action.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* A plain Dialog, not an AlertDialog: it stays open while the batch
          runs, so the admin sees it finish instead of a silent close. */}
      <Dialog
        open={bulkOpen}
        onOpenChange={(open) => !bulkWorking && setBulkOpen(open)}
      >
        <DialogContent
          className="sm:max-w-lg"
          data-testid={`pending-${category}-bulk-dialog`}
        >
          <DialogHeader>
            <DialogTitle>{confirmTitle(action.kind, selectedCount)}</DialogTitle>
            <DialogDescription>
              {action.kind === "archive"
                ? "They'll be soft-archived and asked to reactivate on their next login."
                : action.kind === "warn"
                  ? "Each gets the 11-month warning email with a one-click link to stay active. Emails can't be unsent."
                  : "Each gets the first-shift nudge email. Emails can't be unsent."}{" "}
              Anyone who no longer qualifies is skipped.
            </DialogDescription>
          </DialogHeader>

          <ul
            className="max-h-56 divide-y overflow-y-auto rounded-md border text-sm"
            aria-label="Selected volunteers"
            data-testid={`pending-${category}-bulk-list`}
          >
            {selectedUsers.map((u) => (
              <li
                key={u.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2"
              >
                <span className="font-medium">{displayName(u)}</span>
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {u.email}
                </span>
              </li>
            ))}
          </ul>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkOpen(false)}
              disabled={bulkWorking}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={action.kind === "archive" ? "destructive" : "default"}
              onClick={runBulkAction}
              disabled={bulkWorking || selectedCount === 0}
              data-testid={`pending-${category}-bulk-confirm`}
            >
              {bulkWorking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {action.kind === "archive" ? "Archiving…" : "Sending…"}
                </>
              ) : (
                bulkLabel(action.kind, selectedCount)
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
