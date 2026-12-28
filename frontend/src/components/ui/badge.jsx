import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default:
          "rounded-full bg-[var(--rf-surface-elevated)] text-[var(--rf-text-muted)] px-2.5 py-0.5 text-xs",
        citation:
          "rounded-[var(--rf-radius-chip)] bg-[var(--rf-surface)] text-[var(--rf-text)] border border-[var(--rf-hairline-strong)] shadow-[var(--rf-shadow-key)] font-mono leading-none tabular-nums select-none",
        primary:
          "rounded-full bg-[var(--rf-selected)] text-[var(--rf-on-selected)] px-2.5 py-0.5 text-xs",
        muted: "rounded-full bg-transparent text-[var(--rf-text-muted)] px-2 py-0.5 text-xs",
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
