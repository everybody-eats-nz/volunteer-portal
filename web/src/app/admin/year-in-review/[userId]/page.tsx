import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { UserRound } from "lucide-react";
import { authOptions } from "@/lib/auth-options";
import { AdminPageWrapper } from "@/components/admin-page-wrapper";
import { PageContainer } from "@/components/page-container";
import { Button } from "@/components/ui/button";
import { ServedPerson } from "@/components/admin/year-in-review/served-person";
import {
  resolveAdminBackLink,
  volunteerProfileHref,
} from "@/lib/admin-navigation";
import { getServedPerson } from "@/lib/year-in-review-admin.server";
import {
  getYearInReviewSettings,
  selectableYears,
} from "@/lib/year-in-review-settings";
import { getVolunteerYearInReview } from "@/lib/year-in-review.server";

export const metadata: Metadata = {
  title: "Served",
};

const LIST = { label: "Everybody Eats, Served", href: "/admin/year-in-review" };

/**
 * One person's video: watch it, download it or make it again, and see why
 * they got the twin they did.
 */
export default async function YearInReviewPersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const [{ userId }, query] = await Promise.all([params, searchParams]);
  const asked = Number(query.year);
  const year = selectableYears().includes(asked)
    ? asked
    : (await getYearInReviewSettings()).year;

  const [person, data] = await Promise.all([
    getServedPerson(userId, year),
    getVolunteerYearInReview(userId, year),
  ]);
  if (!person) notFound();

  const here = `/admin/year-in-review/${userId}?year=${year}`;

  return (
    <AdminPageWrapper
      title={person.name}
      description={`Their ${year}, served`}
      breadcrumbs={[resolveAdminBackLink(query.from, LIST)]}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href={volunteerProfileHref(userId, here)}>
            <UserRound aria-hidden />
            Volunteer profile
          </Link>
        </Button>
      }
    >
      <PageContainer>
        <ServedPerson
          userId={userId}
          year={year}
          name={person.name}
          state={person.state}
          renderedAt={person.renderedAt}
          error={person.error}
          data={data}
        />
      </PageContainer>
    </AdminPageWrapper>
  );
}
