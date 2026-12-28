import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="rf-sheet-overlay fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="rf-dialog-pop fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[28px] bg-[var(--rf-surface-elevated)] p-6 text-[var(--rf-text)] shadow-[var(--rf-shadow-float)] focus:outline-none">
          <div className="flex items-start gap-3.5">
            <span
              className={cn(
                "mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                destructive
                  ? "bg-[var(--rf-danger-bg)] text-[var(--rf-danger)]"
                  : "bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
              )}
              aria-hidden="true"
            >
              <AlertTriangle className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="text-[16px] font-bold text-[var(--rf-text)]">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-2 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                {description}
              </DialogPrimitive.Description>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <DialogPrimitive.Close asChild>
              <Button variant="ghost">{cancelLabel}</Button>
            </DialogPrimitive.Close>
            <Button
              variant={destructive ? "destructive" : "default"}
              onClick={() => {
                onOpenChange(false);
                onConfirm?.();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
