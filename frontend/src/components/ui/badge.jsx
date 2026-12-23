import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded font-mono font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-[#15181C] text-[#A4ACB9] border border-[#23272F] px-1.5 py-0.5 text-[10.5px]",
        citation:
          "bg-[rgba(34,211,238,0.09)] text-[#22D3EE] border border-[rgba(34,211,238,0.30)] leading-none tabular-nums select-none",
        primary: "bg-[rgba(16,185,129,0.12)] text-[#10B981] border border-[#10B981]/30 px-1.5 py-0.5 text-[10px]",
        muted: "bg-transparent text-[#8B94A3] px-1.5 py-0.5 text-[10.5px]",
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
