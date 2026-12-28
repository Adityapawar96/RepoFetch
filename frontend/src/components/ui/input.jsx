import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const Input = forwardRef(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex min-h-11 w-full rounded-[24px] border border-transparent bg-[var(--rf-surface-elevated)] px-4 text-[14px] text-[var(--rf-text)] placeholder:text-[var(--rf-text-muted)] transition-[background-color,box-shadow] duration-150 ease-[var(--rf-ease-standard)] hover:bg-[var(--rf-surface-hover)] focus-visible:bg-[var(--rf-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rf-primary)] disabled:cursor-not-allowed disabled:opacity-50 lg:h-10 lg:min-h-0",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export { Input };
