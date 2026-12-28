import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[13px] font-semibold transition-[background-color,border-color,color,border-radius,transform] duration-150 ease-[var(--rf-ease-spring)] active:scale-[0.98] active:rounded-[14px] cursor-pointer disabled:pointer-events-none disabled:opacity-45 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--rf-primary)] text-[var(--rf-on-primary)] hover:bg-[var(--rf-primary-hover)]",
        secondary:
          "bg-[var(--rf-selected)] text-[var(--rf-on-selected)] hover:brightness-95 dark:hover:brightness-110",
        ghost:
          "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]",
        outline:
          "bg-[var(--rf-surface-elevated)] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)]",
        destructive:
          "bg-[var(--rf-danger-bg)] text-[var(--rf-danger-text)] hover:opacity-90",
      },
      size: {
        default: "min-h-11 px-5 lg:h-10 lg:min-h-0",
        sm: "min-h-11 px-4 text-[13px] lg:h-9 lg:min-h-0",
        icon: "h-11 w-11 lg:h-10 lg:w-10 active:rounded-[14px]",
        "icon-sm": "h-11 w-11 lg:h-9 lg:w-9 active:rounded-[12px]",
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
