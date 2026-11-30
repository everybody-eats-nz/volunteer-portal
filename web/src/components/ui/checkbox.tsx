"use client";

import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      "peer h-4 w-4 shrink-0 rounded-[4px] border border-forest-500/40 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-forest-500 data-[state=checked]:bg-forest-500 data-[state=checked]:text-cream-50 data-[state=indeterminate]:border-forest-500 data-[state=indeterminate]:bg-forest-500 data-[state=indeterminate]:text-cream-50 dark:border-cream-50/30 dark:data-[state=checked]:border-forest-300 dark:data-[state=checked]:bg-forest-300 dark:data-[state=checked]:text-forest-800 dark:data-[state=indeterminate]:border-forest-300 dark:data-[state=indeterminate]:bg-forest-300 dark:data-[state=indeterminate]:text-forest-800",
      className
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator
      className={cn("group flex items-center justify-center text-current")}
    >
      {/* Radix renders the indicator for both checked and indeterminate;
          a "some selected" header box shows a dash instead of a tick. */}
      <Check className="h-3.5 w-3.5 group-data-[state=indeterminate]:hidden" />
      <Minus className="hidden h-3.5 w-3.5 group-data-[state=indeterminate]:block" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };