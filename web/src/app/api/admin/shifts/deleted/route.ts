import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { formatInNZT } from "@/lib/timezone";
import {
  RestoreError,
  restoreDeletedShifts,
  restoreWindowStart,
} from "@/lib/services/shift-deletion";

/** Deletions at one location that can still be undone, newest first. */
export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const location = new URL(request.url).searchParams.get("location");
  if (!location) {
    return NextResponse.json(
      { error: "Location parameter is required" },
      { status: 400 },
    );
  }

  const batches = await prisma.deletedShiftBatch.findMany({
    where: {
      location,
      restoredAt: null,
      deletedAt: { gte: restoreWindowStart() },
    },
    orderBy: { deletedAt: "desc" },
    select: {
      id: true,
      firstShiftStart: true,
      lastShiftStart: true,
      shiftCount: true,
      volunteerCount: true,
      deletedAt: true,
      snapshot: true,
    },
  });

  // Role names tell apart two deletions from the same day
  const shiftTypes = await prisma.shiftType.findMany({
    select: { id: true, name: true },
  });
  const typeNames = new Map(shiftTypes.map((type) => [type.id, type.name]));
  const rolesIn = (snapshot: unknown) => [
    ...new Set(
      (snapshot as { shifts: { shiftTypeId: string }[] }).shifts.flatMap(
        (shift) => typeNames.get(shift.shiftTypeId) ?? [],
      ),
    ),
  ];

  return NextResponse.json({
    batches: batches.map((batch) => ({
      id: batch.id,
      firstDate: formatInNZT(batch.firstShiftStart, "yyyy-MM-dd"),
      firstDateLabel: formatInNZT(batch.firstShiftStart, "EEE d MMM yyyy"),
      lastDateLabel: formatInNZT(batch.lastShiftStart, "EEE d MMM yyyy"),
      deletedAtLabel: formatInNZT(batch.deletedAt, "d MMM, h:mm a"),
      shiftCount: batch.shiftCount,
      volunteerCount: batch.volunteerCount,
      roles: rolesIn(batch.snapshot),
    })),
  });
}

/** Restore one deletion. */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const parsed = z
    .object({ batchId: z.string().min(1) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "batchId is required" }, { status: 400 });
  }

  try {
    return NextResponse.json(await restoreDeletedShifts(parsed.data.batchId));
  } catch (error) {
    if (error instanceof RestoreError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Error restoring deleted shifts:", error);
    return NextResponse.json(
      { error: "Failed to restore shifts" },
      { status: 500 },
    );
  }
}
