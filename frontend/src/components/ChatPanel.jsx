import { useEffect, useId, useRef, useState } from "react";

const SAMPLE_QUESTIONS = [
  "How does Express register middleware with app.use?",
  "How does res.send send an HTTP response?",
  "How does Express connect to MongoDB with Mongoose?",
];

function renderAnswerWithCitations(text, citations, onOpenCitation, activeChunkId) {
  if (!citations || citations.length === 0) {
    return text;
  }

  // Match inline [file_path:start-end] tokens and turn verified matches into clickable buttons.
  const citationByRef = new Map();
  for (const c of citations) {
    citationByRef.set(`${c.file_path}:${c.start_line}-${c.end_line}`, c);
  }

  const parts = text.split(/(\[[^\[\]]+:\d+-\d+\])/g);
  return parts.map((part, idx) => {
    const match = part.match(/^\[([^\[\]]+:\d+-\d+)\]$/);
    if (!match) return <span key={idx}>{part}</span>;
    const found = citationByRef.get(match[1]);
    if (!found) return <span key={idx}>{part}</span>;

    return (
      <button
        key={idx}
        type="button"
        className={`inline-cite ${activeChunkId === found.chunk_id ? "is-selected" : ""}`}
        onClick={() => onOpenCitation(found)}
        aria-label={`View code for ${found.file_path} lines ${found.start_line} to ${found.end_line}`}
      >
        {match[1]}
      </button>
    );
  });
}

export default function ChatPanel({
  selectedRepo,
  messages,
  onAsk,
  asking,
  activeChunkId,
  onOpenCitation,
}) {
  const [question, setQuestion] = useState("");
  const inputId = useId();
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, asking]);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || !selectedRepo || asking) return;
    setQuestion("");
    await onAsk(trimmed);
  }

  return (
    <main className="chat-panel">
      <header className="chat-header">
        <div>
          <h2 className="chat-title">
            {selectedRepo ? `${selectedRepo.owner}/${selectedRepo.name}` : "Select a repository"}
          </h2>
          {selectedRepo && (
            <p className="chat-meta">
              {selectedRepo.file_count} JS/JSX files &middot; {selectedRepo.chunk_count} code chunks
            </p>
          )}
        </div>
        {selectedRepo && (
          <a
            href={selectedRepo.url}
            target="_blank"
            rel="noreferrer"
            className="repo-link"
          >
            View on GitHub
          </a>
        )}
      </header>

      <div className="messages-scroll" aria-live="polite">
        {!selectedRepo ? (
          <div className="empty-state">
            <p>Add a public GitHub repository from the sidebar or pick an indexed one to start chatting.</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">Ask anything about this repository</p>
            <p className="empty-subtitle">
              Answers are grounded only in indexed code. Click any citation to inspect the exact lines.
            </p>
            <div className="sample-grid">
              {SAMPLE_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  className="sample-btn"
                  onClick={() => onAsk(sample)}
                  disabled={asking}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages-list">
            {messages.map((msg) => (
              <article
                key={msg.id}
                className={`message message-${msg.role} ${msg.role === "assistant" && msg.found === false ? "is-idk" : ""} ${msg.isError ? "is-error" : ""}`}
              >
                <div className="message-role">
                  {msg.role === "user" ? "You" : "RepoFetch"}
                  {msg.model && <span className="model-tag">{msg.model}</span>}
                </div>

                <div className="message-body">
                  {msg.role === "assistant" && !msg.isError
                    ? renderAnswerWithCitations(msg.text, msg.citations, onOpenCitation, activeChunkId)
                    : msg.text}
                </div>

                {msg.citations && msg.citations.length > 0 && (
                  <div className="citations-row" aria-label="Verified citations">
                    {msg.citations.map((c) => (
                      <button
                        key={c.chunk_id}
                        type="button"
                        className={`citation-pill ${activeChunkId === c.chunk_id ? "is-selected" : ""}`}
                        onClick={() => onOpenCitation(c)}
                      >
                        <span className="pill-file">
                          {c.file_path}:{c.start_line}-{c.end_line}
                        </span>
                        <span className="pill-symbol">{c.symbol_name}</span>
                        <span className="pill-score">{Math.round(c.score * 100)}%</span>
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}

            {asking && (
              <div className="message message-assistant is-loading">
                <div className="message-role">RepoFetch</div>
                <p className="message-body">Searching code and writing a grounded answer...</p>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <form className="composer" onSubmit={handleSubmit}>
        <label htmlFor={inputId} className="visually-hidden">
          Ask a question about the selected repository
        </label>
        <input
          id={inputId}
          type="text"
          className="text-input composer-input"
          placeholder={
            selectedRepo
              ? "Ask a question about this repo..."
              : "Select a repository first..."
          }
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={!selectedRepo || asking}
          required
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!selectedRepo || asking || !question.trim()}
        >
          {asking ? "Asking..." : "Ask"}
        </button>
      </form>
    </main>
  );
}
