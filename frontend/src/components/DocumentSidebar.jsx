import { useId, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import UserMenu from "@/components/UserMenu";
import { cn } from "@/lib/utils";

function formatBytes(bytes) {
  if (!bytes) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getStatusInfo(doc) {
  switch (doc.status) {
    case "uploading":
      return { label: "Uploading", busy: true, tone: "text-[var(--rf-primary)]" };
    case "reading":
      return { label: "Reading", busy: true, tone: "text-[var(--rf-primary)]" };
    case "ocr":
      return {
        label: doc.ocr_total > 0 ? `OCR (${doc.ocr_done}/${doc.ocr_total})` : "OCR",
        busy: true,
        tone: "text-[var(--rf-cite)]",
      };
    case "indexing":
      return {
        label: doc.embed_total > 0 ? `Indexing (${doc.embed_done}/${doc.embed_total})` : "Indexing",
        busy: true,
        tone: "text-[var(--rf-primary)]",
      };
    case "ready":
      return { label: "Ready", busy: false, tone: "text-[var(--rf-success-text)]" };
    case "failed":
      return { label: "Failed", busy: false, tone: "text-[var(--rf-danger-text)]" };
    default:
      return { label: doc.status || "Pending", busy: false, tone: "text-[var(--rf-text-subtle)]" };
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
  user = null,
  usage = null,
  onSignOut,
  onClose,
}) {
  const [dragging, setDragging] = useState(false);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null);
  const fileInputRef = useRef(null);
  const uploadInputId = useId();

  const readyDocs = documents.filter((d) => d.status === "ready");
  const allReadySelected =
    readyDocs.length > 0 && readyDocs.every((d) => selectedDocIds.includes(d.doc_id));

  function handleFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    onUploadFiles?.(arr);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <aside
      className="anim-snap-1 flex h-full min-w-0 flex-col bg-[var(--rf-surface)] text-[var(--rf-text)]"
      aria-label="Documents"
    >
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-[16px] font-bold tracking-tight text-[var(--rf-text)]">
            Documents
          </h1>
          <span className="rounded-full bg-[var(--rf-surface-elevated)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--rf-text-muted)]">
            {documents.length}
          </span>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close documents sidebar">
            <X className="h-4 w-4" strokeWidth={1.9} />
          </Button>
        )}
      </header>

      {/* Drag & Drop Multi-file Uploader */}
      <div className="space-y-2.5 px-3 pb-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={cn(
            "rounded-[20px] p-4 text-center transition-colors duration-150",
            dragging
              ? "bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
              : "bg-[var(--rf-surface-elevated)]"
          )}
        >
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
            className="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1.5 text-center"
          >
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--rf-primary)] text-[var(--rf-on-primary)]">
              {uploading ? (
                <Loader2 className="spin-snap h-4 w-4" strokeWidth={2.1} />
              ) : (
                <Upload className="h-4 w-4" strokeWidth={2.1} />
              )}
            </span>
            <span className="text-[13px] font-bold text-[var(--rf-text)]">
              {uploading ? "Uploading..." : "Drop files or click"}
            </span>
            <span className="text-xs text-[var(--rf-text-muted)]">
              PDF · DOCX · PNG · JPG · TXT
            </span>
          </label>
        </div>

        {/* Privacy Warning Notice */}
        <div className="flex items-start gap-2 rounded-[16px] bg-[var(--rf-warning-bg)] px-3 py-2 text-xs leading-snug text-[var(--rf-warning-text)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-warning)]" strokeWidth={1.9} aria-hidden="true" />
          <span className="min-w-0 break-words font-medium">Don&apos;t upload sensitive documents.</span>
        </div>

        <p className="px-1 text-xs tabular-nums text-[var(--rf-text-muted)]">
          Max {limits.max_mb} MB · {limits.max_pages} pages · {documents.length}/{limits.max_docs} docs
        </p>
      </div>

      {/* Upload Errors / Partial Warnings */}
      {uploadError && (
        <div
          className="mx-3 mt-1 space-y-2 rounded-[20px] bg-[var(--rf-danger-bg)] p-3 text-xs leading-relaxed text-[var(--rf-danger-text)]"
          role="alert"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} />
            <span className="break-words">{uploadError}</span>
          </div>
          {onRetryLoad && (
            <Button variant="outline" size="sm" onClick={onRetryLoad} className="w-full">
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Retry</span>
            </Button>
          )}
        </div>
      )}

      {uploadWarnings.length > 0 && (
        <div className="mx-3 mt-1 space-y-1 rounded-[16px] bg-[var(--rf-warning-bg)] p-3 text-xs text-[var(--rf-warning-text)]">
          {uploadWarnings.map((w, i) => (
            <div key={i} className="break-words">
              {w.filename}: {w.error}
            </div>
          ))}
        </div>
      )}

      {/* Document Selection List */}
      <nav
        className="rf-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pt-3 pb-2"
        aria-label="Uploaded documents"
      >
        <div className="flex flex-wrap items-center justify-between gap-1 px-2 pb-2">
          <h2 className="text-xs font-semibold text-[var(--rf-text-muted)]">
            Your docs ({documents.length})
          </h2>
          {readyDocs.length > 0 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={allReadySelected ? onClearSelectedDocs : onSelectAllDocs}
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-[var(--rf-surface-elevated)] px-3 text-xs font-semibold text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-selected)] hover:text-[var(--rf-on-selected)] lg:min-h-7 lg:min-w-0 lg:px-2.5"
              >
                {allReadySelected ? "None" : "All"}
              </button>
            </div>
          )}
        </div>

        {docsLoading ? (
          <div className="space-y-1.5 px-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)]/60 p-2.5">
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="h-2.5 w-1/2" />
              </div>
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="mx-1 flex flex-col items-center rounded-[20px] bg-[var(--rf-surface-elevated)]/70 px-4 py-7 text-center">
            <span className="mb-2.5 inline-flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--rf-surface)] text-[var(--rf-text-muted)]">
              <FileText className="h-5 w-5" strokeWidth={1.7} />
            </span>
            <p className="text-[14px] font-bold text-[var(--rf-text)]">No documents</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--rf-text-muted)]">
              Upload PDFs, scans, phone photos, DOCX, or TXT files above
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {documents.map((doc) => {
              const info = getStatusInfo(doc);
              const isSelected = selectedDocIds.includes(doc.doc_id);
              const ocrPct =
                doc.status === "ocr" && doc.ocr_total > 0
                  ? Math.round((doc.ocr_done / doc.ocr_total) * 100)
                  : doc.status === "indexing" && doc.embed_total > 0
                  ? Math.round((doc.embed_done / doc.embed_total) * 100)
                  : undefined;

              return (
                <li
                  key={doc.doc_id}
                  className={cn(
                    "space-y-2 p-2.5 transition-[background-color,color,border-radius] duration-150 ease-[var(--rf-ease-spring)]",
                    isSelected
                      ? "rounded-[24px] bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
                      : "rounded-[20px] bg-[var(--rf-surface-elevated)]/65 hover:bg-[var(--rf-surface-elevated)]"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex h-12 w-12 shrink-0 items-center justify-center transition-[border-radius,background-color,color] duration-150 ease-[var(--rf-ease-spring)]",
                        isSelected
                          ? "rounded-full bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                          : "rounded-[12px] bg-[var(--rf-surface)] text-[var(--rf-primary)]"
                      )}
                    >
                      <FileText className="h-5 w-5" strokeWidth={1.9} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={cn("truncate text-[14px] leading-snug", isSelected ? "font-bold text-[var(--rf-on-selected)]" : "font-semibold text-[var(--rf-text)]")} title={doc.filename}>
                        {doc.filename}
                      </div>
                      <div className={cn("mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums", isSelected ? "text-[var(--rf-on-selected)]" : "text-[var(--rf-text-muted)]")}>
                        <span className={cn("inline-flex items-center gap-1 font-medium", !isSelected && info.tone)}>
                          {info.busy ? (
                            <Loader2 className="spin-snap h-3 w-3" strokeWidth={2} />
                          ) : doc.status === "ready" ? (
                            <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
                          ) : doc.status === "failed" ? (
                            <AlertCircle className="h-3 w-3 text-[var(--rf-danger)]" strokeWidth={2} />
                          ) : null}
                          {info.label}
                        </span>
                        {doc.page_count > 0 && <span>{doc.page_count}p</span>}
                        <span>{formatBytes(doc.size_bytes)}</span>
                      </div>
                    </div>
                    <label className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--rf-surface-hover)]/60 has-[:disabled]:cursor-not-allowed lg:min-h-8 lg:min-w-8">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={doc.status !== "ready"}
                        onChange={() => onToggleSelectDoc?.(doc.doc_id)}
                        aria-label={`Select ${doc.filename} for questions`}
                        className="h-4.5 w-4.5 cursor-pointer accent-[var(--rf-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                      />
                    </label>
                  </div>

                  {info.busy && (
                    <div className="space-y-1">
                      <Progress value={ocrPct} aria-label={`${doc.filename} progress`} />
                      {doc.status_message && (
                        <p className="truncate font-mono text-xs text-[var(--rf-text-subtle)]" title={doc.status_message}>
                          {doc.status_message}
                        </p>
                      )}
                    </div>
                  )}

                  {doc.status === "failed" && doc.error_message && (
                    <p className="break-words text-xs leading-snug text-[var(--rf-danger-text)]">
                      {doc.error_message}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {doc.page_count > 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenDocViewer?.(doc, 1)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--rf-surface)] px-3.5 text-xs font-medium text-[var(--rf-text-muted)] cursor-pointer transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:min-h-7 lg:px-2.5"
                        title="Open document viewer"
                      >
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.8} />
                        <span>View</span>
                      </button>
                    )}

                    {(doc.status === "failed" || (doc.status !== "ready" && !info.busy)) && (
                      <button
                        type="button"
                        onClick={() => onRetryDoc?.(doc.doc_id)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--rf-selected)] px-3.5 text-xs font-semibold text-[var(--rf-on-selected)] cursor-pointer transition-opacity hover:opacity-90 lg:min-h-7 lg:px-2.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                        <span>Retry</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteDoc(doc)}
                      title={`Delete ${doc.filename}`}
                      aria-label={`Delete ${doc.filename}`}
                      className="ml-auto inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--rf-text-muted)] cursor-pointer transition-colors hover:bg-[var(--rf-danger-bg)] hover:text-[var(--rf-danger-text)] lg:h-7 lg:w-7"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <UserMenu user={user} usage={usage} onSignOut={onSignOut} />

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
