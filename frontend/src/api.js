const API_BASE = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });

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
    throw new Error(message);
  }

  return res.json();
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

export function embedRepo(repoId) {
  return request(`/repos/${repoId}/embed`, {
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

export function askRepo(repoId, question, topK = 5) {
  return request(`/repos/${repoId}/ask`, {
    method: "POST",
    body: JSON.stringify({ question, top_k: topK }),
  });
}

export function fetchChunk(repoId, chunkId) {
  return request(`/repos/${repoId}/chunks/${chunkId}`);
}
