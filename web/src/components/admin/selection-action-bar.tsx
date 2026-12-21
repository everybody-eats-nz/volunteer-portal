"use client";

import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The "N selected · Clear · <action>" bar for bulk actions on an admin table.
 * Sticky, so on a long page it rides along at the bottom of the screen
 * instead of pushing rows down when the first box is ticked; it only takes up
 * space below the table's footer. Place it as the table's last sibling.
 */
export function SelectionActionBar({
  selectedCount,
  onClear,
  children,
  testIdPrefix,
}: {
  selectedCount: number;
  onClear: () => void;
  /** The action button(s). */
  children: React.ReactNode;
  testIdPrefix: string;
}) {
  return (
    <AnimatePresence>
      {selectedCount > 0 && (
        <motion.div
          key="selection-action-bar"
          initial={{ opacity: 0, y: 12 }}
          animate={{
            opacity: 1,
            y: 0,
            transition: { duration: 0.2, ease: "easeOut" },
          }}
          exit={{
            opacity: 0,
            y: 12,
            transition: { duration: 0.14, ease: "easeIn" },
          }}
          className="pointer-events-none sticky bottom-4 z-30 flex justify-center pb-1"
        >
          <div
            role="region"
            aria-label="Selected volunteers"
            className="pointer-events-auto flex items-center gap-2 rounded-xl border bg-card py-2 pr-2 pl-4 shadow-lg"
            data-testid={`${testIdPrefix}-bulk-actions`}
          >
            <p
              className="mr-1 text-sm font-medium whitespace-nowrap tabular-nums"
              aria-live="polite"
              data-testid={`${testIdPrefix}-selected-count`}
            >
              {selectedCount} selected
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={onClear}
              data-testid={`${testIdPrefix}-clear-selection`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Clear
            </Button>
            {children}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
