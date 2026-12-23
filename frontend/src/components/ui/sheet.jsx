import { forwardRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;
const SheetClose = DialogPrimitive.Close;
const SheetPortal = DialogPrimitive.Portal;

const SheetOverlay = forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "rf-sheet-overlay fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] dark:bg-black/75",
      className
    )}
    {...props}
  />
));
SheetOverlay.displayName = "SheetOverlay";

const sideClasses = {
  left: "inset-y-0 left-0 h-dvh w-[min(86vw,300px)] border-r border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]",
  right: "inset-y-0 right-0 h-dvh w-[min(94vw,544px)] border-l border-[var(--rf-hairline)] bg-[var(--rf-code)]",
};

const SheetContent = forwardRef(
  ({ side = "right", className, children, hideClose = false, ...props }, ref) => (
    <SheetPortal>
      <SheetOverlay />
      <DialogPrimitive.Content
        ref={ref}
        data-side={side}
        className={cn(
          "rf-sheet-content fixed z-50 flex flex-col outline-none",
          sideClasses[side] || sideClasses.right,
          className
        )}
        {...props}
      >
        {children}
        {!hideClose && (
          <DialogPrimitive.Close
            className="absolute top-3 right-3 inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] text-[var(--rf-text-muted)] transition-colors duration-100 hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)]"
            aria-label="Close panel"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </SheetPortal>
  )
);
SheetContent.displayName = "SheetContent";

const SheetTitle = forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn("sr-only", className)} {...props} />
));
SheetTitle.displayName = "SheetTitle";

const SheetDescription = forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("sr-only", className)} {...props} />
));
SheetDescription.displayName = "SheetDescription";

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetDescription,
};
