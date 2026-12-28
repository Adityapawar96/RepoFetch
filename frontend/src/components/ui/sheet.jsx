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
      "rf-sheet-overlay fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] dark:bg-black/60",
      className
    )}
    {...props}
  />
));
SheetOverlay.displayName = "SheetOverlay";

const sideClasses = {
  left: "inset-y-0 left-0 h-dvh w-[min(88vw,320px)] rounded-r-[28px] bg-[var(--rf-surface-elevated)] shadow-[var(--rf-shadow-float)] overflow-hidden",
  right: "inset-y-0 right-0 h-dvh w-[min(94vw,544px)] rounded-l-[28px] bg-[var(--rf-surface)] shadow-[var(--rf-shadow-float)] overflow-hidden",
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
            className="absolute top-3 right-3 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[var(--rf-surface-hover)] text-[var(--rf-text-muted)] transition-colors duration-150 hover:text-[var(--rf-text)]"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" strokeWidth={1.9} />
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
