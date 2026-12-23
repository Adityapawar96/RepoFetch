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
        <DialogPrimitive.Overlay className="rf-sheet-overlay fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
        <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-md border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] p-5 text-[var(--rf-text)] shadow-[var(--rf-shadow-card)] focus:outline-none">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border",
                destructive
                  ? "border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] text-[var(--rf-danger)]"
                  : "border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]"
              )}
              aria-hidden="true"
            >
              <AlertTriangle className="h-4 w-4" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="font-mono text-[14px] font-semibold text-[var(--rf-text)]">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                {description}
              </DialogPrimitive.Description>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap justify-end gap-2">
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
