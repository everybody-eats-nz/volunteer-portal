import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import {
  createShiftConfirmedNotification,
  createWaitlistConfirmRequestNotification,
} from "@/lib/notifications";
import { getEmailService } from "@/lib/email-service";
import { formatInNZT } from "@/lib/timezone";
import { getLocationAddresses } from "@/lib/locations";
import { isFirstConfirmedShift } from "@/lib/shift-helpers";
import {
  buildOverlapMessage,
  findOverlappingSignup,
} from "@/lib/concurrent-shifts";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
  });

  if (!user || user.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: 403 }
    );
  }

  const { id: shiftId } = await params;

  try {
    const body = await req.json();
    const { volunteerId, status = "CONFIRMED", note } = body;

    if (!volunteerId) {
      return NextResponse.json(
        { error: "Volunteer ID is required" },
        { status: 400 }
      );
    }

    // Validate status
    if (status !== "CONFIRMED" && status !== "WAITLISTED") {
      return NextResponse.json(
        { error: "Status must be CONFIRMED or WAITLISTED" },
        { status: 400 }
      );
    }

    // Find the shift
    const shift = await prisma.shift.findUnique({
      where: { id: shiftId },
      include: {
        shiftType: true,
        signups: {
          where: {
            status: "CONFIRMED",
          },
        },
        _count: {
          select: { placeholders: true },
        },
      },
    });

    if (!shift) {
      return NextResponse.json({ error: "Shift not found" }, { status: 404 });
    }

    // Find the volunteer
    const volunteer = await prisma.user.findUnique({
      where: { id: volunteerId },
      select: {
        id: true,
        email: true,
        name: true,
        firstName: true,
        lastName: true,
        dateOfBirth: true,
      },
    });

    if (!volunteer) {
      return NextResponse.json(
        { error: "Volunteer not found" },
        { status: 404 }
      );
    }

    // Check if volunteer already has a signup for this shift
    const existingSignup = await prisma.signup.findUnique({
      where: {
        userId_shiftId: {
          userId: volunteer.id,
          shiftId: shift.id,
        },
      },
    });

    if (existingSignup) {
      // If the existing signup was canceled, delete it and allow re-assignment
      if (existingSignup.status === "CANCELED") {
        await prisma.signup.delete({
          where: { id: existingSignup.id },
        });
      } else {
        return NextResponse.json(
          {
            error: `Volunteer is already ${existingSignup.status.toLowerCase()} for this shift`,
          },
          { status: 400 }
        );
      }
    }

    // Check capacity (warn if over capacity for CONFIRMED assignments)
    const confirmedCount = shift.signups.length + shift._count.placeholders;
    const isOverCapacity = confirmedCount >= shift.capacity;

    // Refuse only a genuine double-booking. Volunteers may take several
    // shifts a day provided the times don't clash.
    const conflictingSignup = await findOverlappingSignup({
      userId: volunteer.id,
      shiftStart: shift.start,
      shiftEnd: shift.end,
      excludeShiftId: shift.id,
    });

    if (conflictingSignup && status === "CONFIRMED") {
      return NextResponse.json(
        {
          error: buildOverlapMessage({
            conflictingSignup,
            subject: "volunteer",
          }),
        },
        { status: 400 }
      );
    }

    // Create the signup (admin assignment bypasses auto-approval rules)
    const signup = await prisma.signup.create({
      data: {
        userId: volunteer.id,
        shiftId: shift.id,
        status: status,
        note: note || null,
        // Put there by the team, so they're asked whether they want to wait
        ...(status === "WAITLISTED" && { waitlistAddedByAdminAt: new Date() }),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            firstName: true,
            lastName: true,
          },
        },
        shift: {
          include: {
            shiftType: true,
          },
        },
      },
    });

    // Adding someone to a shift that has already started is record keeping,
    // so nobody is emailed or notified about it
    const hasStarted = shift.start <= new Date();

    // Send confirmation email if status is CONFIRMED (fire-and-forget with timeout)
    if (status === "CONFIRMED" && !hasStarted) {
      // Check if this is the volunteer's first confirmed shift
      const isFirstShift = await isFirstConfirmedShift(volunteer.id, shift.id);

      const emailService = getEmailService();
      const shiftDate = formatInNZT(shift.start, "EEEE d MMMM yyyy");
      const shiftTime = `${formatInNZT(shift.start, "h:mm a")} - ${formatInNZT(
        shift.end,
        "h:mm a"
      )}`;
      const locationAddresses = await getLocationAddresses();
      const fullAddress = shift.location
        ? locationAddresses[shift.location] || shift.location
        : "TBD";

      Promise.race([
        emailService.sendShiftConfirmationNotification({
          to: volunteer.email!,
          volunteerName:
            volunteer.name ||
            `${volunteer.firstName || ""} ${volunteer.lastName || ""}`.trim(),
          shiftName: shift.shiftType.name,
          shiftDate: shiftDate,
          shiftTime: shiftTime,
          location: fullAddress,
          shiftId: shift.id,
          shiftStart: shift.start,
          shiftEnd: shift.end,
          isFirstShift: isFirstShift,
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Email send timeout")), 10000)
        ),
      ]).catch((emailError) => {
        console.error("Error sending confirmation email:", emailError);
      });

      // Create in-app notification
      try {
        const shiftDate = new Intl.DateTimeFormat("en-NZ", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          timeZone: "Pacific/Auckland",
        }).format(shift.start);

        await createShiftConfirmedNotification(
          volunteer.id,
          shift.shiftType.name,
          shiftDate,
          shift.id
        );
      } catch (notificationError) {
        console.error(
          "Error creating confirmation notification:",
          notificationError
        );
      }
    }

    if (status === "WAITLISTED" && !hasStarted) {
      try {
        await createWaitlistConfirmRequestNotification(
          volunteer.id,
          shift.shiftType.name,
          new Intl.DateTimeFormat("en-NZ", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "Pacific/Auckland",
          }).format(shift.start),
          shift.id
        );
      } catch (notificationError) {
        console.error("Error creating waitlist notification:", notificationError);
      }

    }

    if (status === "WAITLISTED") {
      return NextResponse.json({
        ...signup,
        message: hasStarted
          ? "Added to the waitlist."
          : "Added to the waitlist. They've been asked to keep their place.",
        isOverCapacity: false,
      });
    }

    return NextResponse.json({
      ...signup,
      message: `Volunteer successfully assigned to shift${isOverCapacity && status === "CONFIRMED" ? " (shift is now over capacity)" : ""}`,
      isOverCapacity: isOverCapacity && status === "CONFIRMED",
    });
  } catch (error) {
    console.error("Admin assign volunteer error:", error);
    return NextResponse.json(
      { error: "Failed to assign volunteer to shift" },
      { status: 500 }
    );
  }
}
