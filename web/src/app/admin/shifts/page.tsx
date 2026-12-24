import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { startOfDay, endOfDay } from "date-fns";
import {
  formatInNZT,
  toUTC,
  parseISOInNZT,
  getDSTTransitionInfo,
} from "@/lib/timezone";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Plus, Calendar, Mail, Megaphone } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PageContainer } from "@/components/page-container";
import { AdminPageWrapper } from "@/components/admin-page-wrapper";
import { ShiftLocationSelector } from "@/components/shift-location-selector";
import { ShiftCalendarWrapper } from "@/components/shift-calendar-wrapper";
import { ShiftsByTimeOfDay } from "@/components/shifts-by-time-of-day";
import {
  LocationOption,
  DEFAULT_LOCATION,
  getActiveLocationNames,
} from "@/lib/locations";
import { MealsServedInput } from "@/components/meals-served-input";
import { DeleteShiftsMenu } from "@/components/delete-shifts-menu";
import { ShiftDayThemeInput } from "@/components/shift-day-theme-input";
import { dayKeyToDbDate, isDayKey } from "@/lib/shift-day-themes";
import { DayLeadsInput } from "@/components/day-leads-input";
import { getDayLeadsEditorState } from "@/lib/day-leads.server";
import { dayOfWeekForDayKey } from "@/lib/day-leads";

export const metadata: Metadata = {
  title: "Manage Shifts",
};

interface AdminShiftsPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function AdminShiftsPage({
  searchParams,
}: AdminShiftsPageProps) {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const params = await searchParams;

  const LOCATIONS = await getActiveLocationNames();

  // Parse search parameters (handle dates consistently in NZ timezone)
  const today = formatInNZT(new Date(), "yyyy-MM-dd");
  // Anything that isn't a real day falls back to today
  const dateString =
    typeof params.date === "string" && isDayKey(params.date)
      ? params.date
      : today;
  const selectedLocation =
    (params.location as LocationOption) || DEFAULT_LOCATION;

  // Location names are free text (pop-up venues carry the whole event name), so
  // every link has to encode them rather than interpolate them into the query.
  const encodedLocation = encodeURIComponent(selectedLocation);

  // Parse the date string directly in NZ timezone to avoid local time confusion
  const selectedDateNZT = parseISOInNZT(dateString);
  const isToday = dateString === today;

  // Check for DST transition issues
  const dstInfo = getDSTTransitionInfo(selectedDateNZT);
  if (dstInfo.nearTransition && process.env.NODE_ENV === "development") {
    console.warn(`Admin Schedule: ${dstInfo.message}`, {
      date: dateString,
      dstInfo,
    });
  }

  // Fetch shifts for the selected date and location (using NZ timezone)
  // Calculate day boundaries in NZ timezone - selectedDateNZT is already in NZT
  const startOfDayNZ = startOfDay(selectedDateNZT);
  const endOfDayNZ = endOfDay(selectedDateNZT);

  // Convert TZDate objects to explicit UTC for reliable Prisma queries
  const startOfDayUTC = toUTC(startOfDayNZ);
  const endOfDayUTC = toUTC(endOfDayNZ);

  const allShifts = await prisma.shift.findMany({
    where: {
      location: selectedLocation,
      start: {
        gte: startOfDayUTC,
        lte: endOfDayUTC,
      },
    },
    include: {
      shiftType: true,
      placeholders: {
        select: {
          id: true,
          name: true,
          notes: true,
        },
        orderBy: { createdAt: "asc" },
      },
      signups: {
        where: {
          status: {
            in: [
              "CONFIRMED",
              "PENDING",
              "WAITLISTED",
              "REGULAR_PENDING",
              "NO_SHOW",
            ],
          },
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
              volunteerGrade: true,
              profilePhotoUrl: true,
              dateOfBirth: true,
              signups: {
                where: {
                  status: "CONFIRMED",
                },
                select: {
                  shift: {
                    select: {
                      end: true,
                    },
                  },
                },
              },
              adminNotes: {
                where: {
                  isArchived: false,
                },
                select: {
                  id: true,
                  content: true,
                  createdAt: true,
                  creator: {
                    select: {
                      name: true,
                      firstName: true,
                      lastName: true,
                    },
                  },
                },
                orderBy: {
                  createdAt: "desc",
                },
                take: 1,
              },
              customLabels: {
                include: {
                  label: true,
                  assignedBy: {
                    select: { name: true, firstName: true, lastName: true },
                  },
                },
                orderBy: {
                  assignedAt: "desc",
                },
              },
            },
          },
        },
      },
      _count: {
        select: {
          signups: {
            where: {
              status: "CONFIRMED",
            },
          },
        },
      },
    },
    orderBy: {
      start: "asc",
    },
  });

  const shifts = allShifts;

  const [dayTheme, dayLeads] = isDayKey(dateString)
    ? await Promise.all([
        prisma.shiftDayTheme.findUnique({
          where: {
            location_date: {
              location: selectedLocation,
              date: dayKeyToDbDate(dateString),
            },
          },
          select: { theme: true, closed: true },
        }),
        getDayLeadsEditorState(selectedLocation, dateString),
      ])
    : [null, null];

  // Get shift data for the calendar with location, capacity, and confirmed counts
  // Include past shifts for attendance tracking - show last 30 days + future shifts
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const allCalendarShifts = await prisma.shift.findMany({
    where: {
      start: {
        gte: thirtyDaysAgo,
      },
    },
    select: {
      start: true,
      location: true,
      capacity: true,
      shiftType: {
        select: {
          name: true,
        },
      },
      signups: {
        where: {
          status: "CONFIRMED",
        },
        select: {
          id: true,
        },
      },
      _count: {
        select: {
          placeholders: true,
        },
      },
    },
  });

  const calendarShifts = allCalendarShifts;

  // Create a mapping from shift ID to shift type name for backup preferences display
  const shiftIdToTypeName = new Map<string, string>();
  allShifts.forEach((shift) => {
    shiftIdToTypeName.set(shift.id, shift.shiftType.name);
  });

  // Process shifts into calendar-friendly format
  const shiftSummariesMap = new Map<
    string,
    {
      count: number;
      totalCapacity: number;
      totalConfirmed: number;
      locations: string[];
    }
  >();

  calendarShifts.forEach((shift) => {
    const dateKey = formatInNZT(shift.start, "yyyy-MM-dd");
    const location = shift.location || "Unknown";

    if (!shiftSummariesMap.has(dateKey)) {
      shiftSummariesMap.set(dateKey, {
        count: 0,
        totalCapacity: 0,
        totalConfirmed: 0,
        locations: [],
      });
    }

    const summary = shiftSummariesMap.get(dateKey)!;
    summary.count++;
    summary.totalCapacity += shift.capacity;
    summary.totalConfirmed += shift.signups.length + shift._count.placeholders;

    if (!summary.locations.includes(location)) {
      summary.locations.push(location);
    }
  });

  const processedShiftSummaries = Array.from(shiftSummariesMap.entries()).map(
    ([date, data]) => ({
      date,
      ...data,
    })
  );

  return (
    <AdminPageWrapper
      title="Restaurant Schedule"
      actions={
        <Button asChild size="sm" data-testid="create-shift-button">
          <Link href="/admin/shifts/new">
            <Plus className="h-4 w-4 mr-1.5" />
            Add Shift
          </Link>
        </Button>
      }
    >
      <PageContainer>
        {/* Success Messages */}
        {params.created && (
          <Alert className="mb-6 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800">
            <AlertDescription
              data-testid="shift-created-message"
              className="text-green-800 dark:text-green-200"
            >
              {Number(params.created) > 1
                ? `${params.created} shifts created successfully!`
                : "Shift created successfully!"}
            </AlertDescription>
          </Alert>
        )}
        {params.updated && (
          <Alert className="mb-6 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800">
            <AlertDescription
              data-testid="shift-updated-message"
              className="text-green-800 dark:text-green-200"
            >
              Shift updated successfully!
            </AlertDescription>
          </Alert>
        )}
        {params.deleted && (
          <Alert className="mb-6 bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800">
            <AlertDescription
              data-testid="shift-deleted-message"
              className="text-red-800 dark:text-red-200"
            >
              Shift deleted successfully! You can restore it for 30 days from the Delete menu.
            </AlertDescription>
          </Alert>
        )}
        {params.bulkDeleted && (
          <Alert className="mb-6 bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800">
            <AlertDescription
              data-testid="shifts-bulk-deleted-message"
              className="text-red-800 dark:text-red-200"
            >
              {params.bulkDeleted} shift{Number(params.bulkDeleted) !== 1 ? "s" : ""} deleted successfully! You can restore
              {Number(params.bulkDeleted) !== 1 ? " them" : " it"} for 30 days from
              the Delete menu.
            </AlertDescription>
          </Alert>
        )}

        {params.restored && (
          <Alert className="mb-6 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800">
            <AlertDescription
              data-testid="shifts-restored-message"
              className="text-green-800 dark:text-green-200"
            >
              {params.restored} shift{Number(params.restored) !== 1 ? "s" : ""}{" "}
              restored, with their signups.
            </AlertDescription>
          </Alert>
        )}

        {/* Arrived from a link (e.g. an old notification) to a shift that
            has since been deleted: /admin/shifts/[id] lands here. */}
        {params.missing && (
          <Alert className="mb-6 bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800">
            <AlertDescription
              data-testid="shift-missing-message"
              className="text-amber-800 dark:text-amber-200"
            >
              That shift no longer exists. It may have been deleted, so the
              roster is showing today instead.
            </AlertDescription>
          </Alert>
        )}

        {/* Toolbar — filters + quick actions on a single tray */}
        <div className="mb-8 flex flex-col gap-3 rounded-xl border bg-muted/40 p-2.5 shadow-sm 2xl:flex-row 2xl:items-center 2xl:justify-between">
          {/* Filters */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <ShiftCalendarWrapper
              selectedDate={selectedDateNZT}
              selectedLocation={selectedLocation}
              shiftSummaries={processedShiftSummaries}
            />
            <ShiftLocationSelector
              selectedLocation={selectedLocation}
              dateString={dateString}
              locations={LOCATIONS}
            />
          </div>

          {/* Quick actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant={isToday ? "default" : "outline"}
              size="sm"
              className="h-11"
              data-testid="today-button"
            >
              <Link
                href={`/admin/shifts?date=${today}&location=${encodedLocation}`}
              >
                <Calendar className="h-4 w-4 mr-2" />
                Today
              </Link>
            </Button>
            {shifts.length > 0 && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-11 bg-background"
                data-testid="send-shortage-email-button"
              >
                <Link
                  href={`/admin/notifications?date=${dateString}&location=${encodedLocation}`}
                >
                  <Mail className="h-4 w-4 mr-2" />
                  Shortage Email
                </Link>
              </Button>
            )}
            {shifts.length > 0 && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-11 bg-background"
                data-testid="announce-shifts-button"
              >
                <Link
                  href={`/admin/announcements?shiftIds=${shifts.map((s) => s.id).join(",")}`}
                >
                  <Megaphone className="h-4 w-4 mr-2" />
                  Announce
                </Link>
              </Button>
            )}
            <span
              aria-hidden
              className="mx-0.5 hidden h-7 w-px self-center bg-border sm:block"
            />
            <DeleteShiftsMenu
              shiftCount={shifts.length}
              volunteerCount={shifts.reduce(
                (sum, s) =>
                  sum +
                  s.signups.filter(
                    (signup) =>
                      signup.status !== "CANCELED" &&
                      signup.status !== "NO_SHOW"
                  ).length,
                0
              )}
              shiftTypes={shifts.map((s) => s.shiftType.name)}
              date={formatInNZT(selectedDateNZT, "EEEE, MMMM d, yyyy")}
              dateString={dateString}
              location={selectedLocation}
            />
          </div>
        </div>

        {/* Chef and FOH Manager - shown to volunteers on the calendar. Filled
            from the location's standard roster, changeable for this day.
            Keyed so switching day/location resets the editor's draft. */}
        {dayLeads && (
          <DayLeadsInput
            key={`day-leads|${dateString}|${selectedLocation}`}
            date={dateString}
            location={selectedLocation}
            weekdayLabel={formatInNZT(selectedDateNZT, "EEEE")}
            dayOfWeek={dayOfWeekForDayKey(dateString)}
            standard={dayLeads.standard}
            override={dayLeads.override}
            roster={dayLeads.roster}
            suggestions={dayLeads.suggestions}
          />
        )}

        {/* Day theme or closure - shown to volunteers beside the date.
            Available on empty days too, so special nights and closures can be
            announced before (or without) shifts. Keyed so switching
            day/location resets the editor's draft. */}
        {isDayKey(dateString) && (
          <ShiftDayThemeInput
            key={`${dateString}|${selectedLocation}`}
            date={dateString}
            location={selectedLocation}
            initial={
              dayTheme
                ? { theme: dayTheme.theme, closed: dayTheme.closed }
                : null
            }
            shiftCount={shifts.length}
          />
        )}

        {/* Shifts Display */}
        {shifts.length === 0 ? (
          <div className="rounded-xl border bg-card py-12 text-center shadow-sm">
            <div className="h-12 w-12 bg-muted dark:bg-muted/40 rounded-full flex items-center justify-center mx-auto mb-4">
              <Plus className="h-6 w-6 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold mb-2">No shifts scheduled</h3>
            <p className="text-muted-foreground mb-6">
              Get started by creating your first shift for{" "}
              {formatInNZT(selectedDateNZT, "EEEE, MMMM d, yyyy")} in{" "}
              {selectedLocation}.
            </p>
            <Button asChild size="sm" className="btn-primary">
              <Link href="/admin/shifts/new">
                <Plus className="h-4 w-4 mr-1.5" />
                Create First Shift
              </Link>
            </Button>
          </div>
        ) : (
          <ShiftsByTimeOfDay shifts={shifts} shiftIdToTypeName={shiftIdToTypeName} />
        )}

        {/* The day's report, below the roster so the roster stays the first
            thing on the page; it's filled in at the end of the day. Days
            without shifts offer it behind a prompt, for events and cafe days
            run without rostered shifts. Keyed so a new day or location never
            inherits the last one's figures. */}
        <div className="mt-8" data-testid="day-report-section">
          <MealsServedInput
            key={`day-report|${dateString}|${selectedLocation}`}
            date={dateString}
            location={selectedLocation}
            hasShifts={shifts.length > 0}
          />
        </div>
      </PageContainer>
    </AdminPageWrapper>
  );
}
