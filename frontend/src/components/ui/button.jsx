import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded text-xs font-mono font-semibold transition-[background-color,border-color,color,transform] duration-100 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] cursor-pointer disabled:pointer-events-none disabled:opacity-50 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--rf-primary)] text-[var(--rf-on-primary)] shadow-[var(--rf-shadow-btn)] hover:bg-[var(--rf-primary-hover)]",
        secondary:
          "bg-[var(--rf-surface-elevated)] text-[var(--rf-text)] border border-[var(--rf-hairline-strong)] hover:bg-[var(--rf-surface-hover)]",
        ghost:
          "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface)] hover:text-[var(--rf-text)]",
        outline:
          "border border-[var(--rf-hairline)] bg-[var(--rf-surface)] text-[var(--rf-text-muted)] hover:border-[var(--rf-hairline-strong)] hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)]",
        destructive:
          "bg-[var(--rf-danger-bg)] text-[var(--rf-danger-text)] border border-[var(--rf-danger)]/30 hover:opacity-90",
      },
      size: {
        default: "min-h-11 px-3 lg:h-8 lg:min-h-0",
        sm: "min-h-11 px-3 text-xs lg:h-7 lg:min-h-0 lg:px-2.5",
        icon: "h-11 w-11 rounded lg:h-8 lg:w-8",
        "icon-sm": "h-11 w-11 rounded lg:h-7 lg:w-7",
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
