import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[#6366f1] text-white hover:bg-[#5558e6] active:bg-[#4f46e5]",
        secondary: "bg-[#1a243d] text-slate-100 border border-[#2b3a55] hover:bg-[#223052]",
        ghost: "text-slate-300 hover:bg-[#1a243d] hover:text-white",
        outline:
          "border border-[#26324b] bg-[#131b30] text-slate-200 hover:bg-[#1a243d] hover:text-white hover:border-[#36476a]",
        destructive: "bg-red-500/15 text-red-300 border border-red-500/40 hover:bg-red-500/25",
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
