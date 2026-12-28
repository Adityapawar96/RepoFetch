import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { useBackToClose } from "@/lib/useBackToClose";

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
  useBackToClose(open, () => onOpenChange?.(false));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="rf-sheet-overlay fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] dark:bg-black/55" />
        <DialogPrimitive.Content className="rf-dialog-pop fixed top-1/2 left-1/2 z-50 w-[min(calc(100vw-2rem-env(safe-area-inset-left)-env(safe-area-inset-right)),400px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rf-radius-dialog)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] p-6 text-[var(--rf-text)] shadow-[var(--rf-shadow-float)] focus:outline-none">
          <DialogPrimitive.Title className="text-[16px] font-semibold text-[var(--rf-text)]">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-2 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
            {description}
          </DialogPrimitive.Description>

          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <DialogPrimitive.Close asChild>
              <Button variant="outline">{cancelLabel}</Button>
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
