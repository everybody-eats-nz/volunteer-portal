import {
  AdminPageSkeleton,
  SkeletonCard,
  SkeletonCardHeader,
  TableSkeleton,
} from "@/components/admin/admin-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function YearInReviewAdminLoading() {
  return (
    <AdminPageSkeleton
      title="Everybody Eats, Served"
      description="A video of each person's year at Everybody Eats, made to share on Instagram"
    >
      {/* Release */}
      <SkeletonCard className="flex flex-col gap-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-6 px-6">
          <div className="space-y-3">
            <Skeleton className="h-6 w-64 max-w-full" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <Skeleton className="h-9 w-56 rounded-full" />
        </div>
      </SkeletonCard>
      {/* How it's landing */}
      <SkeletonCard className="flex flex-col gap-6 py-6">
        <div className="space-y-4 px-6">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-12 w-80 max-w-full" />
          <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <Skeleton className="h-56 w-full rounded-xl" />
            <Skeleton className="h-56 w-full rounded-xl" />
          </div>
        </div>
      </SkeletonCard>
      {/* Making the videos */}
      <SkeletonCard className="flex flex-col gap-6 py-6">
        <SkeletonCardHeader titleWidth="w-48" />
        <div className="space-y-4 px-6">
          <Skeleton className="h-12 w-full rounded-xl" />
          <div className="grid gap-6 lg:grid-cols-2">
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="h-44 w-full rounded-xl" />
          </div>
        </div>
      </SkeletonCard>
      {/* Everyone's video */}
      <SkeletonCard className="flex flex-col gap-6 py-6">
        <SkeletonCardHeader titleWidth="w-56" />
        <div className="space-y-4 px-6">
          <Skeleton className="h-3 w-full rounded-full" />
          <TableSkeleton rows={6} card={false} />
        </div>
      </SkeletonCard>
    </AdminPageSkeleton>
  );
}
