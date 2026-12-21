/**
 * Wraps a table-row checkbox in a larger click target and keeps the click
 * from reaching the row, which may have its own click handler (e.g. opening
 * the volunteer's profile).
 */
export function CheckboxCell({ children }: { children: React.ReactNode }) {
  return (
    <label
      className="-m-2 flex h-9 w-9 cursor-pointer items-center justify-center has-[:disabled]:cursor-not-allowed"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </label>
  );
}
