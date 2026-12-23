import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded text-xs font-mono font-semibold transition-[background-color,border-color,color,transform] duration-100 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] cursor-pointer disabled:pointer-events-none disabled:opacity-50 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-[#10B981] text-[#03120C] shadow-[0_0_0_1px_rgba(16,185,129,0.35),0_2px_8px_-2px_rgba(16,185,129,0.25)] hover:bg-[#059669]",
        secondary:
          "bg-[#1C2026] text-[#ECEFF4] border border-[#333944] hover:bg-[#22272E]",
        ghost:
          "text-[#A4ACB9] hover:bg-[#15181C] hover:text-[#ECEFF4]",
        outline:
          "border border-[#23272F] bg-[#15181C] text-[#A4ACB9] hover:border-[#333944] hover:bg-[#1C2026] hover:text-[#ECEFF4]",
        destructive:
          "bg-[#EF4444]/10 text-[#FCA5A5] border border-[#EF4444]/30 hover:bg-[#EF4444]/20",
      },
      size: {
        default: "h-8 px-3",
        sm: "h-7 px-2.5 text-[11px]",
        icon: "h-8 w-8 rounded",
        "icon-sm": "h-7 w-7 rounded",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

const Button = forwardRef(({ className, variant, size, type = "button", ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    className={cn(buttonVariants({ variant, size, className }))}
    {...props}
  />
));
Button.displayName = "Button";

export { Button, buttonVariants };
