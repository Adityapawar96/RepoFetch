import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded font-mono font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--rf-surface)] text-[var(--rf-text-muted)] border border-[var(--rf-hairline)] px-1.5 py-0.5 text-[10.5px]",
        citation:
          "bg-[var(--rf-cite-bg)] text-[var(--rf-cite)] border border-[var(--rf-cite-border)] leading-none tabular-nums select-none",
        primary:
          "bg-[var(--rf-primary-muted)] text-[var(--rf-primary)] border border-[var(--rf-primary-border)] px-1.5 py-0.5 text-[10px]",
        muted: "bg-transparent text-[var(--rf-text-subtle)] px-1.5 py-0.5 text-[10.5px]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
