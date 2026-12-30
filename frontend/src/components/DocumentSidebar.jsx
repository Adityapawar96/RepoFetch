import { ViewTransition, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  FileText,
  FolderGit2,
  PanelLeft,
  PanelLeftClose,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import UserMenu from "@/components/UserMenu";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress, Spinner } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useDelayedVisible } from "@/lib/useDelayedVisible";
import { cn } from "@/lib/utils";

const STALE_MS = 15 * 60 * 1000;

function isDocStalled(doc) {
  if (!["uploading", "reading", "ocr", "indexing"].includes(doc.status)) return false;
  const raw = doc.heartbeat_at || doc.updated_at;
  if (!raw) return false;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms > STALE_MS;
}

function getDocAttention(doc) {
  if (isDocStalled(doc)) {
    return { text: "Stalled · Retry", pct: null, tone: "text-[var(--rf-danger-text)]" };
  }
  switch (doc.status) {
    case "uploading":
      return { text: "Uploading...", pct: null, tone: "text-[var(--rf-text-muted)]" };
    case "reading":
      return { text: "Reading...", pct: null, tone: "text-[var(--rf-text-muted)]" };
    case "ocr": {
      const pct = doc.ocr_total > 0 ? Math.round((doc.ocr_done / doc.ocr_total) * 100) : 0;
      return { text: `OCR ${pct}%`, pct, tone: "text-[var(--rf-text-muted)]" };
    }
    case "indexing": {
      const pct = doc.embed_total > 0 ? Math.round((doc.embed_done / doc.embed_total) * 100) : 0;
      return { text: `Indexing ${pct}%`, pct, tone: "text-[var(--rf-text-muted)]" };
    }
    case "failed":
      return { text: "Failed", pct: null, tone: "text-[var(--rf-danger-text)]" };
    default:
      return null;
  }
}

export default function DocumentSidebar({
  documents = [],
  limits = { max_mb: 10, max_pages: 100, max_docs: 10 },
  docsLoading = false,
  uploading = false,
  uploadError = "",
  uploadWarnings = [],
  selectedDocIds = [],
  onToggleSelectDoc,
  onSelectAllDocs,
  onClearSelectedDocs,
  onUploadFiles,
  onRetryDoc,
  onDeleteDoc,
  onOpenDocViewer,
  onRetryLoad = null,
  section = "documents",
  onSwitchSection,
  collapsed = false,
  onToggleCollapse,
  user = null,
  usage = null,
  onSignOut,
  isDark = false,
  onToggleTheme,
  onClose,
}) {
  const [dragging, setDragging] = useState(false);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null);
  const [readyFlashIds, setReadyFlashIds] = useState(() => new Set());
  const prevDocStatusRef = useRef(new Map());
  const fileInputRef = useRef(null);
  const dragDepthRef = useRef(0);
  const uploadInputId = useId();
  const showDocsSkeleton = useDelayedVisible(docsLoading, 300);

  useEffect(() => {
    const newlyReady = [];
    const nextMap = new Map();
    for (const doc of documents) {
      const prevStatus = prevDocStatusRef.current.get(doc.doc_id);
      if (
        prevStatus &&
        ["uploading", "reading", "ocr", "indexing"].includes(prevStatus) &&
        doc.status === "ready"
      ) {
        newlyReady.push(doc.doc_id);
      }
      nextMap.set(doc.doc_id, doc.status);
    }
    prevDocStatusRef.current = nextMap;
    if (newlyReady.length === 0) return undefined;

    setReadyFlashIds((prev) => {
      const copy = new Set(prev);
      newlyReady.forEach((id) => copy.add(id));
      return copy;
    });
    const timer = setTimeout(() => {
      setReadyFlashIds((prev) => {
        const copy = new Set(prev);
        newlyReady.forEach((id) => copy.delete(id));
        return copy;
      });
    }, 1800);
    return () => clearTimeout(timer);
  }, [documents]);

  const readyDocs = documents.filter((d) => d.status === "ready");
  const allReadySelected =
    readyDocs.length > 0 && readyDocs.every((d) => selectedDocIds.includes(d.doc_id));

  function handleFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    onUploadFiles?.(arr);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // Collapsed 56px rail
  if (collapsed && !onClose) {
    return (
      <aside
        className="flex h-full w-full flex-col items-center justify-between bg-[var(--rf-sidebar)] pb-2.5 text-[var(--rf-text)]"
        aria-label="Documents"
      >
        <div className="flex flex-col items-center gap-2">
          {/* Exact same (x=12px, y=8px, 32x32) slot as expanded header */}
          <div className="flex h-12 w-full items-center justify-center">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            >
              <PanelLeft className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleCollapse?.()}
            aria-label="Upload"
            title="Upload"
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)]"
          >
            <Upload className="h-4.5 w-4.5" strokeWidth={1.8} />
          </button>

          <div className="my-1 h-px w-6 bg-[var(--rf-hairline)]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onSwitchSection?.("repos")}
            aria-label="Repos"
            aria-pressed={section === "repos"}
            title="Repos"
            className={cn(
              "inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[8px]",
              section === "repos"
                ? "bg-[var(--rf-selected)] text-[var(--rf-text)] dark:bg-[var(--rf-surface-hover)] dark:ring-1 dark:ring-inset dark:ring-[var(--rf-hairline-strong)]"
                : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            )}
          >
            <FolderGit2 className="h-4.5 w-4.5" strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={() => onSwitchSection?.("documents")}
            aria-label="Documents"
            aria-pressed={section === "documents"}
            title="Documents"
            className={cn(
              "inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[8px]",
              section === "documents"
                ? "bg-[var(--rf-selected)] text-[var(--rf-text)] dark:bg-[var(--rf-surface-hover)] dark:ring-1 dark:ring-inset dark:ring-[var(--rf-hairline-strong)]"
                : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            )}
          >
            <FileText className="h-4.5 w-4.5" strokeWidth={1.8} />
          </button>
        </div>

        <UserMenu
          user={user}
          usage={usage}
          onSignOut={onSignOut}
          isDark={isDark}
          onToggleTheme={onToggleTheme}
          collapsed
        />
      </aside>
    );
  }

  return (
    <aside
      className="flex h-full min-w-0 flex-col bg-[var(--rf-sidebar)] text-[var(--rf-text)]"
      aria-label="Documents"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
    >
      {/* Top: Collapse button fixed at left (x=12px, y=8px, 32x32) + App name */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-2">
          {!onClose && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            >
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--rf-text)]">
            RepoFetch
          </span>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close documents sidebar">
            <X className="h-4 w-4" strokeWidth={1.8} />
          </Button>
        )}
      </header>

      {/* Primary action: Upload + Repos/Documents switch */}
      <div className="space-y-2 px-3 pb-2.5">
        <input
          ref={fileInputRef}
          id={uploadInputId}
          type="file"
          multiple
          accept=".pdf,.docx,.png,.jpg,.jpeg,.txt"
          onChange={(e) => handleFiles(e.target.files)}
          className="sr-only"
          disabled={uploading}
        />
        <label
          htmlFor={uploadInputId}
          data-dragging={dragging ? "true" : "false"}
          className={cn(
            "rf-pressable rf-drop-zone rf-keycap flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-btn)] border bg-[var(--rf-surface)] px-3 text-[14px] font-medium text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)] lg:min-h-9",
            dragging
              ? "border-dashed border-[var(--rf-primary)] bg-[var(--rf-primary-muted)]"
              : "border-[var(--rf-hairline)]"
          )}
        >
          {uploading ? (
            <Spinner size={14} label="Uploading" />
          ) : (
            <Upload className="h-4 w-4 shrink-0 text-[var(--rf-text-muted)]" strokeWidth={1.9} />
          )}
          <span>{uploading ? "Uploading..." : dragging ? "Drop files to upload" : "Upload"}</span>
        </label>

        {onSwitchSection && (
          <div
            role="tablist"
            aria-label="Workspace"
            className="grid grid-cols-2 gap-1 rounded-[var(--rf-radius-btn)] bg-[color-mix(in_srgb,var(--rf-text)_6%,transparent)] p-[3px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === "repos"}
              onClick={() => onSwitchSection("repos")}
              className={cn(
                "rf-pressable min-h-11 cursor-pointer rounded-[7px] text-[13px] font-medium lg:min-h-8",
                section === "repos"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-inset ring-[var(--rf-hairline)] dark:bg-[var(--rf-surface-hover)]"
                  : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
              )}
            >
              Repos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === "documents"}
              onClick={() => onSwitchSection("documents")}
              className={cn(
                "rf-pressable min-h-11 cursor-pointer rounded-[7px] text-[13px] font-medium lg:min-h-8",
                section === "documents"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-inset ring-[var(--rf-hairline)] dark:bg-[var(--rf-surface-hover)]"
                  : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
              )}
            >
              Documents
            </button>
          </div>
        )}

        <p className="px-0.5 text-[12px] leading-snug text-[var(--rf-text-muted)]">
          Isolated between users, processed by Google&apos;s Gemini API. On the free tier, Google may use or review content — don&apos;t upload sensitive or personal files.
        </p>
        <div
          className="flex items-center justify-between gap-2 px-0.5 text-[12px] text-[var(--rf-text-muted)]"
          title={`PDF, DOCX, PNG, JPG, TXT · Max ${limits.max_mb} MB per file · up to ${limits.max_pages} pages`}
        >
          <span className="truncate">PDF · DOCX · PNG · JPG · TXT</span>
          <span className="shrink-0 tabular-nums">{documents.length}/{limits.max_docs}</span>
        </div>
      </div>

      {uploadError && (
        <div
          key={uploadError}
          data-state="error"
          className="rf-error-shake mx-3 mb-2 space-y-2 rounded-[8px] bg-[var(--rf-danger-bg)] p-2.5 text-[12px] leading-snug text-[var(--rf-danger-text)]"
          role="alert"
        >
          <div className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} />
            <span className="break-words">{uploadError}</span>
          </div>
          {onRetryLoad && (
            <Button variant="outline" size="sm" onClick={onRetryLoad} className="w-full">
              Retry
            </Button>
          )}
        </div>
      )}

      {uploadWarnings.length > 0 && (
        <div className="mx-3 mb-2 space-y-1 rounded-[8px] bg-[var(--rf-warning-bg)] p-2.5 text-[12px] text-[var(--rf-warning-text)]">
          {uploadWarnings.map((w, i) => (
            <div key={i} className="break-words">
              {w.filename}: {w.error}
            </div>
          ))}
        </div>
      )}

      {/* Document Selection List */}
      <nav className="rf-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="Uploaded documents">
        {readyDocs.length > 0 && (
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[12px] font-medium text-[var(--rf-text-muted)]">
              Files · {selectedDocIds.length > 0 ? `${selectedDocIds.length} selected` : "All selected"}
            </span>
            <button
              type="button"
              onClick={allReadySelected ? onClearSelectedDocs : onSelectAllDocs}
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[8px] px-2 text-[12px] font-medium text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:min-h-8 lg:min-w-8"
            >
              {allReadySelected ? "None" : "All"}
            </button>
          </div>
        )}

        {docsLoading ? (
          showDocsSkeleton ? (
            <div className="rf-fade-enter space-y-1 px-1" role="status" aria-label="Loading documents">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-11 w-full rounded-[var(--rf-radius-row)] lg:h-9" />
              ))}
            </div>
          ) : null
        ) : documents.length === 0 ? (
          <p className="px-3 py-6 text-center text-[13px] text-[var(--rf-text-muted)]">
            Drop or upload files above
          </p>
        ) : (
          <ul className="space-y-0.5">
            {documents.map((doc) => {
              const attention = getDocAttention(doc);
              const isSelected = selectedDocIds.includes(doc.doc_id);
              const isFlashReady = readyFlashIds.has(doc.doc_id);
              return (
                <ViewTransition
                  key={doc.doc_id}
                  default="none"
                  enter="rf-list-enter"
                  exit="rf-list-exit"
                  update="rf-list-move"
                >
                  <li
                    data-state={isSelected ? "selected" : doc.status || "idle"}
                    className={cn(
                      "group flex items-center gap-0.5 rounded-[var(--rf-radius-row)] pr-0.5 transition-colors",
                      isSelected
                        ? "bg-[var(--rf-selected)] text-[var(--rf-text)] shadow-[var(--rf-shadow-row-active)]"
                        : "hover:bg-[var(--rf-surface-hover)]"
                    )}
                  >
                  <label className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center has-[:disabled]:cursor-not-allowed lg:min-h-9 lg:min-w-8">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={doc.status !== "ready"}
                      onChange={() => onToggleSelectDoc?.(doc.doc_id)}
                      aria-label={`Select ${doc.filename} for questions`}
                      className="h-4 w-4 cursor-pointer accent-[var(--rf-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => doc.page_count > 0 && onOpenDocViewer?.(doc, 1)}
                    title={doc.filename}
                    className={cn(
                      "flex min-w-0 flex-1 cursor-pointer flex-col justify-center rounded-[8px] pr-1 text-left text-[14px]",
                      attention ? "min-h-11 py-1.5" : "h-11 lg:h-9"
                    )}
                  >
                    <span className={cn("truncate leading-tight", isSelected ? "font-medium" : "font-normal")}>
                      {doc.filename}
                    </span>
                    {attention && (
                      <span className={cn("mt-0.5 flex items-center gap-1.5 text-[12px] leading-tight tabular-nums", attention.tone)}>
                        <span>{attention.text}</span>
                        {attention.pct != null && (
                          <Progress value={attention.pct} className="h-1 flex-1" aria-label={`${doc.filename} progress`} />
                        )}
                      </span>
                    )}
                  </button>

                  {isFlashReady && (
                    <span
                      data-rf-doc-ready-check="true"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-[var(--rf-success)]"
                      aria-label={`${doc.filename} ready`}
                    >
                      <Check className="rf-icon-swap h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  )}

                  {(doc.status === "failed" || isDocStalled(doc)) && (
                    <button
                      type="button"
                      onClick={() => onRetryDoc?.(doc.doc_id)}
                      aria-label={`Retry ${doc.filename}`}
                      title={`Retry ${doc.filename}`}
                      className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-primary)] hover:bg-[var(--rf-surface-hover)] lg:h-8 lg:w-8"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteDoc(doc)}
                    title={`Delete ${doc.filename}`}
                    aria-label={`Delete ${doc.filename}`}
                    className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] transition-opacity hover:bg-[var(--rf-danger-bg)] hover:text-[var(--rf-danger-text)] lg:h-8 lg:w-8 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                  </button>
                  </li>
                </ViewTransition>
              );
            })}
          </ul>
        )}
      </nav>

      <UserMenu
        user={user}
        usage={usage}
        onSignOut={onSignOut}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        onOpenChange={(open) => !open && setConfirmDeleteDoc(null)}
        title={`Delete ${confirmDeleteDoc?.filename || "document"}?`}
        description="This permanently deletes the original file, extracted text, page previews, embeddings, and citations referencing it."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          if (confirmDeleteDoc) onDeleteDoc?.(confirmDeleteDoc.doc_id);
        }}
      />
    </aside>
  );
}
