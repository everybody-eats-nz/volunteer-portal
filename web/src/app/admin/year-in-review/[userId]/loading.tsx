import {
  AdminPageSkeleton,
  SkeletonCard,
} from "@/components/admin/admin-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function YearInReviewPersonLoading() {
  return (
    <AdminPageSkeleton
      title="Everybody Eats, Served"
      breadcrumbs={[
        { label: "Everybody Eats, Served", href: "/admin/year-in-review" },
      ]}
    >
      <SkeletonCard className="p-6">
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <Skeleton className="mx-auto aspect-[9/16] w-full max-w-[340px] rounded-[2rem] lg:mx-0" />
          <div className="space-y-4">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-40 w-full rounded-3xl" />
          </div>
        </div>
      </SkeletonCard>
    </AdminPageSkeleton>
  );
}
