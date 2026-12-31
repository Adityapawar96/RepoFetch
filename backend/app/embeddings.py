"""Generates and stores Gemini embeddings for code chunks and search queries.

Key design choices (accuracy strictly preserved):
- Uses `gemini-embedding-001` (free tier) with `output_dimensionality=768` (MRL).
- Uses asymmetric task types: RETRIEVAL_DOCUMENT for code, RETRIEVAL_QUERY for questions.
- L2-normalizes 768-dim vectors as recommended by Google for truncated MRL embeddings.
- Reuses ONE persistent DB connection across batches, commits after every batch, and
  reconnects automatically if the connection drops.
- Coordinates ALL embedding calls (repos, documents, chat queries) through the shared
  process-wide rate limiter with reserved capacity for interactive user questions.
- Supports resumable background jobs (never two concurrent jobs for the same repo) and
  reports exact stage timings (embedding API, waiting, database).
"""

from __future__ import annotations

import logging
import math
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable

import psycopg
from google import genai
from google.genai import types

from app.config import (
    get_embed_max_batch_texts,
    get_embed_max_batch_tokens,
    get_gemini_client,
)
from app.db import get_connection, open_raw_connection
from app.embedding_limiter import (
    EmbeddingCancelledError,
    EmbeddingDailyLimitError,
    get_embedding_limiter,
    split_into_token_batches,
)
from app.schema import EMBEDDING_DIM, touch_repo_heartbeat, update_repo_index_state

HEARTBEAT_INTERVAL_SECONDS = 60.0
_logger = logging.getLogger(__name__)


class _HeartbeatThread:
    """Periodically refreshes `repos.heartbeat_at` while a job is running."""

    def __init__(self, repo_id: int, interval: float = HEARTBEAT_INTERVAL_SECONDS) -> None:
        self._repo_id = repo_id
        self._interval = interval
        self._stop = threading.Event()
        self._thread = threading.Thread(
            target=self._run,
            daemon=True,
            name=f"repo-heartbeat-{repo_id}",
        )

    def _run(self) -> None:
        while not self._stop.wait(self._interval):
            try:
                touch_repo_heartbeat(self._repo_id)
            except Exception as exc:
                _logger.warning("Repo %s heartbeat failed (%s).", self._repo_id, type(exc).__name__)

    def __enter__(self) -> _HeartbeatThread:
        self._thread.start()
        return self

    def __exit__(self, *_args) -> None:
        self._stop.set()
        self._thread.join(timeout=1.0)

EMBEDDING_MODEL = "gemini-embedding-001"
BATCH_SIZE = 20  # Kept as default cap alongside token-aware dynamic batching
MAX_EMBED_CHARS = 6000  # Safely under gemini-embedding-001's 2,048-token limit
MAX_RETRIES = 5
RETRY_DELAY_RE = re.compile(r"retry in\s+(\d+(?:\.\d+)?)s", re.IGNORECASE)
DAILY_RETRY_RE = re.compile(r"retry in\s+\d+h", re.IGNORECASE)

_JOB_LOCK = threading.Lock()
_ACTIVE_REPO_JOBS: set[int] = set()
_CANCEL_EVENTS: dict[int, threading.Event] = {}
_REPO_LIVE_META: dict[int, dict] = {}


_UNSET = object()


def _set_repo_live_meta(
    repo_id: int,
    *,
    cooldown_until: float = 0.0,
    reset_at: str | None = None,
    timings: dict | None = None,
    started_by: str | None | object = _UNSET,
) -> None:
    with _JOB_LOCK:
        entry = _REPO_LIVE_META.get(repo_id, {})
        entry["cooldown_until"] = cooldown_until
        if reset_at is not None:
            entry["reset_at"] = reset_at
        elif cooldown_until == 0.0:
            entry["reset_at"] = None
        if timings is not None:
            entry["timings"] = timings
        if started_by is not _UNSET:
            entry["started_by"] = started_by
        _REPO_LIVE_META[repo_id] = entry


def get_repo_live_meta(repo_id: int) -> dict:
    """Return live in-memory cooldown countdown, daily reset time, active flag, and internal owner."""
    with _JOB_LOCK:
        entry = dict(_REPO_LIVE_META.get(repo_id, {}))
        active = repo_id in _ACTIVE_REPO_JOBS
    cooldown_until = float(entry.get("cooldown_until") or 0.0)
    cooldown_s = max(0, math.ceil(cooldown_until - time.time())) if cooldown_until > 0 else 0
    return {
        "job_active": active,
        "cooldown_seconds": cooldown_s,
        "reset_at": entry.get("reset_at"),
        "timings": entry.get("timings"),
        "started_by": entry.get("started_by"),
    }


def is_repo_embed_job_active(repo_id: int) -> bool:
    with _JOB_LOCK:
        return repo_id in _ACTIVE_REPO_JOBS


_QUERY_EMBED_CACHE_LOCK = threading.Lock()
_QUERY_EMBED_CACHE: OrderedDict[str, tuple[float, list[float]]] = OrderedDict()
_QUERY_EMBED_CACHE_MAX = 256
_QUERY_EMBED_CACHE_TTL_S = 600.0


def _get_client() -> genai.Client:
    return get_gemini_client()


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        return vec
    return [v / norm for v in vec]


def _to_vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.7f}" for v in vec) + "]"


def _build_chunk_text(
    file_path: str,
    language: str,
    symbol_name: str,
    chunk_type: str,
    start_line: int,
    end_line: int,
    content: str,
) -> str:
    """Prefix each chunk with file/language/symbol metadata so filenames help retrieval."""
    header = (
        f"File: {file_path}\n"
        f"Language: {language}\n"
        f"Symbol: {symbol_name} ({chunk_type})\n"
        f"Lines: {start_line}-{end_line}\n\n"
    )
    budget = max(500, MAX_EMBED_CHARS - len(header))
    body = content[:budget]
    return header + body


def _is_daily_quota_message(raw_msg: str) -> bool:
    msg = (raw_msg or "").lower()
    return (
        "perday" in msg
        or "per day" in msg
        or "requests per day" in msg
        or bool(DAILY_RETRY_RE.search(msg))
    )


def _parse_retry_wait(message: str, attempt: int) -> float:
    """Honor Gemini's suggested retry delay when present, otherwise use backoff."""
    match = RETRY_DELAY_RE.search(message)
    if match:
        return min(75.0, float(match.group(1)) + 3.0)
    return min(65.0, 15.0 * (attempt + 1))


class _ReusableConnection:
    """Holds one Postgres connection across batches, committing each batch and reconnecting if dropped."""

    def __init__(self, conn_factory: Callable[[], psycopg.Connection] = open_raw_connection) -> None:
        self._conn_factory = conn_factory
        self._conn: psycopg.Connection | None = None

    def get(self) -> psycopg.Connection:
        if self._conn is None or self._conn.closed:
            self._conn = self._conn_factory()
        return self._conn

    def reconnect(self) -> psycopg.Connection:
        self.close()
        self._conn = self._conn_factory()
        return self._conn

    def run(self, fn: Callable[[psycopg.Connection], object]):
        last_exc: Exception | None = None
        for attempt in range(2):
            conn = self.get() if attempt == 0 else self.reconnect()
            try:
                return fn(conn)
            except (psycopg.OperationalError, psycopg.InterfaceError) as exc:
                last_exc = exc
                self.close()
                if attempt == 1:
                    raise
        if last_exc is not None:
            raise last_exc

    def close(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception as exc:
                _logger.warning("Failed to close reusable DB connection (%s).", type(exc).__name__)
            self._conn = None

    def __enter__(self) -> _ReusableConnection:
        return self

    def __exit__(self, *_args) -> None:
        self.close()


def _embed_with_retry(
    client: genai.Client,
    contents: list[str],
    *,
    task_type: str,
    priority: str = "background",
    on_wait: Callable[[int, str], None] | None = None,
    timing: dict[str, float] | None = None,
    stop_event: threading.Event | None = None,
) -> list[list[float]]:
    """Call Gemini embed_content through the shared rate limiter, respecting 429 cooldowns."""
    limiter = get_embedding_limiter()
    config = types.EmbedContentConfig(
        task_type=task_type,
        output_dimensionality=EMBEDDING_DIM,
    )

    for attempt in range(MAX_RETRIES + 1):
        if stop_event is not None and stop_event.is_set():
            raise EmbeddingCancelledError("Embedding stopped by user.")
        waited_s = limiter.acquire(
            contents,
            priority=priority,
            on_wait=on_wait,
            stop_event=stop_event,
        )
        if timing is not None:
            timing["wait_ms"] = timing.get("wait_ms", 0.0) + waited_s * 1000.0

        t_api = time.perf_counter()
        try:
            response = client.models.embed_content(
                model=EMBEDDING_MODEL,
                contents=contents,
                config=config,
            )
            if timing is not None:
                timing["embed_api_ms"] = timing.get("embed_api_ms", 0.0) + (time.perf_counter() - t_api) * 1000.0
            return [_l2_normalize(list(item.values)) for item in response.embeddings]
        except Exception as exc:
            if timing is not None:
                timing["embed_api_ms"] = timing.get("embed_api_ms", 0.0) + (time.perf_counter() - t_api) * 1000.0
            raw_msg = str(exc)
            msg = raw_msg.lower()
            if _is_daily_quota_message(raw_msg):
                reset_iso = limiter.record_daily_limit(raw_msg)
                raise EmbeddingDailyLimitError(
                    f"Daily embedding limit reached. Resets at {reset_iso}.",
                    reset_at=reset_iso,
                ) from exc
            is_retryable = any(
                token in msg for token in ("429", "resource_exhausted", "quota", "503", "unavailable")
            )
            if not is_retryable or attempt == MAX_RETRIES:
                raise
            wait_seconds = _parse_retry_wait(raw_msg, attempt)
            limiter.record_transient_429(wait_seconds)
            if on_wait:
                on_wait(max(1, math.ceil(wait_seconds)), "rate_limit")
            print(
                f"[embeddings] Rate limit hit; cooling down {wait_seconds:.1f}s before retry "
                f"{attempt + 1}/{MAX_RETRIES}..."
            )
            t_wait = time.perf_counter()
            if stop_event is not None:
                if stop_event.wait(wait_seconds):
                    raise EmbeddingCancelledError("Embedding stopped by user.")
            else:
                time.sleep(wait_seconds)
            if timing is not None:
                timing["wait_ms"] = timing.get("wait_ms", 0.0) + (time.perf_counter() - t_wait) * 1000.0

    raise RuntimeError("Embedding failed after maximum retries.")


def get_cached_query_embedding(query: str) -> list[float] | None:
    """Return a fresh cached embedding vector for an exact query string, or None on miss."""
    cleaned = query.strip()
    if not cleaned:
        return None
    cache_key = cleaned[:MAX_EMBED_CHARS]
    now = time.monotonic()
    with _QUERY_EMBED_CACHE_LOCK:
        cached = _QUERY_EMBED_CACHE.get(cache_key)
        if cached is not None and now < cached[0]:
            _QUERY_EMBED_CACHE.move_to_end(cache_key)
            return list(cached[1])
        if cached is not None:
            _QUERY_EMBED_CACHE.pop(cache_key, None)
    return None


def embed_query(query: str) -> list[float]:
    """Embed a user question using RETRIEVAL_QUERY task type with reserved query priority."""
    cleaned = query.strip()
    if not cleaned:
        raise ValueError("Query cannot be empty.")

    cached = get_cached_query_embedding(cleaned)
    if cached is not None:
        return cached

    cache_key = cleaned[:MAX_EMBED_CHARS]
    client = _get_client()
    vectors = _embed_with_retry(
        client,
        [cache_key],
        task_type="RETRIEVAL_QUERY",
        priority="query",
    )
    vec = vectors[0]
    with _QUERY_EMBED_CACHE_LOCK:
        _QUERY_EMBED_CACHE[cache_key] = (time.monotonic() + _QUERY_EMBED_CACHE_TTL_S, list(vec))
        _QUERY_EMBED_CACHE.move_to_end(cache_key)
        while len(_QUERY_EMBED_CACHE) > _QUERY_EMBED_CACHE_MAX:
            _QUERY_EMBED_CACHE.popitem(last=False)
    return vec


def embed_repo_chunks(
    repo_id: int,
    *,
    force: bool = False,
    on_progress: Callable[[int, int, str], None] | None = None,
    stop_event: threading.Event | None = None,
) -> dict:
    """Embed unembedded chunks (resumable after failure) using 1 reused DB connection and shared limiter."""
    t_start = time.perf_counter()
    timing: dict[str, float] = {"embed_api_ms": 0.0, "wait_ms": 0.0, "db_ms": 0.0}
    client = _get_client()

    with _ReusableConnection() as db:
        t_db = time.perf_counter()

        def _load(conn: psycopg.Connection):
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM repos WHERE id = %s;", (repo_id,))
                if cur.fetchone() is None:
                    raise ValueError(f"Repository with id {repo_id} not found.")
                cur.execute(
                    "SELECT COUNT(*), COUNT(embedding) FROM code_chunks WHERE repo_id = %s;",
                    (repo_id,),
                )
                total_c, already_e = cur.fetchone()
                filter_sql = "" if force else "AND embedding IS NULL"
                cur.execute(
                    f"""
                    SELECT id, file_path, language, symbol_name, chunk_type, start_line, end_line, content
                    FROM code_chunks
                    WHERE repo_id = %s {filter_sql}
                    ORDER BY id;
                    """,
                    (repo_id,),
                )
                return total_c, already_e, cur.fetchall()

        total_chunks, already_embedded, rows = db.run(_load)
        base_done = 0 if force else already_embedded
        db.run(
            lambda conn: update_repo_index_state(
                repo_id,
                status="embedding" if rows else "ready",
                message=(
                    f"Embedding {len(rows)} chunks ({base_done}/{total_chunks} already cached)..."
                    if rows
                    else f"Ready ({total_chunks}/{total_chunks} chunks embedded)."
                ),
                embed_done=base_done,
                embed_total=total_chunks,
                conn=conn,
            )
        )
        timing["db_ms"] += (time.perf_counter() - t_db) * 1000.0
        _set_repo_live_meta(repo_id, cooldown_until=0.0, reset_at=None)

        all_texts = [
            _build_chunk_text(
                row[1], row[2] or "text", row[3], row[4], row[5], row[6], row[7]
            )
            for row in rows
        ]
        batch_index_groups = split_into_token_batches(
            all_texts,
            max_texts=get_embed_max_batch_texts(),
            max_tokens=get_embed_max_batch_tokens(),
        )

        embedded_count = 0
        last_cooldown_push = 0.0

        def _on_wait(wait_seconds: int, reason: str) -> None:
            nonlocal last_cooldown_push
            if reason != "rate_limit" or (stop_event is not None and stop_event.is_set()):
                return
            _set_repo_live_meta(repo_id, cooldown_until=time.time() + wait_seconds)
            now = time.perf_counter()
            if now - last_cooldown_push < 2.0:
                return
            last_cooldown_push = now
            done_now = min(total_chunks, base_done + embedded_count)
            t_db_w = time.perf_counter()
            try:
                def _push_cooldown(conn: psycopg.Connection):
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            UPDATE repos
                            SET index_status = %s,
                                index_message = %s,
                                embed_done = %s,
                                embed_total = %s,
                                heartbeat_at = NOW()
                            WHERE id = %s AND index_status <> 'stopped';
                            """,
                            (
                                "cooling_down",
                                f"Cooling down ({wait_seconds}s) before next batch ({done_now}/{total_chunks})...",
                                done_now,
                                total_chunks,
                                repo_id,
                            ),
                        )
                    conn.commit()

                db.run(_push_cooldown)
            except Exception as exc:
                _logger.warning("Repo %s cooldown status update failed (%s).", repo_id, type(exc).__name__)
            timing["db_ms"] += (time.perf_counter() - t_db_w) * 1000.0

        def _is_cancelled() -> bool:
            if stop_event is not None and stop_event.is_set():
                return True
            try:
                def _check_status(conn: psycopg.Connection):
                    with conn.cursor() as cur:
                        cur.execute("SELECT index_status FROM repos WHERE id = %s;", (repo_id,))
                        r = cur.fetchone()
                        return r[0] if r else "stopped"
                return db.run(_check_status) == "stopped"
            except Exception:
                return False

        try:
            for idx_group in batch_index_groups:
                if _is_cancelled():
                    raise EmbeddingCancelledError("Embedding stopped by user.")

                batch_rows = [rows[i] for i in idx_group]
                batch_texts = [all_texts[i] for i in idx_group]

                vectors = _embed_with_retry(
                    client,
                    batch_texts,
                    task_type="RETRIEVAL_DOCUMENT",
                    priority="background",
                    on_wait=_on_wait,
                    timing=timing,
                    stop_event=stop_event,
                )
                _set_repo_live_meta(repo_id, cooldown_until=0.0)

                embedded_count += len(batch_rows)
                done_so_far = min(total_chunks, base_done + embedded_count)
                msg = f"Embedded {done_so_far}/{total_chunks} chunks..."

                # Save vectors AND progress update on the same reused connection, committing after every batch.
                t_db_b = time.perf_counter()
                params = [
                    (_to_vector_literal(vec), EMBEDDING_MODEL, row[0])
                    for row, vec in zip(batch_rows, vectors)
                ]

                def _save_batch(conn: psycopg.Connection, _p=params, _done=done_so_far, _msg=msg):
                    with conn.cursor() as cur:
                        cur.executemany(
                            """
                            UPDATE code_chunks
                            SET embedding = %s::vector, embedding_model = %s
                            WHERE id = %s;
                            """,
                            _p,
                        )
                        cur.execute(
                            """
                            UPDATE repos
                            SET index_status = %s,
                                index_message = %s,
                                embed_done = %s,
                                embed_total = %s,
                                heartbeat_at = NOW()
                            WHERE id = %s AND index_status <> 'stopped';
                            """,
                            ("embedding", _msg, _done, total_chunks, repo_id),
                        )
                    conn.commit()

                db.run(_save_batch)
                timing["db_ms"] += (time.perf_counter() - t_db_b) * 1000.0

                if on_progress:
                    on_progress(done_so_far, total_chunks, msg)
                print(f"[embeddings] Saved {done_so_far}/{total_chunks} chunks")

        except EmbeddingCancelledError:
            done_now = min(total_chunks, base_done + embedded_count)
            _set_repo_live_meta(repo_id, cooldown_until=0.0, reset_at=None, started_by=None)
            msg = f"Stopped at {done_now}/{total_chunks} chunks. Completed batches are saved — click Re-index to resume."
            try:
                db.run(
                    lambda conn: update_repo_index_state(
                        repo_id,
                        status="stopped",
                        message=msg,
                        embed_done=done_now,
                        embed_total=total_chunks,
                        started_by=None,
                        conn=conn,
                    )
                )
            except Exception as exc:
                _logger.warning("Repo %s stopped status persist failed (%s).", repo_id, type(exc).__name__)
            return {
                "repo_id": repo_id,
                "model": EMBEDDING_MODEL,
                "dimensions": EMBEDDING_DIM,
                "stopped": True,
                "index_status": "stopped",
                "index_message": msg,
                "embedded_now": embedded_count,
                "total_embedded": done_now,
                "total_chunks": total_chunks,
                "remaining_unembedded": max(0, total_chunks - done_now),
            }
        except EmbeddingDailyLimitError as exc:
            done_now = base_done + embedded_count
            _set_repo_live_meta(repo_id, cooldown_until=0.0, reset_at=exc.reset_at, started_by=None)
            t_db_e = time.perf_counter()
            try:
                db.run(
                    lambda conn: update_repo_index_state(
                        repo_id,
                        status="daily_limit",
                        message=f"Daily limit reached at {done_now}/{total_chunks}. Resets at {exc.reset_at}.",
                        embed_done=done_now,
                        embed_total=total_chunks,
                        started_by=None,
                        conn=conn,
                    )
                )
            except Exception as exc_db:
                _logger.warning("Repo %s daily_limit status persist failed (%s).", repo_id, type(exc_db).__name__)
            timing["db_ms"] += (time.perf_counter() - t_db_e) * 1000.0
            raise
        except Exception as exc:
            done_now = base_done + embedded_count
            _set_repo_live_meta(repo_id, cooldown_until=0.0, started_by=None)
            t_db_e = time.perf_counter()
            try:
                db.run(
                    lambda conn: update_repo_index_state(
                        repo_id,
                        status="failed",
                        message=f"Paused at {done_now}/{total_chunks} chunks: {type(exc).__name__}. Click re-index to resume.",
                        embed_done=done_now,
                        embed_total=total_chunks,
                        started_by=None,
                        conn=conn,
                    )
                )
            except Exception as exc_db:
                _logger.warning("Repo %s failed status persist failed (%s).", repo_id, type(exc_db).__name__)
            timing["db_ms"] += (time.perf_counter() - t_db_e) * 1000.0
            raise

        t_db_f = time.perf_counter()

        def _finalize(conn: psycopg.Connection):
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT COUNT(*), COUNT(embedding) FROM code_chunks WHERE repo_id = %s;",
                    (repo_id,),
                )
                return cur.fetchone()

        total_chunks, total_embedded = db.run(_finalize)
        db.run(
            lambda conn: update_repo_index_state(
                repo_id,
                status="ready",
                message=f"Ready ({total_embedded}/{total_chunks} chunks embedded).",
                embed_done=total_embedded,
                embed_total=total_chunks,
                started_by=None,
                conn=conn,
            )
        )
        timing["db_ms"] += (time.perf_counter() - t_db_f) * 1000.0

    total_ms = (time.perf_counter() - t_start) * 1000.0
    summary_timings = {
        "embed_api_ms": round(timing["embed_api_ms"], 1),
        "wait_ms": round(timing["wait_ms"], 1),
        "db_ms": round(timing["db_ms"], 1),
        "total_ms": round(total_ms, 1),
        "batches": len(batch_index_groups),
        "chunks_embedded": embedded_count,
    }
    _set_repo_live_meta(repo_id, cooldown_until=0.0, reset_at=None, timings=summary_timings, started_by=None)
    print(
        f"[embeddings] repo={repo_id} done={total_embedded}/{total_chunks} "
        f"batches={len(batch_index_groups)} api={summary_timings['embed_api_ms']:.0f}ms "
        f"wait={summary_timings['wait_ms']:.0f}ms db={summary_timings['db_ms']:.0f}ms "
        f"total={summary_timings['total_ms']:.0f}ms"
    )

    return {
        "repo_id": repo_id,
        "model": EMBEDDING_MODEL,
        "dimensions": EMBEDDING_DIM,
        "embedded_now": embedded_count,
        "total_embedded": total_embedded,
        "total_chunks": total_chunks,
        "remaining_unembedded": total_chunks - total_embedded,
        "timings": summary_timings,
    }


def start_repo_embed_job(repo_id: int, *, started_by_user_id: str | None = None) -> dict:
    """Start a resumable background embedding job for `repo_id`, never running two for the same repo."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.id, r.index_status, r.embed_done, r.embed_total,
                       COUNT(c.id), COUNT(c.embedding)
                FROM repos r
                LEFT JOIN code_chunks c ON c.repo_id = r.id
                WHERE r.id = %s
                GROUP BY r.id;
                """,
                (repo_id,),
            )
            row = cur.fetchone()
    if row is None:
        raise ValueError(f"Repository with id {repo_id} not found.")

    total_chunks = int(row[4] or 0)
    total_embedded = int(row[5] or 0)
    remaining = max(0, total_chunks - total_embedded)

    if remaining == 0:
        update_repo_index_state(
            repo_id,
            status="ready",
            message=f"Ready ({total_embedded}/{total_chunks} chunks embedded).",
            embed_done=total_embedded,
            embed_total=total_chunks,
            started_by=None,
        )
        return {
            "repo_id": repo_id,
            "started": False,
            "index_status": "ready",
            "index_message": f"Ready ({total_embedded}/{total_chunks} chunks embedded).",
            "embed_done": total_embedded,
            "embed_total": total_chunks,
            "total_embedded": total_embedded,
            "total_chunks": total_chunks,
            "remaining_unembedded": 0,
            "cooldown_seconds": 0,
            "reset_at": None,
        }

    with _JOB_LOCK:
        if repo_id in _ACTIVE_REPO_JOBS:
            meta = dict(_REPO_LIVE_META.get(repo_id, {}))
            cooldown_until = float(meta.get("cooldown_until") or 0.0)
            cooldown_s = max(0, math.ceil(cooldown_until - time.time())) if cooldown_until > 0 else 0
            return {
                "repo_id": repo_id,
                "started": False,
                "index_status": "cooling_down" if cooldown_s > 0 else "embedding",
                "index_message": (
                    f"Cooling down ({cooldown_s}s)..." if cooldown_s > 0 else f"Embedding in progress ({total_embedded}/{total_chunks})..."
                ),
                "embed_done": total_embedded,
                "embed_total": total_chunks,
                "total_embedded": total_embedded,
                "total_chunks": total_chunks,
                "remaining_unembedded": remaining,
                "cooldown_seconds": cooldown_s,
                "reset_at": meta.get("reset_at"),
            }
        _ACTIVE_REPO_JOBS.add(repo_id)
        cancel_event = threading.Event()
        _CANCEL_EVENTS[repo_id] = cancel_event
        entry = _REPO_LIVE_META.get(repo_id, {})
        entry["started_by"] = started_by_user_id
        _REPO_LIVE_META[repo_id] = entry

    update_repo_index_state(
        repo_id,
        status="embedding",
        message=f"Queued embedding ({remaining} chunks remaining)...",
        embed_done=total_embedded,
        embed_total=total_chunks,
        started_by=started_by_user_id,
    )

    def _runner() -> None:
        try:
            with _HeartbeatThread(repo_id):
                embed_repo_chunks(repo_id, force=False, stop_event=cancel_event)
        except Exception as exc:
            # Failure status + user-friendly message are already persisted by embed_repo_chunks.
            _logger.warning("Background embedding job stopped for repo %s (%s).", repo_id, type(exc).__name__)
        finally:
            with _JOB_LOCK:
                _ACTIVE_REPO_JOBS.discard(repo_id)
                if _CANCEL_EVENTS.get(repo_id) is cancel_event:
                    _CANCEL_EVENTS.pop(repo_id, None)
                    meta = _REPO_LIVE_META.get(repo_id)
                    if meta is not None:
                        meta["started_by"] = None

    t = threading.Thread(
        target=_runner,
        daemon=True,
        name=f"repo-embed-{repo_id}",
    )
    t.start()

    return {
        "repo_id": repo_id,
        "started": True,
        "index_status": "embedding",
        "index_message": f"Queued embedding ({remaining} chunks remaining)...",
        "embed_done": total_embedded,
        "embed_total": total_chunks,
        "total_embedded": total_embedded,
        "total_chunks": total_chunks,
        "remaining_unembedded": remaining,
        "cooldown_seconds": 0,
        "reset_at": None,
    }


def stop_repo_embed_job(repo_id: int, *, requested_by_user_id: str | None = None) -> dict:
    """Signal any running embedding job for `repo_id` to stop and persist `stopped` status.

    Only the user who started an active job can stop it; non-owners receive `PermissionError`.
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.id, r.index_status, r.index_started_by,
                       COUNT(c.id), COUNT(c.embedding)
                FROM repos r
                LEFT JOIN code_chunks c ON c.repo_id = r.id
                WHERE r.id = %s
                GROUP BY r.id;
                """,
                (repo_id,),
            )
            row = cur.fetchone()
    if row is None:
        raise ValueError(f"Repository with id {repo_id} not found.")

    db_status = row[1] or ""
    db_owner = row[2]
    total_chunks = int(row[3] or 0)
    total_embedded = int(row[4] or 0)

    with _JOB_LOCK:
        entry = _REPO_LIVE_META.get(repo_id)
        active = repo_id in _ACTIVE_REPO_JOBS
        owner = (entry.get("started_by") if entry else None) or db_owner
        if owner and requested_by_user_id is not None and owner != requested_by_user_id:
            if active or db_status in {"embedding", "cooling_down", "cloning", "parsing"}:
                raise PermissionError("Only the user who started this indexing job can stop it.")
        ev = _CANCEL_EVENTS.get(repo_id)
        if ev is not None:
            ev.set()
        if entry is not None:
            entry["cooldown_until"] = 0.0
            entry["started_by"] = None

    msg = f"Stopped at {total_embedded}/{total_chunks} chunks. Completed batches are saved — click Re-index to resume."
    update_repo_index_state(
        repo_id,
        status="stopped",
        message=msg,
        embed_done=total_embedded,
        embed_total=total_chunks,
        started_by=None,
    )
    return {
        "repo_id": repo_id,
        "stopped": True,
        "index_status": "stopped",
        "index_message": msg,
        "embed_done": total_embedded,
        "embed_total": total_chunks,
        "total_embedded": total_embedded,
        "total_chunks": total_chunks,
        "remaining_unembedded": max(0, total_chunks - total_embedded),
        "cooldown_seconds": 0,
        "reset_at": None,
    }
