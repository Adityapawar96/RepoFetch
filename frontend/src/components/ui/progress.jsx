import { cn } from "@/lib/utils";

function Progress({ value, max = 100, className, ...props }) {
  return (
    <progress
      className={cn("rf-progress block h-1.5 w-full", className)}
      value={value}
      max={max}
      {...props}
    />
  );
}

/**
 * Accessible indeterminate ring spinner backed by native <progress>.
 * Use `size` (px) and `colorClass` (CSS var) for button or inline status slots.
 */
function Spinner({ label = "Loading", size = 16, className, style, ...props }) {
  return (
    <progress
      aria-label={label}
      className={cn("rf-spinner", className)}
      style={{ "--rf-spinner-size": `${size}px`, ...style }}
      {...props}
    />
  );
}

export { Progress, Spinner };
