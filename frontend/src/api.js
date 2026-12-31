import { clearCachedToken, getAccessToken } from "./lib/auth.js";

const API_BASE = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

let onUnauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedHandler = fn;
}

async function request(path, options = {}, { retryOn401 = true } = {}) {
  const token = await getAccessToken();
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && retryOn401) {
    clearCachedToken();
    const refreshed = await getAccessToken({ forceRefresh: true });
    if (refreshed) {
      return request(path, options, { retryOn401: false });
    }
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.detail === "string") {
        message = body.detail;
      }
    } catch {
      // Keep default status message when error body is not JSON.
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

export function getMe() {
  return request("/me");
}

export function listRepos() {
  return request("/repos");
}

export function ingestRepo(url) {
  return request("/repos/ingest", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
}

export function deleteRepo(repoId) {
  return request(`/repos/${repoId}`, {
    method: "DELETE",
  });
}

export function embedRepo(repoId) {
  return request(`/repos/${repoId}/embed`, {
    method: "POST",
  });
}

export function stopEmbedRepo(repoId) {
  return request(`/repos/${repoId}/embed/stop`, {
    method: "POST",
  });
}

export function reindexRepo(repoId) {
  return request(`/repos/${repoId}/reindex`, {
    method: "POST",
  });
}

export function getRepoStatus(repoId) {
  return request(`/repos/${repoId}/status`);
}

export function checkRepoUpdates(repoId, { refresh = false } = {}) {
  const qs = refresh ? "?refresh=true" : "";
  return request(`/repos/${repoId}/updates${qs}`);
}

export function getRepoOverview(repoId) {
  return request(`/repos/${repoId}/overview`);
}

export function generateRepoOverview(repoId) {
  return request(`/repos/${repoId}/overview`, {
    method: "POST",
  });
}

export function listMessages(repoId) {
  return request(`/repos/${repoId}/messages`);
}

export function clearMessages(repoId) {
  return request(`/repos/${repoId}/messages`, {
    method: "DELETE",
  });
}

async function _streamSseRequest(path, payload, { signal, onEvent, retryOn401 = true } = {}) {
  const token = await getAccessToken();
  const headers = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (res.status === 401 && retryOn401) {
    clearCachedToken();
    const refreshed = await getAccessToken({ forceRefresh: true });
    if (refreshed) {
      return _streamSseRequest(path, payload, { signal, onEvent, retryOn401: false });
    }
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.detail === "string") {
        message = body.detail;
      }
    } catch {
      // Keep default status message when error body is not JSON.
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  if (!res.body) {
    throw new Error("Streaming is unavailable in this browser.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalData = null;

  const dispatchFrame = (rawFrame) => {
    const frame = rawFrame.replace(/\r/g, "").trim();
    if (!frame) return;
    let eventName = "message";
    const dataLines = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    let data = null;
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }
    if (eventName === "error") {
      const err = new Error(data?.detail || "Answer generation failed.");
      if (data?.status) err.status = data.status;
      throw err;
    }
    if (eventName === "final") {
      finalData = data;
    }
    onEvent?.(eventName, data);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.search(/\r?\n\r?\n/);
    while (sepIdx !== -1) {
      const sepMatch = buffer.slice(sepIdx).match(/^\r?\n\r?\n/);
      const sepLen = sepMatch ? sepMatch[0].length : 2;
      const frame = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + sepLen);
      dispatchFrame(frame);
      sepIdx = buffer.search(/\r?\n\r?\n/);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    dispatchFrame(buffer);
  }
  if (!finalData) {
    throw new Error("Connection closed before the answer completed.");
  }
  return finalData;
}

export function askRepo(repoId, question, topK = 5, { replaceAfterId = null, signal } = {}) {
  const payload = { question, top_k: topK };
  if (replaceAfterId != null) {
    payload.replace_after_id = replaceAfterId;
  }
  return request(`/repos/${repoId}/ask`, {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function askRepoStream(
  repoId,
  question,
  topK = 5,
  { replaceAfterId = null, signal, onEvent } = {}
) {
  const payload = { question, top_k: topK };
  if (replaceAfterId != null) {
    payload.replace_after_id = replaceAfterId;
  }
  return _streamSseRequest(`/repos/${repoId}/ask/stream`, payload, { signal, onEvent });
}

export function fetchChunk(repoId, chunkId) {
  return request(`/repos/${repoId}/chunks/${chunkId}`);
}

// ---------------------------------------------------------------------------
// Documents API (private per-user uploads, OCR, search, Q&A)
// ---------------------------------------------------------------------------

export function listDocuments() {
  return request("/documents");
}

export async function uploadDocuments(files) {
  const token = await getAccessToken();
  const form = new FormData();
  for (const file of files) {
    form.append("files", file);
  }
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/documents/upload`, {
    method: "POST",
    headers,
    body: form,
  });
  if (!res.ok) {
    let message = `Upload failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.detail === "string") message = body.detail;
    } catch {
      // Ignore non-JSON error body.
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export function retryDocument(docId) {
  return request(`/documents/${docId}/retry`, {
    method: "POST",
  });
}

export function deleteDocument(docId) {
  return request(`/documents/${docId}`, {
    method: "DELETE",
  });
}

export function getDocumentDetail(docId) {
  return request(`/documents/${docId}`);
}

export function getDocumentPage(docId, pageNumber) {
  return request(`/documents/${docId}/pages/${pageNumber}`);
}

export async function fetchDocumentPageImageBlob(docId, pageNumber) {
  const token = await getAccessToken();
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/documents/${docId}/pages/${pageNumber}/image`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(`Preview image unavailable (${res.status})`);
  }
  return res.blob();
}

export function listDocumentMessages() {
  return request("/documents/chat/messages");
}

export function clearDocumentMessages() {
  return request("/documents/chat/messages", {
    method: "DELETE",
  });
}

export function askDocuments(question, docIds = null, topK = 6, { replaceAfterId = null, signal } = {}) {
  const payload = {
    question,
    doc_ids: docIds && docIds.length > 0 ? docIds : null,
    top_k: topK,
  };
  if (replaceAfterId != null) {
    payload.replace_after_id = replaceAfterId;
  }
  return request("/documents/ask", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export function askDocumentsStream(
  question,
  docIds = null,
  topK = 6,
  { replaceAfterId = null, signal, onEvent } = {}
) {
  const payload = {
    question,
    doc_ids: docIds && docIds.length > 0 ? docIds : null,
    top_k: topK,
  };
  if (replaceAfterId != null) {
    payload.replace_after_id = replaceAfterId;
  }
  return _streamSseRequest("/documents/ask/stream", payload, { signal, onEvent });
}
