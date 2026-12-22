import { useEffect, useMemo, useState } from "react";
import { askRepo, embedRepo, fetchChunk, ingestRepo, listRepos } from "./api.js";
import ChatPanel from "./components/ChatPanel.jsx";
import CodeViewer from "./components/CodeViewer.jsx";
import Sidebar from "./components/Sidebar.jsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "./components/ui/sheet.jsx";
import { cn } from "./lib/utils.js";

export default function App() {
  const [repos, setRepos] = useState([]);
  const [reposLoading, setReposLoading] = useState(true);
  const [selectedRepoId, setSelectedRepoId] = useState(null);
  const [messagesByRepo, setMessagesByRepo] = useState({});

  const [ingesting, setIngesting] = useState(false);
  const [ingestStatus, setIngestStatus] = useState("");
  const [ingestError, setIngestError] = useState("");

  const [asking, setAsking] = useState(false);

  const [activeChunk, setActiveChunk] = useState(null);
  const [activeCitationNumber, setActiveCitationNumber] = useState(null);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [chunkError, setChunkError] = useState("");

  // UI-only panel states for desktop collapse and mobile slide-over sheets.
  const [codePanelOpen, setCodePanelOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileCodeOpen, setMobileCodeOpen] = useState(false);

  const selectedRepo = useMemo(
    () => repos.find((r) => r.repo_id === selectedRepoId) || null,
    [repos, selectedRepoId]
  );

  const messages = selectedRepoId ? messagesByRepo[selectedRepoId] || [] : [];

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setReposLoading(true);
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
      } finally {
        if (!cancelled) {
          setReposLoading(false);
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
    setActiveCitationNumber(null);
    setChunkError("");
    setMobileSidebarOpen(false);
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
      setActiveCitationNumber(null);
      setIngestStatus(
        `Ready: ${ingestResult.owner}/${ingestResult.name} (${embedResult.total_embedded}/${embedResult.total_chunks} chunks embedded).`
      );
      setMobileSidebarOpen(false);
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

  async function handleOpenCitation(citation, citationNumber = null) {
    if (!selectedRepoId) return;
    setCodePanelOpen(true);
    setActiveCitationNumber(citationNumber);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      setMobileCodeOpen(true);
    }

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

  function handleCloseCodePanel() {
    setActiveChunk(null);
    setActiveCitationNumber(null);
    setChunkError("");
    setCodePanelOpen(false);
    setMobileCodeOpen(false);
  }

  function handleToggleCodePanel() {
    if (window.matchMedia("(max-width: 1023px)").matches) {
      setMobileCodeOpen((open) => !open);
    } else {
      setCodePanelOpen((open) => !open);
    }
  }

  const sidebarProps = {
    repos,
    reposLoading,
    selectedRepoId,
    onSelectRepo: handleSelectRepo,
    onIngestAndEmbed: handleIngestAndEmbed,
    ingesting,
    ingestStatus,
    ingestError,
  };

  const codeViewerProps = {
    chunk: activeChunk,
    loading: chunkLoading,
    error: chunkError,
    onClose: handleCloseCodePanel,
    repoUrl: selectedRepo?.url,
    citationNumber: activeCitationNumber,
  };

  return (
    <div
      className={cn(
        "grid h-dvh w-full overflow-hidden bg-[#0e1424] text-[#e6ebf5]",
        "grid-cols-1",
        codePanelOpen
          ? "lg:grid-cols-[272px_minmax(0,1fr)_minmax(360px,41%)]"
          : "lg:grid-cols-[272px_minmax(0,1fr)]"
      )}
    >
      {/* Desktop Sidebar */}
      <div className="hidden min-h-0 border-r border-[#1a2338] lg:block">
        <Sidebar {...sidebarProps} />
      </div>

      {/* Main Chat Panel */}
      <ChatPanel
        selectedRepo={selectedRepo}
        messages={messages}
        onAsk={handleAsk}
        asking={asking}
        activeChunkId={activeChunk?.id ?? null}
        onOpenCitation={handleOpenCitation}
        onOpenSidebar={() => setMobileSidebarOpen(true)}
        onToggleCodePanel={handleToggleCodePanel}
        codePanelOpen={codePanelOpen}
        hasActiveChunk={Boolean(activeChunk)}
      />

      {/* Desktop Code Panel */}
      {codePanelOpen && (
        <div className="hidden min-h-0 border-l border-[#1a2338] lg:block">
          <CodeViewer {...codeViewerProps} />
        </div>
      )}

      {/* Mobile Sidebar Slide-over Sheet */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent side="left" hideClose className="p-0 lg:hidden">
          <SheetTitle>Repositories</SheetTitle>
          <SheetDescription>
            Add a public GitHub repository or select an indexed repository.
          </SheetDescription>
          <Sidebar
            {...sidebarProps}
            onClose={() => setMobileSidebarOpen(false)}
          />
        </SheetContent>
      </Sheet>

      {/* Mobile Code Panel Slide-over Sheet */}
      <Sheet open={mobileCodeOpen} onOpenChange={setMobileCodeOpen}>
        <SheetContent side="right" hideClose className="p-0 lg:hidden">
          <SheetTitle>Cited source code</SheetTitle>
          <SheetDescription>
            View the highlighted source lines for the selected citation.
          </SheetDescription>
          <CodeViewer
            {...codeViewerProps}
            onClose={() => setMobileCodeOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}
