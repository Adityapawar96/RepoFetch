import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-[#151e33] text-[#a3a9b8] border border-white/[0.08] px-2 py-0.5 text-xs",
        citation:
          "bg-[#fbbf24] text-[#111827] font-semibold leading-none tabular-nums select-none",
        primary: "bg-[#6366f1]/15 text-[#c7d2fe] border border-[#6366f1]/25 px-2 py-0.5 text-xs",
        muted: "bg-transparent text-[#7a8296] px-1.5 py-0.5 text-xs",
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
