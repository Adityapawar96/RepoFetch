import { forwardRef } from "react";
import { cva } from "class-variance-authority";
import { Spinner } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "rf-pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--rf-radius-btn)] text-[14px] font-medium cursor-pointer disabled:pointer-events-none disabled:opacity-45 shrink-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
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
          "rf-keycap border border-[var(--rf-hairline)] bg-[var(--rf-surface)] text-[var(--rf-text)] hover:border-[var(--rf-hairline-strong)] hover:bg-[var(--rf-surface-hover)]",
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

const Button = forwardRef(
  (
    {
      className,
      variant,
      size,
      type = "button",
      loading = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-state={loading ? "loading" : disabled ? "disabled" : "idle"}
      className={cn(buttonVariants({ variant, size, className }), loading && "relative")}
      {...props}
    >
      {loading ? (
        <>
          <span className="inline-flex items-center gap-2 opacity-0" aria-hidden="true">
            {children}
          </span>
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner
              size={14}
              label="Working"
              style={{
                "--rf-spinner-color": variant === "default" ? "var(--rf-on-primary)" : "var(--rf-primary)",
                "--rf-spinner-track":
                  variant === "default"
                    ? "color-mix(in srgb, var(--rf-on-primary) 28%, transparent)"
                    : "color-mix(in srgb, var(--rf-text-muted) 24%, transparent)",
              }}
            />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  )
);
Button.displayName = "Button";

export { Button, buttonVariants };
