import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded-md font-medium transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-[#1a243d] text-slate-200 border border-[#26324b] px-2 py-0.5 text-xs",
        citation:
          "bg-[#fbbf24] text-[#111827] font-bold leading-none tabular-nums select-none",
        primary: "bg-[#6366f1]/15 text-[#a5b4fc] border border-[#6366f1]/30 px-2 py-0.5 text-xs",
        muted: "bg-transparent text-[#8b98b2] px-1.5 py-0.5 text-xs",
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
