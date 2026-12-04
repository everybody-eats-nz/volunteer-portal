"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarX2, ChevronDown, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteAllShiftsDialog } from "@/components/delete-all-shifts-dialog";
import { DeleteShiftsDateRangeDialog } from "@/components/delete-shifts-date-range-dialog";
import { RestoreShiftsDialog } from "@/components/restore-shifts-dialog";
import { parseISOInNZT } from "@/lib/timezone";

interface DeleteShiftsMenuProps {
  shiftCount: number;
  volunteerCount: number;
  shiftTypes: string[];
  date: string;
  dateString: string;
  location: string;
}

export function DeleteShiftsMenu({
  shiftCount,
  volunteerCount,
  shiftTypes,
  date,
  dateString,
  location,
}: DeleteShiftsMenuProps) {
  const router = useRouter();
  const [dayDialogOpen, setDayDialogOpen] = useState(false);
  const [rangeDialogOpen, setRangeDialogOpen] = useState(false);

  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);

  const showRestored = (restoredCount: number, restoredDate: string) => {
    const params = new URLSearchParams({
      restored: String(restoredCount),
      date: restoredDate,
      location,
    });
    router.push(`/admin/shifts?${params.toString()}`);
    router.refresh();
  };

  const redirectAfterDelete = (deletedCount: number) => {
    // Preserve current date and location filters when redirecting
    const params = new URLSearchParams({
      bulkDeleted: deletedCount.toString(),
      date: dateString,
      location,
    });
    const target = `/admin/shifts?${params.toString()}`;
    if (target === `${window.location.pathname}${window.location.search}`) {
      router.refresh();
    } else {
      router.push(target);
    }
  };

  const handleDeleteDay = async () => {
    const response = await fetch(
      `/api/admin/shifts/by-date?date=${dateString}&location=${encodeURIComponent(location)}`,
      {
        method: "DELETE",
      }
    );

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || "Failed to delete shifts");
    }

    const result = await response.json();
    redirectAfterDelete(result.deletedCount);
  };

  const handleDeleteRange = async (startDate: string, endDate: string) => {
    const response = await fetch(
      `/api/admin/shifts/by-date-range?startDate=${startDate}&endDate=${endDate}&location=${encodeURIComponent(location)}`,
      {
        method: "DELETE",
      }
    );

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || "Failed to delete shifts");
    }

    const result = await response.json();
    redirectAfterDelete(result.deletedCount);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-11 border-red-200 bg-background text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
            data-testid="delete-shifts-menu-button"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
            <ChevronDown className="ml-2 h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => setDayDialogOpen(true)}
            disabled={shiftCount === 0}
            className="text-red-600 focus:text-red-700 dark:text-red-400 dark:focus:text-red-300"
            data-testid="delete-all-shifts-menu-item"
          >
            <Trash2 className="h-4 w-4" />
            All shifts for this day
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => setRangeDialogOpen(true)}
            className="text-red-600 focus:text-red-700 dark:text-red-400 dark:focus:text-red-300"
            data-testid="delete-date-range-menu-item"
          >
            <CalendarX2 className="h-4 w-4" />
            Shifts in a date range...
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => setRestoreDialogOpen(true)}
            data-testid="restore-shifts-menu-item"
          >
            <RotateCcw className="h-4 w-4" />
            Restore deleted shifts...
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DeleteAllShiftsDialog
        open={dayDialogOpen}
        onOpenChange={setDayDialogOpen}
        shiftCount={shiftCount}
        volunteerCount={volunteerCount}
        shiftTypes={shiftTypes}
        date={date}
        location={location}
        onDelete={handleDeleteDay}
      />
      <RestoreShiftsDialog
        open={restoreDialogOpen}
        onOpenChange={setRestoreDialogOpen}
        location={location}
        onRestored={showRestored}
      />
      <DeleteShiftsDateRangeDialog
        open={rangeDialogOpen}
        onOpenChange={setRangeDialogOpen}
        location={location}
        defaultMonth={parseISOInNZT(dateString)}
        onDelete={handleDeleteRange}
      />
    </>
  );
}
