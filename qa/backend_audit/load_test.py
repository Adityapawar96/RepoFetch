"""Phase 5: Local-only load test (1, 10, 50 concurrent users) against isolated mocked Uvicorn."""

from __future__ import annotations

import json
import os
import statistics
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import httpx
import psutil
import uvicorn

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
AUDIT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(AUDIT_DIR))

# Reuse safe synthetic env + KeyBundle + MemoryStore from conftest
from conftest import FakeBlobStorage, FakeJWKClient, KeyBundle, MemoryStore, USER_A  # noqa: E402
from app import auth as auth_mod  # noqa: E402
from app import main as main_mod  # noqa: E402
from app.documents import router as doc_router_mod  # noqa: E402


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    k = (len(s) - 1) * (pct / 100.0)
    f = int(k)
    c = min(f + 1, len(s) - 1)
    return round(s[f] + (s[c] - s[f]) * (k - f), 2)


def run_stage(base_url: str, token: str, repo_id: int, users: int, reqs_per_user: int) -> dict:
    headers = {"Authorization": f"Bearer {token}"}
    latencies: list[float] = []
    errors = 0
    lock = threading.Lock()
    proc = psutil.Process(os.getpid())
    mem_before_mb = round(proc.memory_info().rss / (1024 * 1024), 1)
    t_start = time.perf_counter()

    def worker(uid: int) -> None:
        nonlocal errors
        paths = [
            "/health",
            "/me",
            "/repos",
            f"/repos/{repo_id}/messages",
            "/documents",
        ]
        with httpx.Client(base_url=base_url, timeout=10.0) as client:
            for i in range(reqs_per_user):
                path = paths[(uid + i) % len(paths)]
                t0 = time.perf_counter()
                try:
                    r = client.get(path, headers=headers)
                    dt_ms = (time.perf_counter() - t0) * 1000.0
                    with lock:
                        latencies.append(dt_ms)
                        if r.status_code != 200:
                            errors += 1
                except Exception:
                    with lock:
                        errors += 1

    with ThreadPoolExecutor(max_workers=users) as pool:
        list(pool.map(worker, range(users)))

    elapsed = max(0.001, time.perf_counter() - t_start)
    mem_after_mb = round(proc.memory_info().rss / (1024 * 1024), 1)
    total = users * reqs_per_user
    return {
        "concurrent_users": users,
        "total_requests": total,
        "rps": round(total / elapsed, 1),
        "error_count": errors,
        "error_rate_pct": round((errors / total) * 100.0, 2),
        "p50_ms": percentile(latencies, 50),
        "p95_ms": percentile(latencies, 95),
        "max_ms": round(max(latencies), 2) if latencies else 0.0,
        "mean_ms": round(statistics.mean(latencies), 2) if latencies else 0.0,
        "rss_before_mb": mem_before_mb,
        "rss_after_mb": mem_after_mb,
    }


def main() -> None:
    keys = KeyBundle()
    store = MemoryStore()
    repo, _ = store.seed_repo(USER_A["sub"], "https://github.com/acme/load", owner="acme", name="load")
    token = keys.make_token(USER_A)
    jwk_client = FakeJWKClient(keys)
    blob_storage = FakeBlobStorage(store)

    patches = [
        patch.object(auth_mod, "_get_jwk_client", return_value=jwk_client),
        patch.object(main_mod, "init_schema", return_value=None),
        patch.object(main_mod, "get_daily_usage", lambda uid: {"repos_added": 1, "questions_asked": 2}),
        patch.object(main_mod, "list_user_repos", lambda uid: [dict(repo)]),
        patch.object(main_mod, "user_has_repo", lambda uid, rid: rid == repo["repo_id"]),
        patch.object(main_mod, "get_repo_by_id", lambda rid: dict(repo) if rid == repo["repo_id"] else None),
        patch.object(main_mod, "list_chat_messages", lambda uid, rid: []),
        patch.object(doc_router_mod, "get_blob_storage", return_value=blob_storage),
        patch.object(doc_router_mod, "list_user_documents", lambda uid: []),
    ]
    for p in patches:
        p.start()

    port = 18999
    config = uvicorn.Config(main_mod.app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    base_url = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            if httpx.get(f"{base_url}/health", timeout=1.0).status_code == 200:
                break
        except Exception:
            time.sleep(0.1)

    results = []
    try:
        for users, per_user in ((1, 25), (10, 15), (50, 8)):
            results.append(run_stage(base_url, token, repo["repo_id"], users, per_user))
    finally:
        server.should_exit = True
        t.join(timeout=5)
        for p in reversed(patches):
            p.stop()

    out = REPO_ROOT / "qa" / "results" / "load-test.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
