import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const Input = forwardRef(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex min-h-11 w-full rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3 text-[14px] text-[var(--rf-text)] placeholder:text-[var(--rf-text-muted)] transition-[border-color,box-shadow] duration-[var(--rf-dur-fast)] focus-visible:border-[var(--rf-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rf-primary-muted)] disabled:cursor-not-allowed disabled:opacity-50 lg:h-9 lg:min-h-0",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export { Input };
