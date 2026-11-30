"use client";

import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
  SortingState,
  RowSelectionState,
} from "@tanstack/react-table";
import { useState, useEffect } from "react";
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Mail,
  Calendar,
  Shield,
  Users,
  ChevronRight,
  Trash2,
  MoreHorizontal,
  GitMerge,
  Archive,
  ArchiveRestore,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type VolunteerGrade, type ArchiveReason } from "@/generated/client";
import { DeleteUserDialog } from "@/components/delete-user-dialog";
import { MergeUserDialog } from "@/components/merge-user-dialog";
import { ArchiveUserDialog } from "@/components/archive-user-dialog";
import { ReactivateUserDialog } from "@/components/reactivate-user-dialog";
import { BulkArchiveUsersDialog } from "@/components/bulk-archive-users-dialog";
import {
  TablePageNav,
  describePageRange,
} from "@/components/admin/table-page-nav";
import { SelectionActionBar } from "@/components/admin/selection-action-bar";
import { CheckboxCell } from "@/components/admin/checkbox-cell";
import { TableSkeleton } from "@/components/loading-skeleton";
import { volunteerProfileHref } from "@/lib/admin-navigation";
import { cn } from "@/lib/utils";

export interface User {
  id: string;
  email: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  profilePhotoUrl: string | null;
  role: "ADMIN" | "VOLUNTEER";
  volunteerGrade: VolunteerGrade;
  completedShiftAdjustment: number;
  createdAt: Date;
  archivedAt?: Date | null;
  archiveReason?: ArchiveReason | null;
  _count: {
    signups: number;
  };
}

interface UsersDataTableProps {
  users: User[];
  currentPage: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  sortBy: string;
  sortOrder: "asc" | "desc";
}

function getUserInitials(user: User): string {
  if (user.name) {
    return user.name
      .split(" ")
      .map((name) => name.charAt(0))
      .join("")
      .substring(0, 2)
      .toUpperCase();
  }
  if (user.firstName || user.lastName) {
    return `${user.firstName?.charAt(0) || ""}${
      user.lastName?.charAt(0) || ""
    }`.toUpperCase();
  }
  return user.email.charAt(0).toUpperCase();
}

function getDisplayName(user: User): string {
  if (user.name) return user.name;
  if (user.firstName || user.lastName) {
    return `${user.firstName || ""} ${user.lastName || ""}`.trim();
  }
  return user.email;
}

/** Bulk selection exists to archive, so only active volunteers can be ticked. */
export function canBulkArchive(user: User): boolean {
  return user.role === "VOLUNTEER" && !user.archivedAt;
}

export const columns: ColumnDef<User>[] = [
  {
    id: "select",
    header: ({ table }) => {
      const selectable = table
        .getRowModel()
        .rows.some((row) => row.getCanSelect());
      return (
        <CheckboxCell>
          <Checkbox
            checked={
              table.getIsAllRowsSelected()
                ? true
                : table.getIsSomeRowsSelected()
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={(value) => table.toggleAllRowsSelected(!!value)}
            disabled={!selectable}
            aria-label="Select all volunteers on this page"
            title={
              selectable
                ? "Select all volunteers on this page"
                : "No active volunteers on this page to select"
            }
            data-testid="users-select-all"
          />
        </CheckboxCell>
      );
    },
    cell: ({ row }) => {
      const user = row.original;
      const canSelect = row.getCanSelect();
      return (
        <CheckboxCell>
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            disabled={!canSelect}
            aria-label={`Select ${getDisplayName(user)}`}
            title={
              canSelect
                ? undefined
                : user.archivedAt
                  ? "Already archived"
                  : "Admins can't be archived"
            }
            data-testid={`user-select-${user.id}`}
          />
        </CheckboxCell>
      );
    },
    enableSorting: false,
  },
  {
    accessorKey: "user",
    header: ({ column }) => {
      const isSorted = column.getIsSorted();
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          className="p-0 h-auto font-medium cursor-pointer"
        >
          User
          {isSorted === "asc" ? (
            <ArrowUp className="ml-2 h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : isSorted === "desc" ? (
            <ArrowDown className="ml-2 h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : (
            <ArrowUpDown className="ml-2 h-4 w-4 opacity-50" />
          )}
        </Button>
      );
    },
    cell: ({ row }) => {
      const user = row.original;
      const displayName = getDisplayName(user);
      return (
        <div className="flex items-center gap-3">
          <Avatar className="h-10 w-10 shadow-sm">
            <AvatarImage src={user.profilePhotoUrl || ""} alt={displayName} />
            <AvatarFallback className="bg-primary-light text-primary-text font-semibold text-xs">
              {getUserInitials(user)}
            </AvatarFallback>
          </Avatar>
          <div>
            <div
              className="font-medium text-sm flex items-center gap-2"
              data-testid={`user-name-${user.id}`}
            >
              <span
                className={
                  user.archivedAt ? "text-muted-foreground line-through" : ""
                }
              >
                {displayName}
              </span>
              {user.archivedAt && (
                <Badge
                  variant="outline"
                  className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200 font-medium"
                  data-testid={`user-archived-badge-${user.id}`}
                >
                  <Archive className="h-3 w-3 mr-1" />
                  Archived
                </Badge>
              )}
            </div>
            <div
              className="text-xs text-muted-foreground flex items-center gap-1"
              data-testid={`user-email-${user.id}`}
            >
              <Mail className="h-3 w-3" />
              <a
                href={`mailto:${user.email}`}
                className="hover:text-foreground hover:underline transition-colors"
                onClick={(e) => e.stopPropagation()}
              >
                {user.email}
              </a>
            </div>
          </div>
        </div>
      );
    },
    sortingFn: (rowA, rowB) => {
      const nameA = getDisplayName(rowA.original);
      const nameB = getDisplayName(rowB.original);
      return nameA.localeCompare(nameB);
    },
  },
  {
    accessorKey: "role",
    header: "Role",
    cell: ({ row }) => {
      const user = row.original;
      return (
        <Badge
          variant="outline"
          className={
            user.role === "ADMIN"
              ? "bg-gradient-to-r from-purple-50 to-violet-50 dark:from-purple-900/20 dark:to-violet-900/20 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 font-medium shadow-sm"
              : "bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 font-medium shadow-sm"
          }
          data-testid={`user-role-badge-${user.id}`}
        >
          {user.role === "ADMIN" ? (
            <>
              <Shield className="h-3 w-3 mr-1" />
              Admin
            </>
          ) : (
            <>
              <Users className="h-3 w-3 mr-1" />
              Volunteer
            </>
          )}
        </Badge>
      );
    },
  },
  {
    accessorKey: "phone",
    header: "Phone",
    cell: ({ row }) => {
      const phone = row.getValue("phone") as string | null;
      return phone ? (
        <a
          href={`tel:${phone}`}
          className="text-sm font-medium hover:text-foreground hover:underline transition-colors"
          onClick={(e) => e.stopPropagation()}
        >
          {phone}
        </a>
      ) : (
        <span className="text-xs text-muted-foreground">No phone</span>
      );
    },
  },
  {
    id: "signups",
    accessorKey: "_count.signups",
    header: ({ column }) => {
      const isSorted = column.getIsSorted();
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          className="p-0 h-auto font-medium cursor-pointer"
        >
          Shifts
          {isSorted === "asc" ? (
            <ArrowUp className="ml-2 h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : isSorted === "desc" ? (
            <ArrowDown className="ml-2 h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : (
            <ArrowUpDown className="ml-2 h-4 w-4 opacity-50" />
          )}
        </Button>
      );
    },
    cell: ({ row }) => {
      const count = row.original._count?.signups || 0;
      const adjustment = row.original.completedShiftAdjustment || 0;
      const total = count + adjustment;
      const user = row.original;
      return (
        <div
          className="text-sm font-medium text-center"
          data-testid={`user-shifts-count-${user.id}`}
        >
          {total}
          {adjustment !== 0 && (
            <span className="text-xs text-blue-600 dark:text-blue-400 ml-1">
              ({adjustment > 0 ? "+" : ""}{adjustment})
            </span>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: "createdAt",
    header: ({ column }) => {
      const isSorted = column.getIsSorted();
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          className="p-0 h-auto font-medium cursor-pointer"
        >
          Joined
          {isSorted === "asc" ? (
            <ArrowUp className="ml-2 h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : isSorted === "desc" ? (
            <ArrowDown className="ml-2 h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : (
            <ArrowUpDown className="ml-2 h-4 w-4 opacity-50" />
          )}
        </Button>
      );
    },
    cell: ({ row }) => {
      const createdAt = row.getValue("createdAt") as Date;
      return (
        <div className="flex items-center gap-1 text-sm">
          <Calendar className="h-3 w-3 text-muted-foreground" />
          {/* Relative time can tick over between SSR and hydration ("less
              than a minute ago" → "1 minute ago"), which is a hydration
              mismatch — keep whichever text the server rendered. */}
          <span className="font-medium" suppressHydrationWarning>
            {formatDistanceToNow(createdAt, { addSuffix: true })}
          </span>
        </div>
      );
    },
  },
  {
    id: "actions",
    header: "",
    cell: ({ row }) => {
      const user = row.original;
      return (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                data-testid={`user-actions-${user.id}`}
              >
                <MoreHorizontal className="h-4 w-4 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48" sideOffset={4}>
              <DropdownMenuItem asChild>
                <Link
                  href={volunteerProfileHref(user.id, "/admin/users")}
                  className="flex items-center gap-2"
                  data-testid={`view-user-${user.id}`}
                >
                  <ChevronRight className="h-4 w-4" />
                  View Details
                </Link>
              </DropdownMenuItem>
              <MergeUserDialog user={user}>
                <DropdownMenuItem
                  className="flex items-center gap-2"
                  onSelect={(e) => e.preventDefault()}
                  data-testid={`merge-user-${user.id}`}
                >
                  <GitMerge className="h-4 w-4" />
                  Merge with...
                </DropdownMenuItem>
              </MergeUserDialog>
              {!user.archivedAt && user.role === "VOLUNTEER" && (
                <ArchiveUserDialog user={user}>
                  <DropdownMenuItem
                    className="flex items-center gap-2 text-amber-700 dark:text-amber-400 focus:text-amber-700 dark:focus:text-amber-400 focus:bg-amber-50 dark:focus:bg-amber-950/30"
                    onSelect={(e) => e.preventDefault()}
                    data-testid={`archive-user-${user.id}`}
                  >
                    <Archive className="h-4 w-4" />
                    Archive volunteer
                  </DropdownMenuItem>
                </ArchiveUserDialog>
              )}
              {user.archivedAt && (
                <ReactivateUserDialog user={user}>
                  <DropdownMenuItem
                    className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 focus:text-emerald-700 dark:focus:text-emerald-400 focus:bg-emerald-50 dark:focus:bg-emerald-950/30"
                    onSelect={(e) => e.preventDefault()}
                    data-testid={`reactivate-user-${user.id}`}
                  >
                    <ArchiveRestore className="h-4 w-4" />
                    Reactivate user
                  </DropdownMenuItem>
                </ReactivateUserDialog>
              )}
              <DeleteUserDialog user={user}>
                <DropdownMenuItem
                  className="flex items-center gap-2 text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400 focus:bg-red-50 dark:focus:bg-red-900/20"
                  onSelect={(e) => e.preventDefault()}
                  data-testid={`delete-user-${user.id}`}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete User
                </DropdownMenuItem>
              </DeleteUserDialog>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      );
    },
  },
];

export function UsersDataTable({
  users,
  currentPage,
  pageSize,
  totalCount,
  totalPages,
  sortBy,
  sortOrder,
}: UsersDataTableProps) {
  const router = useRouter();

  // Initialize sorting state from URL params
  const [sorting, setSorting] = useState<SortingState>([
    { id: sortBy, desc: sortOrder === "desc" },
  ]);

  // Track loading state when sorting
  const [isLoading, setIsLoading] = useState(false);

  // Selection belongs to the page being viewed: new rows (another page, a
  // re-sort, a refresh after archiving) start with nothing ticked.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [selectionRows, setSelectionRows] = useState(users);
  if (selectionRows !== users) {
    setSelectionRows(users);
    setRowSelection({});
  }
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false);

  // Sync sorting state when URL params change
  useEffect(() => {
    setSorting([{ id: sortBy, desc: sortOrder === "desc" }]);
    // Clear loading state when new data arrives
    setIsLoading(false);
  }, [sortBy, sortOrder]);

  // Also clear loading state when users data changes
  useEffect(() => {
    setIsLoading(false);
  }, [users]);

  // TanStack Table's useReactTable returns non-memoizable functions, so the
  // React Compiler correctly bails out of optimizing this hook. That bailout
  // is expected here, not a defect.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: users,
    columns,
    onSortingChange: (updater) => {
      // Handle sorting change by updating URL params
      const newSorting =
        typeof updater === "function" ? updater(sorting) : updater;
      setSorting(newSorting);

      if (newSorting.length > 0) {
        // Set loading state when sorting changes
        setIsLoading(true);
        const searchParams = new URLSearchParams(window.location.search);
        searchParams.set("sortBy", newSorting[0].id);
        searchParams.set("sortOrder", newSorting[0].desc ? "desc" : "asc");
        searchParams.set("page", "1"); // Reset to page 1 when sorting changes
        router.push(`?${searchParams.toString()}`);
      }
    },
    getCoreRowModel: getCoreRowModel(),
    getRowId: (user) => user.id,
    enableRowSelection: (row) => canBulkArchive(row.original),
    onRowSelectionChange: setRowSelection,
    state: {
      sorting,
      rowSelection,
    },
    manualPagination: true,
    manualSorting: true,
    pageCount: totalPages,
  });

  const selectedUsers = table
    .getSelectedRowModel()
    .rows.map((row) => row.original);
  const selectedCount = selectedUsers.length;

  const handlePageChange = (newPage: number) => {
    const searchParams = new URLSearchParams(window.location.search);
    searchParams.set("page", newPage.toString());
    router.push(`?${searchParams.toString()}`);
  };

  const handlePageSizeChange = (newPageSize: string) => {
    const searchParams = new URLSearchParams(window.location.search);
    searchParams.set("pageSize", newPageSize);
    searchParams.set("page", "1"); // Reset to page 1 when changing page size
    router.push(`?${searchParams.toString()}`);
  };

  return (
    <div className="w-full" data-testid="users-datatable">
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        {isLoading ? (
          <div className="p-4" data-testid="users-table-loading">
            <TableSkeleton rows={pageSize} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    return (
                      <TableHead
                        key={header.id}
                        className={cn(
                          "px-4 py-3",
                          header.column.id === "select" && "w-12 pr-0"
                        )}
                      >
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows?.length ? (
                table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-state={row.getIsSelected() && "selected"}
                    className="cursor-pointer hover:bg-muted/50"
                    data-testid={`user-row-${row.original.id}`}
                    onClick={() =>
                      router.push(volunteerProfileHref(row.original.id, "/admin/users"))
                    }
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={cn(
                          "px-4 py-3",
                          cell.column.id === "select" && "w-12 pr-0"
                        )}
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="h-24 text-center"
                    data-testid="no-users-found"
                  >
                    No users found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4">
        <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2">
          <div className="text-sm text-muted-foreground">
            {totalCount > 0 ? (
              describePageRange(currentPage, pageSize, totalCount, "user(s)")
            ) : (
              "No users found"
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground whitespace-nowrap">
              Items per page:
            </span>
            <Select
              value={pageSize.toString()}
              onValueChange={handlePageSizeChange}
            >
              <SelectTrigger
                className="w-[70px]"
                size="sm"
                data-testid="page-size-selector"
              >
                <SelectValue placeholder={pageSize.toString()} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="20">20</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <TablePageNav
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={handlePageChange}
          label="Users table pages"
          testIdPrefix="users"
        />
      </div>

      <SelectionActionBar
        selectedCount={selectedCount}
        onClear={() => setRowSelection({})}
        testIdPrefix="users"
      >
        <Button
          size="sm"
          onClick={() => setBulkArchiveOpen(true)}
          className="bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-600"
          data-testid="users-bulk-archive"
        >
          <Archive className="h-4 w-4" aria-hidden="true" />
          Archive {selectedCount}
        </Button>
      </SelectionActionBar>

      <BulkArchiveUsersDialog
        users={selectedUsers}
        open={bulkArchiveOpen}
        onOpenChange={setBulkArchiveOpen}
        onArchived={() => {
          setRowSelection({});
          router.refresh();
        }}
      />
    </div>
  );
}
