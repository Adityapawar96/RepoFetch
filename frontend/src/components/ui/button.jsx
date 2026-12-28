import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[8px] text-[14px] font-medium transition-[background-color,border-color,color,opacity] duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-45 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--rf-primary)] text-[var(--rf-on-primary)] hover:bg-[var(--rf-primary-hover)]",
        secondary:
          "bg-[var(--rf-surface-hover)] text-[var(--rf-text)] hover:bg-[var(--rf-selected)]",
        ghost:
          "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]",
        outline:
          "border border-[var(--rf-hairline)] bg-[var(--rf-surface)] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)]",
        destructive:
          "bg-[var(--rf-danger-bg)] text-[var(--rf-danger-text)] hover:opacity-90",
      },
      size: {
        default: "min-h-11 px-4 lg:h-9 lg:min-h-0",
        sm: "min-h-11 px-3 text-[13px] lg:h-8 lg:min-h-0",
        icon: "h-11 w-11 lg:h-9 lg:w-9",
        "icon-sm": "h-11 w-11 lg:h-8 lg:w-8",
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
