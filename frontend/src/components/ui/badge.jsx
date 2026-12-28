import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--rf-surface-elevated)] text-[var(--rf-text-muted)] px-2.5 py-0.5 text-xs",
        citation:
          "bg-[var(--rf-cite-bg)] text-[var(--rf-cite)] border border-[var(--rf-cite-border)] font-mono leading-none tabular-nums select-none",
        primary:
          "bg-[var(--rf-selected)] text-[var(--rf-on-selected)] px-2.5 py-0.5 text-xs",
        muted: "bg-transparent text-[var(--rf-text-muted)] px-2 py-0.5 text-xs",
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
