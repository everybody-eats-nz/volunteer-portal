interface PastShiftsToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

/**
 * Opt-in for backfilling shifts that have already happened. Submits as
 * `allowPast`; the server refuses past shifts without it.
 */
export function PastShiftsToggle({
  checked,
  onChange,
  label,
}: PastShiftsToggleProps) {
  return (
    <label
      className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-checked:border-forest-500 has-checked:bg-forest-500/5 dark:has-checked:bg-forest-500/15"
      data-testid="past-shifts-toggle"
    >
      <input
        type="checkbox"
        name="allowPast"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-forest-500"
      />
      <span>
        <span className="block text-sm font-medium text-foreground">
          {label}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          For fixing records. Regular volunteers aren&apos;t added
          automatically, and adding people afterwards doesn&apos;t email them.
        </span>
      </span>
    </label>
  );
}
