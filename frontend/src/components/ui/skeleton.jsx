import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rf-skeleton animate-pulse rounded bg-[#1C2026]", className)}
      {...props}
    />
  );
}

export { Skeleton };
