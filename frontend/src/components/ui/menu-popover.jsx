import { forwardRef, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Trigger-anchored menu surface using @starting-style for entry and
 * data-closing + animationend for reliable exit across Chromium, Firefox, and WebKit.
 */
export const MenuPopover = forwardRef(function MenuPopover(
  { open, origin = "top-right", className, children, ...props },
  ref
) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
    } else if (rendered) {
      setClosing(true);
    }
  }, [open, rendered]);

  if (!rendered) return null;

  return (
    <div
      ref={ref}
      role="menu"
      data-origin={origin}
      data-closing={closing ? "true" : undefined}
      onAnimationEnd={(e) => {
        if (closing && e.target === e.currentTarget) {
          setRendered(false);
          setClosing(false);
        }
      }}
      className={cn(
        "rf-menu-pop rounded-[var(--rf-radius-card)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] p-1.5 shadow-[var(--rf-shadow-float)]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
});
