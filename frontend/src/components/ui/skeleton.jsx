import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rf-skeleton animate-pulse rounded-[12px] bg-[var(--rf-surface-hover)]", className)}
      {...props}
    />
  );
}

export { Skeleton };
