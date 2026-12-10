import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { AdminPageWrapper } from "@/components/admin-page-wrapper";
import { PageContainer } from "@/components/page-container";
import { ServedAdmin } from "@/components/admin/year-in-review/served-admin";
import {
  getServedOverview,
  listServedPeople,
} from "@/lib/year-in-review-admin.server";
import { getServedEngagement } from "@/lib/year-in-review-engagement.server";
import { VIDEO_STATES, type VideoState } from "@/lib/year-in-review-batch";
import {
  getYearInReviewSettings,
  selectableYears,
} from "@/lib/year-in-review-settings";

export const metadata: Metadata = {
  title: "Served",
};

export default async function YearInReviewAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  // The people filter lives in the address, so Back from someone's video
  // lands on the same list.
  const params = await searchParams;
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : "";
  const state = one(params.state) as VideoState;
  const filter = {
    state: VIDEO_STATES.includes(state) ? state : null,
    query: one(params.q),
    page: Math.max(1, Number(one(params.page)) || 1),
  };

  const settings = await getYearInReviewSettings();
  const [overview, engagement, people] = await Promise.all([
    getServedOverview(settings.year),
    getServedEngagement(settings.year),
    listServedPeople({ year: settings.year, ...filter }),
  ]);

  return (
    <AdminPageWrapper
      title="Everybody Eats, Served"
      description="A video of each person's year at Everybody Eats, made to share on Instagram"
    >
      <PageContainer>
        <ServedAdmin
          initialSettings={settings}
          initialOverview={overview}
          initialEngagement={engagement}
          initialPeople={people}
          initialFilter={{ ...filter, page: people.page }}
          years={selectableYears()}
        />
      </PageContainer>
    </AdminPageWrapper>
  );
}
