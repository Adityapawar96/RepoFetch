import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rf-skeleton rounded-[var(--rf-radius-row)]", className)}
      {...props}
    />
  );
}

export { Skeleton };
