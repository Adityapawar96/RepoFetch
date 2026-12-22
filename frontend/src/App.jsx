import { useEffect, useMemo, useState } from "react";
import { askRepo, embedRepo, fetchChunk, ingestRepo, listRepos } from "./api.js";
import ChatPanel from "./components/ChatPanel.jsx";
import CodeViewer from "./components/CodeViewer.jsx";
import Sidebar from "./components/Sidebar.jsx";

export default function App() {
  const [repos, setRepos] = useState([]);
  const [selectedRepoId, setSelectedRepoId] = useState(null);
  const [messagesByRepo, setMessagesByRepo] = useState({});

  const [ingesting, setIngesting] = useState(false);
  const [ingestStatus, setIngestStatus] = useState("");
  const [ingestError, setIngestError] = useState("");

  const [asking, setAsking] = useState(false);

  const [activeChunk, setActiveChunk] = useState(null);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [chunkError, setChunkError] = useState("");

  const selectedRepo = useMemo(
    () => repos.find((r) => r.repo_id === selectedRepoId) || null,
    [repos, selectedRepoId]
  );

  const messages = selectedRepoId ? messagesByRepo[selectedRepoId] || [] : [];

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await listRepos();
        if (cancelled) return;
        setRepos(data);
        if (data.length > 0) {
          setSelectedRepoId((prev) => prev ?? data[0].repo_id);
        }
      } catch (err) {
        if (!cancelled) {
          setIngestError(
            `Could not reach backend API (${err.message}). Make sure FastAPI is running on http://127.0.0.1:8000.`
          );
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleSelectRepo(repoId) {
    setSelectedRepoId(repoId);
    setActiveChunk(null);
    setChunkError("");
  }

  async function handleIngestAndEmbed(url) {
    setIngesting(true);
    setIngestError("");
    setIngestStatus("Step 1/2: Cloning repository and splitting .js/.jsx files...");
    try {
      const ingestResult = await ingestRepo(url);
      setIngestStatus(
        `Step 2/2: Found ${ingestResult.chunks_saved} chunks. Generating embeddings (free tier may wait briefly on rate limits)...`
      );
      const embedResult = await embedRepo(ingestResult.repo_id);
      const updated = await listRepos();
      setRepos(updated);
      setSelectedRepoId(ingestResult.repo_id);
      setActiveChunk(null);
      setIngestStatus(
        `Ready: ${ingestResult.owner}/${ingestResult.name} (${embedResult.total_embedded}/${embedResult.total_chunks} chunks embedded).`
      );
      return true;
    } catch (err) {
      setIngestStatus("");
      setIngestError(err.message);
      return false;
    } finally {
      setIngesting(false);
    }
  }

  async function handleAsk(question) {
    if (!selectedRepoId) return;
    const repoId = selectedRepoId;
    const userMsg = { id: `u-${Date.now()}`, role: "user", text: question };

    setMessagesByRepo((prev) => ({
      ...prev,
      [repoId]: [...(prev[repoId] || []), userMsg],
    }));
    setAsking(true);

    try {
      const data = await askRepo(repoId, question);
      const botMsg = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: data.answer,
        found: data.found,
        model: data.model,
        citations: data.citations || [],
      };
      setMessagesByRepo((prev) => ({
        ...prev,
        [repoId]: [...(prev[repoId] || []), botMsg],
      }));
    } catch (err) {
      const errMsg = {
        id: `e-${Date.now()}`,
        role: "assistant",
        text: err.message,
        isError: true,
        citations: [],
      };
      setMessagesByRepo((prev) => ({
        ...prev,
        [repoId]: [...(prev[repoId] || []), errMsg],
      }));
    } finally {
      setAsking(false);
    }
  }

  async function handleOpenCitation(citation) {
    if (!selectedRepoId) return;
    setChunkLoading(true);
    setChunkError("");
    try {
      const chunk = await fetchChunk(selectedRepoId, citation.chunk_id);
      setActiveChunk(chunk);
    } catch (err) {
      setActiveChunk(null);
      setChunkError(err.message);
    } finally {
      setChunkLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <Sidebar
        repos={repos}
        selectedRepoId={selectedRepoId}
        onSelectRepo={handleSelectRepo}
        onIngestAndEmbed={handleIngestAndEmbed}
        ingesting={ingesting}
        ingestStatus={ingestStatus}
        ingestError={ingestError}
      />
      <ChatPanel
        selectedRepo={selectedRepo}
        messages={messages}
        onAsk={handleAsk}
        asking={asking}
        activeChunkId={activeChunk?.id ?? null}
        onOpenCitation={handleOpenCitation}
      />
      <CodeViewer
        chunk={activeChunk}
        loading={chunkLoading}
        error={chunkError}
        onClose={() => setActiveChunk(null)}
        repoUrl={selectedRepo?.url}
      />
    </div>
  );
}
