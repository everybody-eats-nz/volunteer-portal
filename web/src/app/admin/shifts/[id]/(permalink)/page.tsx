import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { adminRosterHref, adminShiftHref } from "@/lib/admin-shift-links";

/**
 * Permanent link to one shift, used by admin notifications. It has no view of
 * its own: it sends the admin to the roster day and restaurant the shift sits
 * on now, with the shift's card highlighted, so a link stays right even after
 * the shift is moved to another day.
 */
export default async function AdminShiftPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // Rendered without the admin layout's guard, so refuse non-admins here
  // before the shift is looked up.
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect(`/login?callbackUrl=${encodeURIComponent(adminShiftHref(id))}`);
  }
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const shift = await prisma.shift.findUnique({
    where: { id },
    select: { id: true, start: true, location: true },
  });

  if (!shift) redirect("/admin/shifts?missing=1");

  redirect(adminRosterHref(shift, { highlight: true }));
}
