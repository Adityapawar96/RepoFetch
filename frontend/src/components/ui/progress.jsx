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

export { Progress };
