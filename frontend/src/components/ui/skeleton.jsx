import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rf-skeleton animate-pulse rounded-md bg-[#1f2a44]/80", className)}
      {...props}
    />
  );
}

export { Skeleton };
