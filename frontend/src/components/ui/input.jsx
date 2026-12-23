import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const Input = forwardRef(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex min-h-11 w-full rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-2.5 font-mono text-sm text-[var(--rf-text)] placeholder:text-[var(--rf-text-subtle)] transition-[border-color,background-color] duration-100 focus-visible:outline-none focus-visible:border-[var(--rf-primary)] focus-visible:ring-2 focus-visible:ring-[var(--rf-primary-muted)] disabled:cursor-not-allowed disabled:opacity-50 lg:h-8 lg:min-h-0 lg:text-xs",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export { Input };
