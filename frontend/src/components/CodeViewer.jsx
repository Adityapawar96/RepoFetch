import { useState } from "react";

export default function CodeViewer({ chunk, loading, error, onClose, repoUrl }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!chunk?.content) return;
    try {
      await navigator.clipboard.writeText(chunk.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const lines = chunk?.content ? chunk.content.split("\n") : [];
  const githubLineUrl =
    chunk && repoUrl
      ? `${repoUrl}/blob/HEAD/${chunk.file_path}#L${chunk.start_line}-L${chunk.end_line}`
      : null;

  return (
    <aside className="code-viewer" aria-label="Cited source code">
      <div className="code-viewer-header">
        <div>
          <h2 className="section-heading">Source code</h2>
          {chunk && (
            <p className="code-path">
              {chunk.file_path} <span>L{chunk.start_line}–L{chunk.end_line}</span>
            </p>
          )}
        </div>
        {chunk && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            aria-label="Close source code panel"
          >
            Close
          </button>
        )}
      </div>

      {loading ? (
        <div className="code-empty">
          <p>Loading source snippet...</p>
        </div>
      ) : error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : !chunk ? (
        <div className="code-empty">
          <p>Click any citation in an answer to inspect the exact lines of code here.</p>
        </div>
      ) : (
        <>
          <div className="code-meta-bar">
            <span className="symbol-badge">
              {chunk.chunk_type}: {chunk.symbol_name}
            </span>
            <div className="code-actions">
              {githubLineUrl && (
                <a
                  href={githubLineUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost"
                >
                  GitHub
                </a>
              )}
              <button type="button" className="btn btn-ghost" onClick={handleCopy}>
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <div className="code-scroll" role="region" aria-label={`${chunk.file_path} lines ${chunk.start_line} to ${chunk.end_line}`}>
            <pre className="code-block">
              <code>
                {lines.map((line, index) => (
                  <div className="code-line" key={index}>
                    <span className="line-number" aria-hidden="true">
                      {chunk.start_line + index}
                    </span>
                    <span className="line-text">{line || " "}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </>
      )}
    </aside>
  );
}
