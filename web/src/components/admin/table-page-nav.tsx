"use client";

import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const numberFormat = new Intl.NumberFormat("en-NZ");

/**
 * First / Previous / Next / Last for a paged admin table. Labels collapse to
 * icons on narrow screens; the aria-labels keep them named either way.
 */
export function TablePageNav({
  currentPage,
  totalPages,
  onPageChange,
  label,
  testIdPrefix,
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Names the nav landmark, e.g. "Users table pages". */
  label: string;
  /** Prefix for the buttons' test ids, e.g. "users" gives "users-last-page". */
  testIdPrefix: string;
}) {
  const lastPage = Math.max(totalPages, 1);
  const atStart = currentPage <= 1;
  const atEnd = currentPage >= lastPage;

  return (
    <nav className="flex items-center gap-2" aria-label={label}>
      <p className="mr-1 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        Page {numberFormat.format(currentPage)} of{" "}
        {numberFormat.format(lastPage)}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onPageChange(1)}
        disabled={atStart}
        aria-label="First page"
        data-testid={`${testIdPrefix}-first-page`}
      >
        <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">First</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={atStart}
        aria-label="Previous page"
        data-testid={`${testIdPrefix}-prev-page`}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Previous</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={atEnd}
        aria-label="Next page"
        data-testid={`${testIdPrefix}-next-page`}
      >
        <span className="hidden sm:inline">Next</span>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onPageChange(lastPage)}
        disabled={atEnd}
        aria-label="Last page"
        data-testid={`${testIdPrefix}-last-page`}
      >
        <span className="hidden sm:inline">Last</span>
        <ChevronsRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </nav>
  );
}

/** "Showing 51 to 100 of 1,234 volunteers" for a paged table. */
export function describePageRange(
  page: number,
  pageSize: number,
  total: number,
  noun: string
): string {
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return `Showing ${numberFormat.format(from)} to ${numberFormat.format(to)} of ${numberFormat.format(total)} ${noun}`;
}
