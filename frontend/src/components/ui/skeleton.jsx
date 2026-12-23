import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rf-skeleton animate-pulse rounded bg-[var(--rf-surface-elevated)]", className)}
      {...props}
    />
  );
}

export { Skeleton };
