import { useId, useState } from "react";

export default function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  onIngestAndEmbed,
  ingesting,
  ingestStatus,
  ingestError,
}) {
  const [url, setUrl] = useState("");
  const urlInputId = useId();
  const hintId = useId();

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || ingesting) return;
    const ok = await onIngestAndEmbed(trimmed);
    if (ok) setUrl("");
  }

  return (
    <aside className="sidebar" aria-label="Repositories">
      <div className="sidebar-brand">
        <h1>RepoFetch</h1>
        <p className="subtitle">Grounded Q&amp;A over GitHub repos</p>
      </div>

      <form className="ingest-form" onSubmit={handleSubmit}>
        <label htmlFor={urlInputId} className="field-label">
          Add public GitHub repo
        </label>
        <p id={hintId} className="field-hint">
          Currently splits .js and .jsx files with Tree-sitter.
        </p>
        <input
          id={urlInputId}
          type="url"
          className="text-input"
          placeholder="https://github.com/owner/repo"
          aria-describedby={hintId}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
          disabled={ingesting}
        />
        <button type="submit" className="btn btn-primary" disabled={ingesting}>
          {ingesting ? "Working..." : "Ingest & Embed"}
        </button>
      </form>

      {ingestStatus && (
        <div className="status-box" aria-live="polite">
          {ingestStatus}
        </div>
      )}

      {ingestError && (
        <div className="error-box" role="alert">
          {ingestError}
        </div>
      )}

      <nav className="repo-nav" aria-label="Indexed repositories">
        <h2 className="section-heading">Indexed repos</h2>
        {repos.length === 0 ? (
          <p className="empty-text">No repositories indexed yet.</p>
        ) : (
          <ul className="repo-list">
            {repos.map((repo) => {
              const isSelected = repo.repo_id === selectedRepoId;
              return (
                <li key={repo.repo_id}>
                  <button
                    type="button"
                    className={`repo-item ${isSelected ? "is-active" : ""}`}
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectRepo(repo.repo_id)}
                  >
                    <span className="repo-name">
                      {repo.owner}/{repo.name}
                    </span>
                    <span className="repo-meta">
                      {repo.file_count} files &middot; {repo.chunk_count} chunks
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </aside>
  );
}
