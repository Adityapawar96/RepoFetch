import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Terminal } from "lucide-react";
import {
  askRepo,
  clearMessages,
  deleteRepo,
  embedRepo,
  fetchChunk,
  getMe,
  getRepoStatus,
  ingestRepo,
  listMessages,
  listRepos,
  reindexRepo,
  setUnauthorizedHandler,
} from "./api.js";
import AuthScreen from "./components/AuthScreen.jsx";
import ChatPanel from "./components/ChatPanel.jsx";
import CodeViewer from "./components/CodeViewer.jsx";
import DesktopPanels from "./components/DesktopPanels.jsx";
import IndexRepoArrow from "./components/IndexRepoArrow.jsx";
import Sidebar from "./components/Sidebar.jsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "./components/ui/sheet.jsx";
import { authClient, clearCachedToken } from "./lib/auth.js";
import { useTheme } from "./lib/theme.js";

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const { data: sessionData, isPending: sessionPending, refetch: refetchSession } =
    authClient.useSession();
  const user = sessionData?.user || null;

  const [usage, setUsage] = useState(null);
  const [repos, setRepos] = useState([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [selectedRepoId, setSelectedRepoId] = useState(null);
  const [messagesByRepo, setMessagesByRepo] = useState({});
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [ingesting, setIngesting] = useState(false);
  const [reindexingRepoId, setReindexingRepoId] = useState(null);
  const [ingestStatus, setIngestStatus] = useState("");
  const [ingestError, setIngestError] = useState("");
  const [embedProgress, setEmbedProgress] = useState(null);
  const pollTimerRef = useRef(null);

  const [asking, setAsking] = useState(false);
  const chatScrollPositionsRef = useRef({});

  const [activeChunk, setActiveChunk] = useState(null);
  const [activeCitationNumber, setActiveCitationNumber] = useState(null);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [chunkError, setChunkError] = useState("");

  const [show, setShow] = useState(() => {
    const defaults = { sidebar: true, chat: true, code: false };
    try {
      const saved = JSON.parse(localStorage.getItem("rf-panels"));
      // Keep the code panel closed until a citation is clicked on load.
      return { ...defaults, ...saved, code: false };
    } catch {
      return defaults;
    }
  });
  const [isDesktop, setIsDesktop] = useState(() =>
    window.matchMedia("(min-width: 1024px)").matches
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileCodeOpen, setMobileCodeOpen] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);

  const selectedRepo = useMemo(
    () => repos.find((r) => r.repo_id === selectedRepoId) || null,
    [repos, selectedRepoId]
  );

  const messages = selectedRepoId ? messagesByRepo[selectedRepoId] || [] : [];

  function stopStatusPolling() {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }

  function startStatusPolling(repoId) {
    stopStatusPolling();
    pollTimerRef.current = setInterval(async () => {
      try {
        const st = await getRepoStatus(repoId);
        setEmbedProgress({
          done: st.embed_done ?? st.total_embedded ?? 0,
          total: st.embed_total ?? st.total_chunks ?? 0,
          message: st.index_message || "",
        });
      } catch {
        // Ignore transient polling failures while main request finishes.
      }
    }, 1200);
  }

  const refreshProfileAndUsage = useCallback(async () => {
    try {
      const me = await getMe();
      setUsage(me.usage || null);
    } catch {
      // Non-fatal if quota badge can't refresh immediately.
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    stopStatusPolling();
    clearCachedToken();
    try {
      await authClient.signOut();
    } catch {
      // Clear local state regardless of network hiccup.
    }
    setRepos([]);
    setSelectedRepoId(null);
    setMessagesByRepo({});
    setActiveChunk(null);
    setActiveCitationNumber(null);
    setUsage(null);
    setIngestStatus("");
    setIngestError("");
    await refetchSession?.();
  }, [refetchSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      handleSignOut();
    });
    return () => setUnauthorizedHandler(null);
  }, [handleSignOut]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const handleDesktop = (e) => {
      setIsDesktop(e.matches);
      if (e.matches) {
        setMobileSidebarOpen(false);
        setMobileCodeOpen(false);
      }
    };
    mq.addEventListener("change", handleDesktop);
    return () => mq.removeEventListener("change", handleDesktop);
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!user?.id) return;
    setReposLoading(true);
    setIngestError("");
    setApiUnavailable(false);
    try {
      const [data, me] = await Promise.all([listRepos(), getMe()]);
      setRepos(data);
      setUsage(me.usage || null);
      // Always start on New Chat; only keep a previously selected repo if it is still in the list.
      setSelectedRepoId((prev) =>
        prev && data.some((r) => r.repo_id === prev) ? prev : null
      );
    } catch (err) {
      const isProd = Boolean(import.meta.env.PROD);
      setApiUnavailable(true);
      setIngestError(
        isProd
          ? "Server is waking up, please retry."
          : `Could not reach backend API (${err.message}). Make sure FastAPI is running on http://127.0.0.1:8000.`
      );
    } finally {
      setReposLoading(false);
    }
  }, [user?.id]);

  // Load user profile/usage and ONLY this user's repositories whenever session becomes active.
  useEffect(() => {
    if (!user?.id) {
      setRepos([]);
      setSelectedRepoId(null);
      setMessagesByRepo({});
      setUsage(null);
      setApiUnavailable(false);
      return;
    }

    loadWorkspace();
    return () => {
      stopStatusPolling();
    };
  }, [user?.id, loadWorkspace]);

  // Load persisted per-user chat history when selecting a repo.
  useEffect(() => {
    if (!user?.id || !selectedRepoId) return;
    let cancelled = false;

    async function loadHistory() {
      setMessagesLoading(true);
      try {
        const history = await listMessages(selectedRepoId);
        if (!cancelled) {
          setMessagesByRepo((prev) => ({
            ...prev,
            [selectedRepoId]: history,
          }));
        }
      } catch {
        // Leave existing messages intact if fetch fails transiently.
      } finally {
        if (!cancelled) {
          setMessagesLoading(false);
        }
      }
    }

    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [user?.id, selectedRepoId]);

  function handleSelectRepo(repoId) {
    setSelectedRepoId(repoId);
    setActiveChunk(null);
    setActiveCitationNumber(null);
    setChunkError("");
    setMobileSidebarOpen(false);
  }

  function handleNewChat() {
    setSelectedRepoId(null);
    setActiveChunk(null);
    setActiveCitationNumber(null);
    setChunkError("");
    setMobileSidebarOpen(false);
  }

  async function handleIngestAndEmbed(url) {
    setIngesting(true);
    setReindexingRepoId(null);
    setIngestError("");
    setEmbedProgress(null);
    setIngestStatus("Step 1/2: Cloning repository and scanning all supported files...");
    try {
      const ingestResult = await ingestRepo(url);

      // Shared public repo already cached with embeddings — link instantly with zero re-embedding!
      if (ingestResult.reused_shared_repo) {
        const updated = await listRepos();
        setRepos(updated);
        setSelectedRepoId(ingestResult.repo_id);
        setActiveChunk(null);
        setActiveCitationNumber(null);
        setIngestStatus(
          `Added ${ingestResult.name} from shared cache (${ingestResult.chunks_reused} embeddings reused).`
        );
        setEmbedProgress(null);
        setMobileSidebarOpen(false);
        await refreshProfileAndUsage();
        return true;
      }

      setEmbedProgress({
        done: ingestResult.chunks_reused || 0,
        total: ingestResult.chunks_saved || 0,
        message: `Found ${ingestResult.files_indexed ?? ingestResult.files_scanned} files (${ingestResult.chunks_reused || 0} unchanged chunks reused)...`,
      });
      setIngestStatus(
        `Step 2/2: Embedding ${ingestResult.chunks_needing_embed ?? ingestResult.chunks_saved} chunks...`
      );
      startStatusPolling(ingestResult.repo_id);
      const embedResult = await embedRepo(ingestResult.repo_id);
      stopStatusPolling();

      const updated = await listRepos();
      setRepos(updated);
      setSelectedRepoId(ingestResult.repo_id);
      setActiveChunk(null);
      setActiveCitationNumber(null);
      const langCount = Object.keys(ingestResult.languages || {}).length;
      setIngestStatus(
        `Ready: ${ingestResult.name} — ${ingestResult.files_indexed ?? ingestResult.files_scanned} files (${langCount} languages), ${embedResult.total_embedded}/${embedResult.total_chunks} chunks embedded.`
      );
      setEmbedProgress(null);
      setMobileSidebarOpen(false);
      await refreshProfileAndUsage();
      return true;
    } catch (err) {
      stopStatusPolling();
      setEmbedProgress(null);
      setIngestStatus("");
      setIngestError(err.message);
      return false;
    } finally {
      setIngesting(false);
    }
  }

  async function handleReindexRepo(repoId) {
    const repo = repos.find((r) => r.repo_id === repoId);
    if (!repo || ingesting) return;

    setIngesting(true);
    setReindexingRepoId(repoId);
    setIngestError("");
    setEmbedProgress({ done: 0, total: 0, message: `Re-indexing ${repo.name}...` });
    setIngestStatus(`Re-indexing ${repo.name} (unchanged embeddings are preserved)...`);
    startStatusPolling(repoId);

    try {
      const result = await reindexRepo(repoId);
      stopStatusPolling();
      const updated = await listRepos();
      setRepos(updated);
      setSelectedRepoId(repoId);
      setActiveChunk(null);
      setActiveCitationNumber(null);
      setEmbedProgress(null);
      setIngestStatus(
        `Re-indexed ${repo.name}: ${result.files_indexed ?? result.files_scanned} files, ${result.chunks_reused || 0} reused, ${result.embedded_now || 0} newly embedded.`
      );
    } catch (err) {
      stopStatusPolling();
      setEmbedProgress(null);
      setIngestStatus("");
      setIngestError(err.message);
    } finally {
      setIngesting(false);
      setReindexingRepoId(null);
    }
  }

  async function handleRemoveRepo(repoId) {
    try {
      await deleteRepo(repoId);
      const updated = await listRepos();
      setRepos(updated);
      setMessagesByRepo((prev) => {
        const next = { ...prev };
        delete next[repoId];
        return next;
      });
      if (selectedRepoId === repoId) {
        setSelectedRepoId(updated.length > 0 ? updated[0].repo_id : null);
        setActiveChunk(null);
        setActiveCitationNumber(null);
      }
      setIngestStatus("Removed repository from your list.");
    } catch (err) {
      setIngestError(err.message);
    }
  }

  async function handleClearChat() {
    if (!selectedRepoId) return;
    const repoId = selectedRepoId;
    try {
      await clearMessages(repoId);
      setMessagesByRepo((prev) => ({ ...prev, [repoId]: [] }));
      setActiveChunk(null);
      setActiveCitationNumber(null);
    } catch (err) {
      setIngestError(err.message);
    }
  }

  async function handleAsk(question) {
    if (!selectedRepoId) return;
    const repoId = selectedRepoId;
    const tempUserMsg = { id: `u-${Date.now()}`, role: "user", text: question };

    setMessagesByRepo((prev) => ({
      ...prev,
      [repoId]: [...(prev[repoId] || []), tempUserMsg],
    }));
    setAsking(true);

    try {
      const data = await askRepo(repoId, question);
      const botMsg = data.assistant_message || {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: data.answer,
        found: data.found,
        model: data.model,
        citations: data.citations || [],
      };
      setMessagesByRepo((prev) => {
        const existing = prev[repoId] || [];
        const replaced = data.user_message
          ? existing.map((m) => (m.id === tempUserMsg.id ? data.user_message : m))
          : existing;
        return {
          ...prev,
          [repoId]: [...replaced, botMsg],
        };
      });
      if (data.questions_used_today != null) {
        setUsage((prev) => ({
          repos_added: prev?.repos_added ?? 0,
          repos_limit: prev?.repos_limit ?? 5,
          questions_asked: data.questions_used_today,
          questions_limit: data.questions_limit ?? prev?.questions_limit ?? 30,
        }));
      }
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
    setShow((v) => ({ ...v, code: true }));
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
      setChunkError(
        err.status === 404
          ? "This code changed since the answer was given."
          : err.message
      );
    } finally {
      setChunkLoading(false);
    }
  }

  // At least one of chat or code always stays visible.
  const togglePanel = useCallback((name) => {
    setShow((v) => {
      const next = { ...v, [name]: !v[name] };
      return next.chat || next.code ? next : v;
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("rf-panels", JSON.stringify({ ...show, code: false }));
    } catch {
      // Storage can be blocked; the layout still works.
    }
  }, [show]);

  useEffect(() => {
    const keys = { Digit1: "sidebar", Digit2: "chat", Digit3: "code" };
    const onKey = (e) => {
      if (e.altKey && keys[e.code]) {
        e.preventDefault();
        togglePanel(keys[e.code]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePanel]);

  function handleCloseCodePanel() {
    setActiveChunk(null);
    setActiveCitationNumber(null);
    setChunkError("");
    setShow((v) => (v.chat ? { ...v, code: false } : { ...v, chat: true, code: false }));
    setMobileCodeOpen(false);
  }

  function handleToggleCodePanel() {
    if (window.matchMedia("(max-width: 1023px)").matches) {
      setMobileCodeOpen((open) => !open);
    } else {
      togglePanel("code");
    }
  }

  // Session restoration splash (prevents login screen flash on refresh).
  if (sessionPending) {
    return (
      <div className="flex h-dvh w-full flex-col items-center justify-center gap-3 bg-[var(--rf-ground)] text-[var(--rf-text)]">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded border border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]">
          <Terminal className="h-4 w-4" strokeWidth={2.2} />
        </span>
        <div className="flex items-center gap-2 font-mono text-xs text-[var(--rf-text-subtle)]">
          <Loader2 className="spin-snap h-3.5 w-3.5 text-[var(--rf-primary)]" />
          <span>Restoring session</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={() => refetchSession?.()}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const sidebarProps = {
    repos,
    reposLoading,
    selectedRepoId,
    onSelectRepo: handleSelectRepo,
    onNewChat: handleNewChat,
    onIngestAndEmbed: handleIngestAndEmbed,
    onReindexRepo: handleReindexRepo,
    onRemoveRepo: handleRemoveRepo,
    ingesting,
    reindexingRepoId,
    ingestStatus,
    ingestError,
    onRetryLoad: apiUnavailable ? loadWorkspace : null,
    embedProgress,
    user,
    usage,
    onSignOut: handleSignOut,
  };

  const codeViewerProps = {
    chunk: activeChunk,
    loading: chunkLoading,
    error: chunkError,
    onClose: handleCloseCodePanel,
    repoUrl: selectedRepo?.url,
    citationNumber: activeCitationNumber,
    isDark,
  };

  const chatPanel = (
    <ChatPanel
      selectedRepo={selectedRepo}
      hasRepos={repos.length > 0}
      messages={messages}
      messagesLoading={messagesLoading}
      onAsk={handleAsk}
      onClearChat={handleClearChat}
      asking={asking}
      activeChunk={activeChunk}
      activeChunkId={activeChunk?.id ?? null}
      activeCitationNumber={activeCitationNumber}
      onOpenCitation={handleOpenCitation}
      onOpenSidebar={() => setMobileSidebarOpen(true)}
      onToggleCodePanel={handleToggleCodePanel}
      codePanelOpen={isDesktop ? show.code : mobileCodeOpen}
      hasActiveChunk={Boolean(activeChunk)}
      isDark={isDark}
      onToggleTheme={toggleTheme}
      connectionError={apiUnavailable ? ingestError : ""}
      onRetryConnection={apiUnavailable ? loadWorkspace : null}
      scrollPositionsRef={chatScrollPositionsRef}
    />
  );

  return (
    <div className="h-dvh w-full overflow-hidden bg-[var(--rf-ground)] text-[var(--rf-text)]">
      {isDesktop ? (
        <DesktopPanels
          show={show}
          onToggle={togglePanel}
          sidebar={<Sidebar {...sidebarProps} />}
          chat={chatPanel}
          code={<CodeViewer {...codeViewerProps} />}
        />
      ) : (
        <div className="grid h-full grid-cols-1 grid-rows-1">{chatPanel}</div>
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

      {/* Curved dotted arrow pointing from the first New Chat card to "Index repo" */}
      <IndexRepoArrow active={isDesktop && show.sidebar && !selectedRepo} />
    </div>
  );
}
