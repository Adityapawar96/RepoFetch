import { memo, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check, Copy, Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_QUESTION_LEN = 1000;
const RTF =
  typeof Intl !== "undefined" && Intl.RelativeTimeFormat
    ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" })
    : null;

function formatRelativeTime(isoString, nowMs) {
  if (!isoString || !RTF) return null;
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return null;

  const diffSec = Math.round((ts - nowMs) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 45) return RTF.format(0, "second");
  const diffMin = Math.round(diffSec / 60);
  if (Math.abs(diffMin) < 60) return RTF.format(diffMin, "minute");
  const diffHr = Math.round(diffSec / 3600);
  if (Math.abs(diffHr) < 24) return RTF.format(diffHr, "hour");
  const diffDay = Math.round(diffSec / 86400);
  if (Math.abs(diffDay) < 30) return RTF.format(diffDay, "day");
  const diffMo = Math.round(diffDay / 30);
  if (Math.abs(diffMo) < 12) return RTF.format(diffMo, "month");
  return RTF.format(Math.round(diffDay / 365), "year");
}

/**
 * Shared user question bubble with right-aligned action row:
 * relative timestamp (only when created_at exists), Retry, Edit, Copy.
 * Hover/focus revealed on pointer devices; always visible on touch screens;
 * space is always reserved so showing actions causes zero layout shift.
 */
const UserMessage = memo(function UserMessage({
  msg,
  onAsk,
  disabled = false,
  disabledReason = "",
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.text || "");
  const [copyStatus, setCopyStatus] = useState("idle"); // "idle" | "copied" | "error"
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const textareaRef = useRef(null);
  const editBtnRef = useRef(null);
  const submittingRef = useRef(false);
  const copyTimerRef = useRef(null);
  const editId = useId();

  const hasTimestamp = Boolean(msg.created_at && Number.isFinite(Date.parse(msg.created_at)));
  const relativeLabel = hasTimestamp ? formatRelativeTime(msg.created_at, nowMs) : null;
  const fullTimestamp = hasTimestamp ? new Date(Date.parse(msg.created_at)).toLocaleString() : undefined;

  useEffect(() => {
    if (!hasTimestamp) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [hasTimestamp]);

  useEffect(() => {
    if (editing && textareaRef.current) {
      const el = textareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [editing]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const actionBlocked = disabled || submitting || !onAsk;
  const retryTitle = disabled && disabledReason ? disabledReason : "Retry";
  const editTitle = disabled && disabledReason ? disabledReason : "Edit";

  async function handleCopy() {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    try {
      await navigator.clipboard.writeText(msg.text || "");
      setCopyStatus("copied");
      copyTimerRef.current = setTimeout(() => setCopyStatus("idle"), 1500);
    } catch {
      setCopyStatus("error");
      copyTimerRef.current = setTimeout(() => setCopyStatus("idle"), 2500);
    }
  }

  async function handleRetry() {
    if (actionBlocked || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const replaceAfterId = /^\d+$/.test(String(msg.id)) ? Number(msg.id) : null;
      await onAsk(msg.text, replaceAfterId ? { replaceAfterId } : undefined);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function handleStartEdit() {
    if (actionBlocked) return;
    setDraft(msg.text || "");
    setEditing(true);
  }

  function handleCancelEdit() {
    setEditing(false);
    setDraft(msg.text || "");
    requestAnimationFrame(() => editBtnRef.current?.focus());
  }

  async function handleSendEdit() {
    const trimmed = draft.trim();
    if (!trimmed || actionBlocked || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setEditing(false);
    try {
      const replaceAfterId = /^\d+$/.test(String(msg.id)) ? Number(msg.id) : null;
      await onAsk(trimmed, replaceAfterId ? { replaceAfterId } : undefined);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function handleEditKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      handleCancelEdit();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      handleSendEdit();
    }
  }

  return (
    <div className="rf-chat-msg rf-msg-group flex flex-col items-end">
      {editing ? (
        <div className="w-full max-w-[82%] space-y-2 rounded-[var(--rf-radius-bubble)] border border-[var(--rf-primary)] bg-[var(--rf-surface)] p-3 shadow-[var(--rf-shadow-composer)]">
          <label htmlFor={editId} className="sr-only">
            Edit question
          </label>
          <textarea
            ref={textareaRef}
            id={editId}
            rows={3}
            maxLength={MAX_QUESTION_LEN}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleEditKeyDown}
            disabled={disabled || submitting}
            className="rf-scroll max-h-48 min-h-[68px] w-full resize-y bg-transparent text-[15px] leading-[1.55] text-[var(--rf-text)] focus:outline-none disabled:opacity-50"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="text-[12px] tabular-nums text-[var(--rf-text-muted)]"
              aria-live="polite"
            >
              {draft.length >= 800 ? `${draft.length}/${MAX_QUESTION_LEN}` : ""}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCancelEdit}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSendEdit}
                disabled={actionBlocked || !draft.trim()}
                loading={submitting}
              >
                Send
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-[16px_16px_4px_16px] bg-[var(--rf-bubble)] px-4 py-2.5 text-[15px] leading-[1.55] text-[var(--rf-on-bubble)]">
          {msg.text}
        </div>
      )}

      {/* Always occupies height so hover/focus reveal causes zero layout shift */}
      <div
        data-keep-visible={copyStatus !== "idle" || editing ? "true" : undefined}
        className="rf-msg-actions mt-0.5 flex min-h-11 items-center justify-end gap-0.5 lg:min-h-8"
      >
        {relativeLabel && (
          <time
            dateTime={msg.created_at}
            title={fullTimestamp}
            className="mr-1.5 text-[12px] tabular-nums text-[var(--rf-text-muted)]"
          >
            {relativeLabel}
          </time>
        )}

        {copyStatus === "error" && (
          <span
            role="alert"
            className="mr-1 text-[12px] font-medium text-[var(--rf-danger-text)]"
          >
            Copy failed
          </span>
        )}

        <button
          type="button"
          onClick={handleRetry}
          disabled={actionBlocked}
          title={retryTitle}
          aria-label="Retry question"
          className={cn(
            "rf-pressable inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] disabled:cursor-not-allowed disabled:opacity-40 lg:h-8 lg:w-8"
          )}
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>

        <button
          ref={editBtnRef}
          type="button"
          onClick={handleStartEdit}
          disabled={actionBlocked || editing}
          title={editTitle}
          aria-label="Edit question"
          className={cn(
            "rf-pressable inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] disabled:cursor-not-allowed disabled:opacity-40 lg:h-8 lg:w-8"
          )}
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>

        <button
          type="button"
          onClick={handleCopy}
          title={
            copyStatus === "copied"
              ? "Copied"
              : copyStatus === "error"
              ? "Copy failed"
              : "Copy"
          }
          aria-label={
            copyStatus === "copied"
              ? "Copied question"
              : copyStatus === "error"
              ? "Copy failed"
              : "Copy question"
          }
          className={cn(
            "rf-pressable inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] hover:bg-[var(--rf-surface-hover)] lg:h-8 lg:w-8",
            copyStatus === "error"
              ? "text-[var(--rf-danger)]"
              : copyStatus === "copied"
              ? "text-[var(--rf-primary)]"
              : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
          )}
        >
          {copyStatus === "copied" ? (
            <Check key="check" className="rf-icon-swap h-3.5 w-3.5" strokeWidth={2} />
          ) : copyStatus === "error" ? (
            <AlertCircle key="err" className="rf-icon-swap h-3.5 w-3.5" strokeWidth={1.9} />
          ) : (
            <Copy key="copy" className="rf-icon-swap h-3.5 w-3.5" strokeWidth={1.8} />
          )}
        </button>
      </div>
    </div>
  );
});

export default UserMessage;
