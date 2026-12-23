import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer disabled:pointer-events-none disabled:opacity-50 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-[#6366f1] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-[#5558e6]",
        secondary:
          "bg-[#1c2742] text-[#eef0f5] border border-white/[0.1] hover:bg-[#243152]",
        ghost: "text-[#a3a9b8] hover:bg-white/[0.06] hover:text-[#eef0f5]",
        outline:
          "border border-white/[0.08] bg-[#151e33] text-[#a3a9b8] hover:border-white/[0.16] hover:bg-[#1c2742] hover:text-[#eef0f5]",
        destructive:
          "bg-[#e5484d]/10 text-[#f3a3a6] border border-[#e5484d]/30 hover:bg-[#e5484d]/20",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        icon: "h-9 w-9 rounded-lg",
        "icon-sm": "h-8 w-8 rounded-lg",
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
