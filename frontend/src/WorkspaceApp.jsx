import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import "@fontsource/jetbrains-mono/latin-600.css";
import "@fontsource/noto-sans-devanagari/devanagari-400.css";
import "@fontsource/noto-sans-devanagari/devanagari-500.css";
import "@fontsource/noto-sans-devanagari/devanagari-600.css";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

let activeBadgeVt = null;
let activeBadgeSourceEl = null;

function clearBadgeTransitionNames() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll("[data-rf-code-badge], [data-rf-doc-badge], [data-rf-source-idx]")
    .forEach((el) => {
      el.style.viewTransitionName = "";
    });
  if (activeBadgeSourceEl) {
    activeBadgeSourceEl.style.viewTransitionName = "";
    activeBadgeSourceEl = null;
  }
}

function runBadgeTransition(sourceEl, targetSelector, applyState) {
  if (activeBadgeVt) {
    try {
      activeBadgeVt.skipTransition();
    } catch {
      // Transition may already be finishing.
    }
    activeBadgeVt = null;
  }
  clearBadgeTransitionNames();

  if (
    typeof document === "undefined" ||
    !document.startViewTransition ||
    prefersReducedMotion() ||
    !sourceEl
  ) {
    applyState();
    return;
  }
  activeBadgeSourceEl = sourceEl;
  sourceEl.style.viewTransitionName = "rf-active-cite-badge";
  let vt;
  try {
    vt = document.startViewTransition(() => {
      if (sourceEl) sourceEl.style.viewTransitionName = "";
      flushSync(applyState);
      const target = document.querySelector(targetSelector);
      if (target) target.style.viewTransitionName = "rf-active-cite-badge";
    });
  } catch {
    clearBadgeTransitionNames();
    applyState();
    return;
  }
  activeBadgeVt = vt;
  vt.ready.catch(() => {});
  vt.finished
    .catch(() => {})
    .finally(() => {
      if (activeBadgeVt === vt) {
        activeBadgeVt = null;
        clearBadgeTransitionNames();
      }
    });
}
import {
  askDocumentsStream,
  askRepoStream,
  checkRepoUpdates,
  clearDocumentMessages,
  clearMessages,
  deleteDocument,
  deleteRepo,
  embedRepo,
  fetchChunk,
  getDocumentPage,
  getMe,
  getRepoStatus,
  ingestRepo,
  listDocumentMessages,
  listDocuments,
  listMessages,
  listRepos,
  reindexRepo,
  retryDocument,
  setUnauthorizedHandler,
  stopEmbedRepo,
  uploadDocuments,
} from "./api.js";
import ChatPanel from "./components/ChatPanel.jsx";
import DesktopPanels from "./components/DesktopPanels.jsx";
import DocumentChatPanel from "./components/DocumentChatPanel.jsx";
import DocumentSidebar from "./components/DocumentSidebar.jsx";
import Sidebar from "./components/Sidebar.jsx";

const CodeViewer = lazy(() => import("./components/CodeViewer.jsx"));
const DocumentViewer = lazy(() => import("./components/DocumentViewer.jsx"));
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "./components/ui/sheet.jsx";
import { authClient, clearCachedToken } from "./lib/auth.js";
import {
  clearSessionResourceCaches,
  evictDocumentCache,
  evictRepoChunkCache,
  getCachedChunk,
  getCachedDocPage,
  setCachedChunk,
  setCachedDocPage,
} from "./lib/docCache.js";
import { createWordStreamer } from "./lib/streamReveal.js";
import { useBackToClose } from "./lib/useBackToClose.js";

export default function WorkspaceApp({ user, refetchSession, isDark, toggleTheme }) {
  const [usage, setUsage] = useState(null);
  const [repos, setRepos] = useState([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [selectedRepoId, setSelectedRepoId] = useState(null);
  const [messagesByRepo, setMessagesByRepo] = useState({});
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [ingesting, setIngesting] = useState(false);
  const [reindexingRepoId, setReindexingRepoId] = useState(null);
  const [stoppingRepoId, setStoppingRepoId] = useState(null);
  const [ingestStatus, setIngestStatus] = useState("");
  const [ingestError, setIngestError] = useState("");
  const [embedProgress, setEmbedProgress] = useState(null);
  const [celebratedRepoId, setCelebratedRepoId] = useState(null);
  const [repoUpdatesById, setRepoUpdatesById] = useState({});
  const checkedUpdatesRef = useRef({});
  const pollTimerRef = useRef(null);
  const pollMetaRef = useRef(null);

  function triggerFirstIndexCelebration(repoId) {
    try {
      if (localStorage.getItem("rf-first-index-celebrated") === "true") return;
      localStorage.setItem("rf-first-index-celebrated", "true");
    } catch {
      // Storage blocked; still show the single pulse this session.
    }
    setCelebratedRepoId(repoId);
  }

  const [askingByRepo, setAskingByRepo] = useState({});
  const [stoppedNoticeByRepo, setStoppedNoticeByRepo] = useState({});
  const [restoredQuestionByRepo, setRestoredQuestionByRepo] = useState({});
  const askControllersRef = useRef({});
  const docAskControllerRef = useRef(null);
  const [docStoppedNotice, setDocStoppedNotice] = useState("");
  const [docRestoredQuestion, setDocRestoredQuestion] = useState(null);
  const chatScrollPositionsRef = useRef({});
  const chunkReqRef = useRef(0);
  const docPageReqRef = useRef(0);
  const reposLoadedRef = useRef(false);
  const loadedRepoMessagesRef = useRef(new Set());
  const docsLoadedRef = useRef(false);
  const docsPrefetchedUserRef = useRef(null);
  const docsLoadPromiseRef = useRef(null);

  const [activeChunk, setActiveChunk] = useState(null);
  const [activeCitationNumber, setActiveCitationNumber] = useState(null);
  const [isSameFileCitation, setIsSameFileCitation] = useState(false);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [chunkError, setChunkError] = useState("");

  // Always start on the Add new repo page (repos section, no repo selected).
  const [section, setSection] = useState("repos");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("rf-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [scrollToBottomTrigger, setScrollToBottomTrigger] = useState(0);

  // Documents section state (strictly separate from repo chat)
  const [documents, setDocuments] = useState([]);
  const [docLimits, setDocLimits] = useState({ max_mb: 10, max_pages: 100, max_docs: 10 });
  const [docsLoading, setDocsLoading] = useState(false);
  const [docUploading, setDocUploading] = useState(false);
  const [docUploadError, setDocUploadError] = useState("");
  const [docUploadWarnings, setDocUploadWarnings] = useState([]);
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [docMessages, setDocMessages] = useState([]);
  const [docMessagesLoading, setDocMessagesLoading] = useState(false);
  const [docAsking, setDocAsking] = useState(false);
  const [activeDocPage, setActiveDocPage] = useState(null);
  const [activeDocCitationNum, setActiveDocCitationNum] = useState(null);
  const [docPageLoading, setDocPageLoading] = useState(false);
  const [docPageError, setDocPageError] = useState("");
  const docPollRef = useRef(null);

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

  useBackToClose(mobileSidebarOpen, () => setMobileSidebarOpen(false));
  useBackToClose(mobileCodeOpen, () => setMobileCodeOpen(false));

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
    pollMetaRef.current = null;
  }

  function startStatusPolling(repoId, meta = {}) {
    stopStatusPolling();
    pollMetaRef.current = { repoId, ...meta };
    const tick = async () => {
      try {
        const st = await getRepoStatus(repoId);
        const status = st.index_status || "ready";
        const done = st.embed_done ?? st.total_embedded ?? 0;
        const total = st.embed_total ?? st.total_chunks ?? 0;
        const cooldownSeconds = st.cooldown_seconds ?? 0;
        const resetAt = st.reset_at || null;
        setEmbedProgress({
          repoId,
          status,
          done,
          total,
          message: st.index_message || "",
          cooldownSeconds,
          resetAt,
        });

        if (status === "ready") {
          const doneMeta = pollMetaRef.current;
          stopStatusPolling();
          const updated = await listRepos();
          setRepos(updated);
          if (doneMeta?.selectOnComplete) {
            setSelectedRepoId(repoId);
            setActiveChunk(null);
            setActiveCitationNumber(null);
            setMobileSidebarOpen(false);
          }
          setIngesting(false);
          setReindexingRepoId(null);
          setEmbedProgress(null);
          setIngestStatus(
            st.index_message || "Repository is ready."
          );
          triggerFirstIndexCelebration(repoId);
          await refreshProfileAndUsage();
        } else if (status === "daily_limit") {
          stopStatusPolling();
          const updated = await listRepos();
          setRepos(updated);
          setIngesting(false);
          setReindexingRepoId(null);
          setIngestStatus("");
          await refreshProfileAndUsage();
        } else if (status === "stopped") {
          stopStatusPolling();
          const updated = await listRepos();
          setRepos(updated);
          setIngesting(false);
          setReindexingRepoId(null);
          setStoppingRepoId(null);
          setEmbedProgress(null);
          setIngestStatus(
            st.index_message || "Indexing stopped. Click Re-index to resume."
          );
          await refreshProfileAndUsage();
        } else if (status === "failed") {
          stopStatusPolling();
          const updated = await listRepos();
          setRepos(updated);
          setIngesting(false);
          setReindexingRepoId(null);
          setEmbedProgress(null);
          setIngestStatus("");
          setIngestError(
            st.index_message || "Embedding paused due to an error. Click re-index to resume."
          );
        }
      } catch {
        // Ignore transient polling failures while background job runs.
      }
    };
    tick();
    pollTimerRef.current = setInterval(tick, 1500);
  }

  // Smoothly tick down cooldown seconds between backend status polls.
  useEffect(() => {
    if (embedProgress?.status !== "cooling_down" || !(embedProgress?.cooldownSeconds > 0)) {
      return undefined;
    }
    const id = setInterval(() => {
      setEmbedProgress((prev) =>
        prev && prev.status === "cooling_down" && prev.cooldownSeconds > 0
          ? { ...prev, cooldownSeconds: Math.max(0, prev.cooldownSeconds - 1) }
          : prev
      );
    }, 1000);
    return () => clearInterval(id);
  }, [embedProgress?.status, embedProgress?.cooldownSeconds]);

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
    Object.values(askControllersRef.current).forEach((entry) => {
      try { entry.controller.abort(); } catch {}
    });
    askControllersRef.current = {};
    try { docAskControllerRef.current?.controller.abort(); } catch {}
    docAskControllerRef.current = null;
    clearCachedToken();
    clearSessionResourceCaches();
    reposLoadedRef.current = false;
    loadedRepoMessagesRef.current.clear();
    docsLoadedRef.current = false;
    docsPrefetchedUserRef.current = null;
    docsLoadPromiseRef.current = null;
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
    setDocuments([]);
    setSelectedDocIds([]);
    setDocMessages([]);
    setActiveDocPage(null);
    setActiveDocCitationNum(null);
    setDocUploadError("");
    setDocUploadWarnings([]);
    if (docPollRef.current) {
      clearInterval(docPollRef.current);
      docPollRef.current = null;
    }
    await refetchSession?.();
  }, [refetchSession]);

  useEffect(() => {
    try {
      localStorage.setItem("rf-section", section);
    } catch {
      // Ignore storage failures.
    }
  }, [section]);

  useEffect(() => {
    try {
      localStorage.setItem("rf-sidebar-collapsed", String(sidebarCollapsed));
    } catch {
      // Ignore storage failures.
    }
  }, [sidebarCollapsed]);

  const loadDocumentsWorkspace = useCallback(
    ({ silent = false, force = false } = {}) => {
      if (!user?.id) return Promise.resolve();
      if (docsLoadPromiseRef.current && !force) {
        if (!silent && !docsLoadedRef.current) {
          setDocsLoading(true);
          setDocMessagesLoading(true);
        }
        return docsLoadPromiseRef.current;
      }

      const showLoading = !silent && !docsLoadedRef.current;
      if (showLoading) {
        setDocsLoading(true);
        setDocMessagesLoading(true);
      }
      if (!silent) {
        setDocUploadError("");
      }

      const docsTask = listDocuments().then((docResp) => {
        setDocuments(docResp.documents || []);
        if (docResp.limits) setDocLimits(docResp.limits);
        docsLoadedRef.current = true;
        setDocsLoading(false);
      });

      const msgsTask = listDocumentMessages().then((hist) => {
        setDocMessages(hist || []);
        setDocMessagesLoading(false);
      });

      const promise = Promise.allSettled([docsTask, msgsTask])
        .then((results) => {
          const failed = results.find((r) => r.status === "rejected");
          if (failed && !silent) {
            const err = failed.reason;
            setDocUploadError(
              import.meta.env.PROD
                ? "Server is waking up, please retry."
                : `Could not load documents (${err?.message || "unknown error"}).`
            );
          }
        })
        .finally(() => {
          setDocsLoading(false);
          setDocMessagesLoading(false);
          if (docsLoadPromiseRef.current === promise) {
            docsLoadPromiseRef.current = null;
          }
        });

      docsLoadPromiseRef.current = promise;
      return promise;
    },
    [user?.id]
  );

  useEffect(() => {
    if (user?.id && section === "documents") {
      // Show already-loaded docs/chat instantaneously while refreshing silently in background.
      loadDocumentsWorkspace({ silent: docsLoadedRef.current });
    }
  }, [user?.id, section, loadDocumentsWorkspace]);

  // Poll document processing status ONLY while at least one document is actively processing.
  useEffect(() => {
    const busy =
      user?.id &&
      section === "documents" &&
      documents.some((d) => ["uploading", "reading", "ocr", "indexing"].includes(d.status));
    if (!busy) {
      if (docPollRef.current) {
        clearInterval(docPollRef.current);
        docPollRef.current = null;
      }
      return;
    }
    docPollRef.current = setInterval(async () => {
      try {
        const docResp = await listDocuments();
        setDocuments(docResp.documents || []);
        if (docResp.limits) setDocLimits(docResp.limits);
      } catch {
        // Ignore transient polling failures.
      }
    }, 1500);
    return () => {
      if (docPollRef.current) {
        clearInterval(docPollRef.current);
        docPollRef.current = null;
      }
    };
  }, [user?.id, section, documents]);

  async function handleUploadDocs(files) {
    setDocUploading(true);
    setDocUploadError("");
    setDocUploadWarnings([]);
    try {
      const res = await uploadDocuments(files);
      if (res.errors && res.errors.length > 0) setDocUploadWarnings(res.errors);
      const docResp = await listDocuments();
      setDocuments(docResp.documents || []);
      if (docResp.limits) setDocLimits(docResp.limits);
    } catch (err) {
      setDocUploadError(err.message);
    } finally {
      setDocUploading(false);
    }
  }

  async function handleRetryDoc(docId) {
    setDocUploadError("");
    evictDocumentCache(docId);
    try {
      await retryDocument(docId);
      const docResp = await listDocuments();
      setDocuments(docResp.documents || []);
    } catch (err) {
      setDocUploadError(err.message);
    }
  }

  async function handleDeleteDoc(docId) {
    try {
      await deleteDocument(docId);
      evictDocumentCache(docId);
      startTransition(() => {
        setDocuments((prev) => prev.filter((d) => d.doc_id !== docId));
      });
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
      if (activeDocPage?.doc_id === docId) {
        setActiveDocPage(null);
        setActiveDocCitationNum(null);
      }
      const hist = await listDocumentMessages();
      setDocMessages(hist || []);
    } catch (err) {
      setDocUploadError(err.message);
    }
  }

  function handleStopAskDocs() {
    const active = docAskControllerRef.current;
    if (!active) return;
    docAskControllerRef.current = null;
    active.streamer?.stop();
    try { active.controller.abort(); } catch {}
    const partial = active.streamer?.getDisplayed() || "";
    if (partial.trim()) {
      setDocMessages((prev) =>
        prev.map((m) =>
          m.id === active.streamId ? { ...m, text: partial, streaming: false, stopped: true } : m
        )
      );
      setDocStoppedNotice("Stopped here — the server may still finish and count this question toward your daily limit.");
    } else {
      setDocMessages((prev) => prev.filter((m) => m.id !== active.tempId && m.id !== active.streamId));
      setDocRestoredQuestion({ text: active.question, seq: Date.now() });
      setDocStoppedNotice(
        "Stopped here — the server may still finish and count this question toward your daily limit."
      );
    }
    setDocAsking(false);
  }

  async function handleAskDocs(question, opts = {}) {
    if (docAsking) return;
    const now = Date.now();
    const tempId = `du-${now}`;
    const streamId = `da-stream-${now}`;
    const tempUser = { id: tempId, role: "user", text: question };
    const streamPlaceholder = {
      id: streamId,
      role: "assistant",
      text: "",
      citations: [],
      streaming: true,
      stage: "searching",
    };
    const controller = new AbortController();
    const streamer = createWordStreamer(
      (displayed) => {
        if (controller.signal.aborted) return;
        setDocMessages((prev) =>
          prev.map((m) => (m.id === streamId ? { ...m, text: displayed } : m))
        );
      },
      { intervalMs: 24 }
    );
    docAskControllerRef.current = { controller, tempId, streamId, question, streamer };
    setDocStoppedNotice("");
    setDocMessages((prev) => [...prev, tempUser, streamPlaceholder]);
    setDocAsking(true);
    try {
      const res = await askDocumentsStream(question, selectedDocIds, 6, {
        replaceAfterId: opts.replaceAfterId ?? null,
        signal: controller.signal,
        onEvent(eventName, data) {
          if (controller.signal.aborted) return;
          if (eventName === "user_message" && data?.user_message) {
            setDocMessages((prev) =>
              prev.map((m) => (m.id === tempId ? data.user_message : m))
            );
          } else if (eventName === "status") {
            setDocMessages((prev) =>
              prev.map((m) =>
                m.id === streamId
                  ? { ...m, stage: data?.stage || m.stage, stageLabel: data?.label || "" }
                  : m
              )
            );
          } else if (eventName === "delta" && data?.text) {
            streamer.push(data.text);
          }
        },
      });
      streamer.stop();
      if (controller.signal.aborted) return;
      setDocMessages((prev) => {
        const withoutOldReply = res.replaced_message_id
          ? prev.filter((m) => String(m.id) !== String(res.replaced_message_id))
          : prev;
        const withUser = res.user_message
          ? withoutOldReply.map((m) => (m.id === tempUser.id ? res.user_message : m))
          : withoutOldReply;
        return withUser.map((m) => (m.id === streamId ? res.assistant_message : m));
      });
      if (res.questions_used_today != null) {
        setUsage((prev) => ({
          repos_added: prev?.repos_added ?? 0,
          repos_limit: prev?.repos_limit ?? 5,
          questions_asked: res.questions_used_today,
          questions_limit: res.questions_limit ?? prev?.questions_limit ?? 30,
        }));
      }
    } catch (err) {
      streamer.stop();
      if (err?.name === "AbortError" || controller.signal.aborted) return;
      setDocMessages((prev) =>
        prev.map((m) =>
          m.id === streamId
            ? { id: `de-${Date.now()}`, role: "assistant", text: err.message, isError: true, citations: [] }
            : m
        )
      );
    } finally {
      streamer.stop();
      if (docAskControllerRef.current?.controller === controller) {
        docAskControllerRef.current = null;
        setDocAsking(false);
      }
    }
  }

  async function handleClearDocChat() {
    try {
      await clearDocumentMessages();
      setDocMessages([]);
      setActiveDocPage(null);
      setActiveDocCitationNum(null);
    } catch (err) {
      setDocUploadError(err.message);
    }
  }

  async function handleOpenDocPage(docOrCitation, pageNumber = 1, citationNum = null, sourceEl = null) {
    const docId = docOrCitation?.doc_id;
    if (!docId) return;
    const reqId = ++docPageReqRef.current;
    const cachedPage = getCachedDocPage(docId, pageNumber);
    if (cachedPage) {
      runBadgeTransition(sourceEl, "[data-rf-doc-badge]", () => {
        setShow((v) => ({ ...v, code: true }));
        setActiveDocCitationNum(citationNum);
        setActiveDocPage(cachedPage);
        setDocPageLoading(false);
        setDocPageError("");
        if (window.matchMedia("(max-width: 1023px)").matches) {
          setMobileCodeOpen(true);
        }
      });
      return;
    }

    const changingPage =
      !activeDocPage ||
      activeDocPage.doc_id !== docId ||
      activeDocPage.page_number !== pageNumber;
    let fetchSettled = false;
    const openUI = () => {
      setShow((v) => ({ ...v, code: true }));
      setActiveDocCitationNum(citationNum);
      if (window.matchMedia("(max-width: 1023px)").matches) {
        setMobileCodeOpen(true);
      }
      // WebKit may invoke the startViewTransition callback after a fast fetch already settled.
      if (!fetchSettled && changingPage) {
        setActiveDocPage(null);
        setDocPageLoading(true);
        setDocPageError("");
      }
    };
    runBadgeTransition(sourceEl, "[data-rf-doc-badge]", openUI);
    try {
      const page = await getDocumentPage(docId, pageNumber);
      setCachedDocPage(docId, pageNumber, page);
      if (reqId !== docPageReqRef.current) return;
      setActiveDocPage(page);
    } catch (err) {
      if (reqId !== docPageReqRef.current) return;
      setActiveDocPage(null);
      setDocPageError(err.message);
    } finally {
      fetchSettled = true;
      if (reqId === docPageReqRef.current) {
        setDocPageLoading(false);
      }
    }
  }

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
    if (!reposLoadedRef.current) {
      setReposLoading(true);
    }
    setIngestError("");
    setApiUnavailable(false);

    // Fetch profile/usage independently so repos render as soon as /repos responds.
    const meTask = getMe()
      .then((me) => {
        setUsage(me.usage || null);
      })
      .catch(() => {
        // Non-fatal if quota badge can't refresh immediately.
      });

    try {
      const data = await listRepos();
      reposLoadedRef.current = true;
      setRepos(data);
      // Always start on New Chat; only keep a previously selected repo if it is still in the list.
      setSelectedRepoId((prev) =>
        prev && data.some((r) => r.repo_id === prev) ? prev : null
      );
      // Automatically resume live progress polling if a background embedding job is still running.
      const activeJob = data.find((r) =>
        ["embedding", "cooling_down", "parsing"].includes(r.index_status)
      );
      if (activeJob) {
        setIngesting(true);
        setEmbedProgress({
          repoId: activeJob.repo_id,
          status: activeJob.index_status,
          done: activeJob.embed_done || 0,
          total: activeJob.embed_total || activeJob.chunk_count || 0,
          message: activeJob.index_message || "",
          cooldownSeconds: 0,
          resetAt: null,
        });
        startStatusPolling(activeJob.repo_id, { selectOnComplete: false, repoName: activeJob.name });
      }
      // Warm Documents silently in the background once per session so tab switching is instant.
      if (docsPrefetchedUserRef.current !== user.id) {
        docsPrefetchedUserRef.current = user.id;
        loadDocumentsWorkspace({ silent: true });
      }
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
    await meTask;
  }, [user?.id, loadDocumentsWorkspace]);

  // Load user profile/usage and ONLY this user's repositories whenever session becomes active.
  useEffect(() => {
    if (!user?.id) {
      clearSessionResourceCaches();
      reposLoadedRef.current = false;
      loadedRepoMessagesRef.current.clear();
      docsLoadedRef.current = false;
      docsPrefetchedUserRef.current = null;
      docsLoadPromiseRef.current = null;
      setRepos([]);
      setSelectedRepoId(null);
      setMessagesByRepo({});
      setRepoUpdatesById({});
      checkedUpdatesRef.current = {};
      setUsage(null);
      setApiUnavailable(false);
      return;
    }

    loadWorkspace();
    return () => {
      stopStatusPolling();
    };
  }, [user?.id, loadWorkspace]);

  // Check for newer commits on the selected repo (cached server-side; never auto-reindexes).
  useEffect(() => {
    if (!user?.id || !selectedRepo || selectedRepo.index_status !== "ready") return;
    const repoId = selectedRepo.repo_id;
    const key = `${repoId}:${selectedRepo.commit_sha || ""}`;
    if (checkedUpdatesRef.current[key]) return;
    checkedUpdatesRef.current[key] = true;
    let cancelled = false;
    checkRepoUpdates(repoId)
      .then((info) => {
        if (!cancelled && info) {
          setRepoUpdatesById((prev) => ({ ...prev, [repoId]: info }));
        }
      })
      .catch(() => {
        // Silent best-effort check; never interrupts chat.
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, selectedRepo?.repo_id, selectedRepo?.commit_sha, selectedRepo?.index_status]);

  // Load persisted per-user chat history when selecting a repo (instant if cached, revalidated in background).
  useEffect(() => {
    if (!user?.id || !selectedRepoId) return;
    let cancelled = false;
    const hasCached = loadedRepoMessagesRef.current.has(selectedRepoId);

    async function loadHistory() {
      if (!hasCached) {
        setMessagesLoading(true);
      } else {
        setMessagesLoading(false);
      }
      try {
        const history = await listMessages(selectedRepoId);
        loadedRepoMessagesRef.current.add(selectedRepoId);
        if (!cancelled) {
          setMessagesByRepo((prev) => ({
            ...prev,
            [selectedRepoId]: history,
          }));
        }
      } catch {
        // Leave existing messages intact if fetch fails transiently.
      } finally {
        if (!cancelled && !hasCached) {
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
          `Added ${ingestResult.name} from shared cache.`
        );
        setEmbedProgress(null);
        setIngesting(false);
        setMobileSidebarOpen(false);
        await refreshProfileAndUsage();
        return true;
      }

      setEmbedProgress({
        repoId: ingestResult.repo_id,
        status: "embedding",
        done: ingestResult.chunks_reused || 0,
        total: ingestResult.chunks_saved || 0,
        message: `Found ${ingestResult.files_indexed ?? ingestResult.files_scanned} files (${ingestResult.chunks_reused || 0} unchanged chunks reused)...`,
        cooldownSeconds: 0,
        resetAt: null,
      });
      setIngestStatus(
        `Step 2/2: Indexing ${ingestResult.name}...`
      );
      const embedResult = await embedRepo(ingestResult.repo_id);
      if (embedResult.index_status === "ready") {
        const updated = await listRepos();
        setRepos(updated);
        setSelectedRepoId(ingestResult.repo_id);
        setActiveChunk(null);
        setActiveCitationNumber(null);
        const langCount = Object.keys(ingestResult.languages || {}).length;
        setIngestStatus(
          `Ready: ${ingestResult.name} — ${ingestResult.files_indexed ?? ingestResult.files_scanned} files (${langCount} languages).`
        );
        triggerFirstIndexCelebration(ingestResult.repo_id);
        setEmbedProgress(null);
        setIngesting(false);
        setMobileSidebarOpen(false);
        await refreshProfileAndUsage();
        return true;
      }

      // Background job is running; polling updates UI until ready / daily_limit / failed.
      const updated = await listRepos();
      setRepos(updated);
      setSelectedRepoId(ingestResult.repo_id);
      startStatusPolling(ingestResult.repo_id, {
        selectOnComplete: true,
        repoName: ingestResult.name,
      });
      return true;
    } catch (err) {
      stopStatusPolling();
      setEmbedProgress(null);
      setIngestStatus("");
      setIngestError(err.message);
      setIngesting(false);
      return false;
    }
  }

  async function handleReindexRepo(repoId) {
    const repo = repos.find((r) => r.repo_id === repoId);
    if (!repo || ingesting) return;

    setIngesting(true);
    setReindexingRepoId(repoId);
    setIngestError("");
    setEmbedProgress({
      repoId,
      status: "parsing",
      done: 0,
      total: repo.chunk_count || 0,
      message: `Re-indexing ${repo.name}...`,
      cooldownSeconds: 0,
      resetAt: null,
    });
    setIngestStatus(`Re-indexing ${repo.name} (unchanged embeddings are preserved)...`);

    try {
      const result = await reindexRepo(repoId);
      evictRepoChunkCache(repoId);
      if (result.index_status === "ready") {
        const updated = await listRepos();
        setRepos(updated);
        setSelectedRepoId(repoId);
        setActiveChunk(null);
        setActiveCitationNumber(null);
        setRepoUpdatesById((prev) => {
          const next = { ...prev };
          delete next[repoId];
          return next;
        });
        Object.keys(checkedUpdatesRef.current).forEach((k) => {
          if (k.startsWith(`${repoId}:`)) delete checkedUpdatesRef.current[k];
        });
        setEmbedProgress(null);
        setIngesting(false);
        setReindexingRepoId(null);
        setIngestStatus(
          `Re-indexed ${repo.name}: ${result.files_indexed ?? result.files_scanned} files, ${result.chunks_reused || 0} reused.`
        );
        return;
      }

      const updated = await listRepos();
      setRepos(updated);
      startStatusPolling(repoId, { selectOnComplete: true, repoName: repo.name });
    } catch (err) {
      stopStatusPolling();
      setEmbedProgress(null);
      setIngestStatus("");
      setIngestError(err.message);
      setIngesting(false);
      setReindexingRepoId(null);
    }
  }

  async function handleStopEmbed(repoId) {
    if (!repoId || stoppingRepoId) return;
    setStoppingRepoId(repoId);
    setIngestError("");
    try {
      const res = await stopEmbedRepo(repoId);
      stopStatusPolling();
      const updated = await listRepos();
      setRepos(updated);
      setIngesting(false);
      setReindexingRepoId(null);
      setEmbedProgress(null);
      setIngestStatus(
        res.index_message || "Indexing stopped."
      );
    } catch (err) {
      setIngestError(err.message);
    } finally {
      setStoppingRepoId(null);
    }
  }

  async function handleRemoveRepo(repoId) {
    try {
      await deleteRepo(repoId);
      evictRepoChunkCache(repoId);
      loadedRepoMessagesRef.current.delete(repoId);
      const updated = await listRepos();
      startTransition(() => {
        setRepos(updated);
      });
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

  function handleStopAsk(repoId) {
    if (!repoId) return;
    const active = askControllersRef.current[repoId];
    if (!active) return;
    delete askControllersRef.current[repoId];
    active.streamer?.stop();
    try { active.controller.abort(); } catch {}
    const partial = active.streamer?.getDisplayed() || "";
    if (partial.trim()) {
      setMessagesByRepo((prev) => ({
        ...prev,
        [repoId]: (prev[repoId] || []).map((m) =>
          m.id === active.streamId ? { ...m, text: partial, streaming: false, stopped: true } : m
        ),
      }));
      setStoppedNoticeByRepo((prev) => ({
        ...prev,
        [repoId]: "Stopped here — the server may still finish and count this question toward your daily limit.",
      }));
    } else {
      setMessagesByRepo((prev) => ({
        ...prev,
        [repoId]: (prev[repoId] || []).filter((m) => m.id !== active.tempId && m.id !== active.streamId),
      }));
      setRestoredQuestionByRepo((prev) => ({
        ...prev,
        [repoId]: { text: active.question, seq: Date.now() },
      }));
      setStoppedNoticeByRepo((prev) => ({
        ...prev,
        [repoId]: "Stopped here — the server may still finish and count this question toward your daily limit.",
      }));
    }
    setAskingByRepo((prev) => {
      const next = { ...prev };
      delete next[repoId];
      return next;
    });
  }

  async function handleAsk(question, opts = {}) {
    if (!selectedRepoId) return;
    const repoId = selectedRepoId;
    if (askingByRepo[repoId]) return;
    const now = Date.now();
    const tempId = `u-${now}`;
    const streamId = `a-stream-${now}`;
    const tempUserMsg = { id: tempId, role: "user", text: question };
    const streamPlaceholder = {
      id: streamId,
      role: "assistant",
      text: "",
      citations: [],
      streaming: true,
      stage: "searching",
    };
    const controller = new AbortController();
    const streamer = createWordStreamer(
      (displayed) => {
        if (controller.signal.aborted) return;
        setMessagesByRepo((prev) => ({
          ...prev,
          [repoId]: (prev[repoId] || []).map((m) =>
            m.id === streamId ? { ...m, text: displayed } : m
          ),
        }));
      },
      { intervalMs: 24 }
    );
    askControllersRef.current[repoId] = { controller, tempId, streamId, question, streamer };

    setStoppedNoticeByRepo((prev) => {
      if (!prev[repoId]) return prev;
      const next = { ...prev };
      delete next[repoId];
      return next;
    });
    setMessagesByRepo((prev) => ({
      ...prev,
      [repoId]: [...(prev[repoId] || []), tempUserMsg, streamPlaceholder],
    }));
    setAskingByRepo((prev) => ({ ...prev, [repoId]: true }));

    try {
      const data = await askRepoStream(repoId, question, 5, {
        replaceAfterId: opts.replaceAfterId ?? null,
        signal: controller.signal,
        onEvent(eventName, evtData) {
          if (controller.signal.aborted) return;
          if (eventName === "user_message" && evtData?.user_message) {
            setMessagesByRepo((prev) => ({
              ...prev,
              [repoId]: (prev[repoId] || []).map((m) =>
                m.id === tempId ? evtData.user_message : m
              ),
            }));
          } else if (eventName === "status") {
            setMessagesByRepo((prev) => ({
              ...prev,
              [repoId]: (prev[repoId] || []).map((m) =>
                m.id === streamId ? { ...m, stage: evtData?.stage || m.stage } : m
              ),
            }));
          } else if (eventName === "delta" && evtData?.text) {
            streamer.push(evtData.text);
          }
        },
      });
      streamer.stop();
      if (controller.signal.aborted) return;
      const botMsg = data.assistant_message || {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: data.answer,
        found: data.found,
        model: data.model,
        citations: data.citations || [],
        follow_ups: data.follow_ups || [],
      };
      setMessagesByRepo((prev) => {
        const existing = prev[repoId] || [];
        const withoutOldReply = data.replaced_message_id
          ? existing.filter((m) => String(m.id) !== String(data.replaced_message_id))
          : existing;
        const withUser = data.user_message
          ? withoutOldReply.map((m) => (m.id === tempUserMsg.id ? data.user_message : m))
          : withoutOldReply;
        return {
          ...prev,
          [repoId]: withUser.map((m) => (m.id === streamId ? botMsg : m)),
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
      streamer.stop();
      if (err?.name === "AbortError" || controller.signal.aborted) return;
      const errMsg = {
        id: `e-${Date.now()}`,
        role: "assistant",
        text: err.message,
        isError: true,
        citations: [],
      };
      setMessagesByRepo((prev) => ({
        ...prev,
        [repoId]: (prev[repoId] || []).map((m) => (m.id === streamId ? errMsg : m)),
      }));
    } finally {
      streamer.stop();
      if (askControllersRef.current[repoId]?.controller === controller) {
        delete askControllersRef.current[repoId];
        setAskingByRepo((prev) => {
          const next = { ...prev };
          delete next[repoId];
          return next;
        });
      }
    }
  }

  async function handleOpenCitation(citation, citationNumber = null, sourceEl = null) {
    if (!selectedRepoId) return;
    const reqId = ++chunkReqRef.current;
    const repoId = selectedRepoId;
    const isMobile = window.matchMedia("(max-width: 1023px)").matches;
    const viewerOpenNow = isMobile ? mobileCodeOpen : show.code;
    const cachedChunk = getCachedChunk(repoId, citation.chunk_id);
    if (cachedChunk) {
      const sameFileCached = Boolean(
        viewerOpenNow && activeChunk && activeChunk.file_path === cachedChunk.file_path
      );
      runBadgeTransition(sourceEl, "[data-rf-code-badge]", () => {
        setIsSameFileCitation(sameFileCached);
        setShow((v) => ({ ...v, code: true }));
        setActiveCitationNumber(citationNumber);
        setActiveChunk(cachedChunk);
        setChunkLoading(false);
        setChunkError("");
        if (isMobile) {
          setMobileCodeOpen(true);
        }
      });
      return;
    }

    const sameFile = Boolean(
      viewerOpenNow && activeChunk && activeChunk.file_path === citation.file_path
    );
    const activeLines = sameFile
      ? (activeChunk.context_content ?? activeChunk.content ?? "").split("\n").length
      : 0;
    const activeStart = sameFile
      ? activeChunk.context_start_line ?? activeChunk.start_line ?? 1
      : 0;
    const citationAlreadyInView = Boolean(
      sameFile &&
        citation.start_line >= activeStart &&
        citation.end_line <= activeStart + activeLines - 1
    );
    let fetchSettled = false;
    const openUI = () => {
      setIsSameFileCitation(citationAlreadyInView);
      setShow((v) => ({ ...v, code: true }));
      setActiveCitationNumber(citationNumber);
      if (window.matchMedia("(max-width: 1023px)").matches) {
        setMobileCodeOpen(true);
      }
      // WebKit may invoke the startViewTransition callback after a fast fetch already settled.
      if (!fetchSettled) {
        if (!citationAlreadyInView) {
          setActiveChunk(null);
          setChunkLoading(true);
        } else {
          setChunkLoading(false);
        }
        setChunkError("");
      }
    };
    runBadgeTransition(sourceEl, "[data-rf-code-badge]", openUI);
    try {
      const chunk = await fetchChunk(repoId, citation.chunk_id);
      setCachedChunk(repoId, citation.chunk_id, chunk);
      if (reqId !== chunkReqRef.current) return;
      setActiveChunk(chunk);
    } catch (err) {
      if (reqId !== chunkReqRef.current) return;
      setActiveChunk(null);
      setChunkError(
        err.status === 404
          ? "This code changed since the answer was given."
          : err.message
      );
    } finally {
      fetchSettled = true;
      if (reqId === chunkReqRef.current) {
        setChunkLoading(false);
      }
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
    // Keep activeChunk & citation number intact so reopening the right sidebar restores the file.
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

  const handleSwitchSection = (next) => {
    setSection(next);
    setShow((v) => ({ ...v, sidebar: true, chat: true, code: false }));
    setScrollToBottomTrigger((n) => n + 1);
  };

  const sidebarProps = {
    repos,
    reposLoading,
    selectedRepoId,
    onSelectRepo: handleSelectRepo,
    onIngestAndEmbed: handleIngestAndEmbed,
    onReindexRepo: handleReindexRepo,
    onStopEmbed: handleStopEmbed,
    onRemoveRepo: handleRemoveRepo,
    ingesting,
    reindexingRepoId,
    stoppingRepoId,
    ingestStatus,
    ingestError,
    onRetryLoad: apiUnavailable ? loadWorkspace : null,
    embedProgress,
    celebratedRepoId,
    onCelebrationEnd: () => setCelebratedRepoId(null),
    section,
    onSwitchSection: handleSwitchSection,
    collapsed: sidebarCollapsed,
    onToggleCollapse: () => setSidebarCollapsed((v) => !v),
    user,
    usage,
    onSignOut: handleSignOut,
    isDark,
    onToggleTheme: toggleTheme,
  };

  const codeViewerProps = {
    chunk: activeChunk,
    loading: chunkLoading,
    error: chunkError,
    onClose: handleCloseCodePanel,
    repoUrl: selectedRepo?.url,
    citationNumber: activeCitationNumber,
    isSameFileCitation,
    isDark,
  };

  const chatPanel = (
    <ChatPanel
      selectedRepo={selectedRepo}
      hasRepos={repos.length > 0}
      messages={messages}
      messagesLoading={messagesLoading}
      onAsk={handleAsk}
      onStopAsking={() => handleStopAsk(selectedRepoId)}
      restoredQuestion={selectedRepoId ? restoredQuestionByRepo[selectedRepoId] || null : null}
      stoppedNotice={selectedRepoId ? stoppedNoticeByRepo[selectedRepoId] || "" : ""}
      onClearChat={handleClearChat}
      onIngestAndEmbed={handleIngestAndEmbed}
      onReindexRepo={handleReindexRepo}
      repoUpdate={selectedRepoId ? repoUpdatesById[selectedRepoId] || null : null}
      ingesting={ingesting}
      asking={Boolean(selectedRepoId && askingByRepo[selectedRepoId])}
      usage={usage}
      activeChunk={activeChunk}
      activeChunkId={activeChunk?.id ?? null}
      activeCitationNumber={activeCitationNumber}
      onOpenCitation={handleOpenCitation}
      onOpenSidebar={() => setMobileSidebarOpen(true)}
      onToggleCodePanel={handleToggleCodePanel}
      codePanelOpen={isDesktop ? show.code : mobileCodeOpen}
      isDark={isDark}
      onUsageRefresh={refreshProfileAndUsage}
      hasActiveChunk={Boolean(activeChunk)}
      connectionError={apiUnavailable ? ingestError : ""}
      onRetryConnection={apiUnavailable ? loadWorkspace : null}
      scrollPositionsRef={chatScrollPositionsRef}
      scrollToBottomTrigger={scrollToBottomTrigger}
    />
  );

  const docSidebarProps = {
    documents,
    limits: docLimits,
    docsLoading,
    uploading: docUploading,
    uploadError: docUploadError,
    uploadWarnings: docUploadWarnings,
    selectedDocIds,
    onToggleSelectDoc: (docId) =>
      setSelectedDocIds((prev) =>
        prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
      ),
    onSelectAllDocs: () =>
      setSelectedDocIds(documents.filter((d) => d.status === "ready").map((d) => d.doc_id)),
    onClearSelectedDocs: () => setSelectedDocIds([]),
    onUploadFiles: handleUploadDocs,
    onRetryDoc: handleRetryDoc,
    onDeleteDoc: handleDeleteDoc,
    onOpenDocViewer: (doc, pageNum) => handleOpenDocPage(doc, pageNum, null),
    onRetryLoad: docUploadError ? () => loadDocumentsWorkspace({ force: true }) : null,
    section,
    onSwitchSection: handleSwitchSection,
    collapsed: sidebarCollapsed,
    onToggleCollapse: () => setSidebarCollapsed((v) => !v),
    user,
    usage,
    onSignOut: handleSignOut,
    isDark,
    onToggleTheme: toggleTheme,
  };

  const docViewerProps = {
    page: activeDocPage,
    loading: docPageLoading,
    error: docPageError,
    citationNumber: activeDocCitationNum,
    onNavigatePage: (docId, nextPage) => handleOpenDocPage({ doc_id: docId }, nextPage, null),
    onClose: () => {
      // Keep activeDocPage & citation number intact so reopening the viewer restores the page.
      setShow((v) => (v.chat ? { ...v, code: false } : { ...v, chat: true, code: false }));
      setMobileCodeOpen(false);
    },
  };

  const docChatPanel = (
    <DocumentChatPanel
      documents={documents}
      selectedDocIds={selectedDocIds}
      messages={docMessages}
      messagesLoading={docMessagesLoading}
      asking={docAsking}
      usage={usage}
      activeDocPage={activeDocPage}
      activeCitationNumber={activeDocCitationNum}
      onAsk={handleAskDocs}
      onStopAsking={handleStopAskDocs}
      restoredQuestion={docRestoredQuestion}
      stoppedNotice={docStoppedNotice}
      onClearChat={handleClearDocChat}
      onOpenCitation={(c, num, el) => handleOpenDocPage(c, c.page_number, num, el)}
      onOpenSidebar={() => setMobileSidebarOpen(true)}
      onToggleViewer={handleToggleCodePanel}
      onUploadFiles={handleUploadDocs}
      uploading={docUploading}
      viewerOpen={isDesktop ? show.code : mobileCodeOpen}
      scrollPositionsRef={chatScrollPositionsRef}
      scrollToBottomTrigger={scrollToBottomTrigger}
    />
  );

  const activeSidebar =
    section === "documents" ? <DocumentSidebar {...docSidebarProps} /> : <Sidebar {...sidebarProps} />;
  const activeChat = section === "documents" ? docChatPanel : chatPanel;
  const viewerFallback = (
    <div className="flex h-full items-center justify-center bg-[var(--rf-code)] text-[13px] text-[var(--rf-text-muted)]">
      Loading viewer…
    </div>
  );
  const shouldMountCodeViewer =
    show.code || mobileCodeOpen || chunkLoading || Boolean(activeChunk);
  const shouldMountDocViewer =
    show.code || mobileCodeOpen || docPageLoading || Boolean(activeDocPage);
  const activeViewer =
    section === "documents" ? (
      shouldMountDocViewer ? (
        <Suspense fallback={viewerFallback}>
          <DocumentViewer {...docViewerProps} />
        </Suspense>
      ) : null
    ) : shouldMountCodeViewer ? (
      <Suspense fallback={viewerFallback}>
        <CodeViewer {...codeViewerProps} />
      </Suspense>
    ) : null;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--rf-sidebar)] text-[var(--rf-text)]">
      {isDesktop ? (
        <DesktopPanels
          sidebarCollapsed={sidebarCollapsed}
          showViewer={show.code}
          sidebar={activeSidebar}
          chat={activeChat}
          viewer={activeViewer}
        />
      ) : (
        <div className="grid h-full min-h-0 flex-1 grid-cols-1 grid-rows-1 overflow-hidden">
          {activeChat}
        </div>
      )}

      {/* Mobile Sidebar Slide-over Sheet */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent side="left" hideClose className="p-0 lg:hidden">
          <SheetTitle>{section === "documents" ? "Documents" : "Repositories"}</SheetTitle>
          <SheetDescription>
            {section === "documents"
              ? "Upload private documents or select which ones to query."
              : "Add a public GitHub repository or select an indexed repository."}
          </SheetDescription>
          {section === "documents" ? (
            <DocumentSidebar {...docSidebarProps} collapsed={false} onClose={() => setMobileSidebarOpen(false)} />
          ) : (
            <Sidebar {...sidebarProps} collapsed={false} onClose={() => setMobileSidebarOpen(false)} />
          )}
        </SheetContent>
      </Sheet>

      {/* Mobile Viewer Slide-over Sheet */}
      <Sheet open={mobileCodeOpen} onOpenChange={setMobileCodeOpen}>
        <SheetContent side="right" hideClose className="p-0 lg:hidden">
          <SheetTitle>{section === "documents" ? "Document page viewer" : "Cited source code"}</SheetTitle>
          <SheetDescription>
            {section === "documents"
              ? "Compare the original page alongside extracted text."
              : "View the highlighted source lines for the selected citation."}
          </SheetDescription>
          {section === "documents" ? (
            mobileCodeOpen || shouldMountDocViewer ? (
              <Suspense fallback={viewerFallback}>
                <DocumentViewer {...docViewerProps} onClose={() => setMobileCodeOpen(false)} />
              </Suspense>
            ) : null
          ) : mobileCodeOpen || shouldMountCodeViewer ? (
            <Suspense fallback={viewerFallback}>
              <CodeViewer {...codeViewerProps} onClose={() => setMobileCodeOpen(false)} />
            </Suspense>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
