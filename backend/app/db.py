"""Database connection helpers for Neon PostgreSQL + pgvector + RLS user scoping.

Why pooled connections + direct connections?
- Pooled (`DATABASE_URL` via PgBouncer + in-process `ConnectionPool`): Reuses warm
  TCP/TLS/PgBouncer connections across requests instead of paying a multi-second
  handshake on every query. `prepare_threshold=None` is required for transaction-mode
  poolers that reuse server connections across clients.
- Direct (`DATABASE_URL_UNPOOLED`): Used only for DDL/migrations like CREATE EXTENSION
  or CREATE INDEX, which should bypass the transaction pooler.

Why `set_config('role', 'repofetch_rls', true)` + `set_config('app.user_id', %s, true)`?
- Both settings are transaction-local (`is_local=true`), enforcing strict per-user
  Row-Level Security (RLS) inside PgBouncer transaction pooling and resetting
  automatically on COMMIT/ROLLBACK.
- Combining them into one SELECT saves a full network roundtrip on every RLS session;
  `run_user_queries()` pipelines BEGIN + set_config + queries + COMMIT in a single RTT.
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
import threading

import psycopg
from psycopg.pq import TransactionStatus
from psycopg_pool import ConnectionPool

from app.config import get_database_url, get_direct_database_url

_POOL_LOCK = threading.Lock()
_POOL: ConnectionPool | None = None
_POOL_URL: str | None = None
_STALE_ERRORS = (psycopg.OperationalError, psycopg.InterfaceError)


def _get_pool() -> ConnectionPool:
    """Return the process-wide pooled connection manager (lazy, thread-safe)."""
    global _POOL, _POOL_URL
    url = get_database_url()
    pool = _POOL
    if pool is not None and _POOL_URL == url and not pool.closed:
        return pool
    with _POOL_LOCK:
        if _POOL is not None and _POOL_URL == url and not _POOL.closed:
            return _POOL
        if _POOL is not None and not _POOL.closed:
            try:
                _POOL.close()
            except Exception:
                pass
        pool = ConnectionPool(
            conninfo=url,
            min_size=2,
            max_size=10,
            max_idle=180.0,
            max_lifetime=1800.0,
            timeout=20.0,
            kwargs={"prepare_threshold": None},
            open=False,
        )
        pool.open(wait=False)
        _POOL = pool
        _POOL_URL = url
        return pool


def init_pool() -> None:
    """Start warming the connection pool during FastAPI lifespan startup."""
    _get_pool()


def close_pool() -> None:
    """Close pooled connections cleanly during FastAPI lifespan shutdown."""
    global _POOL, _POOL_URL
    with _POOL_LOCK:
        pool = _POOL
        _POOL = None
        _POOL_URL = None
    if pool is not None and not pool.closed:
        pool.close()


def open_raw_connection() -> psycopg.Connection:
    """Open a standalone pooled-endpoint connection for long-running background workers.

    Use this only when a worker holds one connection across minutes of API calls so it
    does not occupy a web-request slot in `_POOL`.
    """
    return psycopg.connect(get_database_url(), prepare_threshold=None)


@contextmanager
def get_connection() -> Iterator[psycopg.Connection]:
    """Borrow a warm pooled connection for standard application queries."""
    pool = _get_pool()
    with pool.connection() as conn:
        try:
            yield conn
            if not conn.closed and conn.info.transaction_status != TransactionStatus.IDLE:
                conn.commit()
        except Exception:
            if not conn.closed and conn.info.transaction_status != TransactionStatus.IDLE:
                conn.rollback()
            raise


def _apply_rls_context(conn: psycopg.Connection, user_id: str) -> None:
    """Drop neondb_owner's BYPASSRLS privilege and bind `app.user_id` transaction-locally."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT set_config('role', 'repofetch_rls', true), set_config('app.user_id', %s, true);",
            (user_id,),
        )


@contextmanager
def get_user_connection(user_id: str) -> Iterator[psycopg.Connection]:
    """Borrow a warm pooled connection scoped to one user via RLS (`repofetch_rls` + `app.user_id`)."""
    if not user_id:
        raise ValueError("user_id is required for RLS-scoped database access.")
    pool = _get_pool()

    # Retry once if the borrowed idle connection was closed by Neon/PgBouncer BEFORE yielding.
    for attempt in range(2):
        with pool.connection() as conn:
            try:
                _apply_rls_context(conn, user_id)
            except _STALE_ERRORS:
                try:
                    conn.close()
                except Exception:
                    pass
                if attempt == 0:
                    continue
                raise
            try:
                yield conn
                if not conn.closed and conn.info.transaction_status != TransactionStatus.IDLE:
                    conn.commit()
            except Exception:
                if not conn.closed and conn.info.transaction_status != TransactionStatus.IDLE:
                    conn.rollback()
                raise
            return


def run_user_queries(
    user_id: str,
    queries: Sequence[tuple[str, Sequence]],
    *,
    read_only: bool = True,
) -> list[list[tuple]]:
    """Run one or more RLS-scoped SELECT queries in a SINGLE network roundtrip.

    Uses psycopg3 pipeline mode with explicit transaction boundaries:
      BEGIN -> set_config('role', 'repofetch_rls', true) + set_config('app.user_id', ...)
            -> query 1 ... query N -> COMMIT
    Postgres executes pipelined statements strictly in order inside the transaction, so
    FORCE ROW LEVEL SECURITY applies identically to every query in the batch while
    eliminating per-statement roundtrip latency.
    """
    if not user_id:
        raise ValueError("user_id is required for RLS-scoped database access.")
    if not queries:
        return []

    pool = _get_pool()
    max_attempts = 2 if read_only else 1

    for attempt in range(max_attempts):
        with pool.connection() as conn:
            result_cursors: list[psycopg.Cursor] = []
            try:
                if conn.info.transaction_status != TransactionStatus.IDLE:
                    conn.rollback()
                conn.autocommit = True
                with conn.pipeline():
                    with conn.cursor() as cur_begin:
                        cur_begin.execute("BEGIN")
                    with conn.cursor() as cur_rls:
                        cur_rls.execute(
                            "SELECT set_config('role', 'repofetch_rls', true), "
                            "set_config('app.user_id', %s, true);",
                            (user_id,),
                        )
                    for sql, params in queries:
                        cur = conn.cursor()
                        cur.execute(sql, params)
                        result_cursors.append(cur)
                    with conn.cursor() as cur_commit:
                        cur_commit.execute("COMMIT")
                return [cur.fetchall() for cur in result_cursors]
            except _STALE_ERRORS:
                try:
                    conn.close()
                except Exception:
                    pass
                if attempt + 1 < max_attempts:
                    continue
                raise
            finally:
                for cur in result_cursors:
                    try:
                        cur.close()
                    except Exception:
                        pass
                if not conn.closed:
                    try:
                        if conn.info.transaction_status != TransactionStatus.IDLE:
                            conn.rollback()
                    except Exception:
                        pass
                    try:
                        conn.autocommit = False
                    except Exception:
                        pass

    raise RuntimeError("Failed to execute RLS-scoped query batch.")


def run_read_queries(
    queries: Sequence[tuple[str, Sequence]],
) -> list[list[tuple]]:
    """Run one or more read-only non-RLS SELECT queries in a SINGLE autocommit RTT.

    Uses autocommit=True + psycopg3 pipeline mode so reads skip BEGIN/COMMIT roundtrips.
    Never use for RLS-scoped user tables (use `run_user_queries` instead).
    """
    if not queries:
        return []

    pool = _get_pool()
    for attempt in range(2):
        with pool.connection() as conn:
            result_cursors: list[psycopg.Cursor] = []
            try:
                if conn.info.transaction_status != TransactionStatus.IDLE:
                    conn.rollback()
                conn.autocommit = True
                with conn.pipeline():
                    for sql, params in queries:
                        cur = conn.cursor()
                        cur.execute(sql, params)
                        result_cursors.append(cur)
                return [cur.fetchall() for cur in result_cursors]
            except _STALE_ERRORS:
                try:
                    conn.close()
                except Exception:
                    pass
                if attempt == 0:
                    continue
                raise
            finally:
                for cur in result_cursors:
                    try:
                        cur.close()
                    except Exception:
                        pass
                if not conn.closed:
                    try:
                        if conn.info.transaction_status != TransactionStatus.IDLE:
                            conn.rollback()
                    except Exception:
                        pass
                    try:
                        conn.autocommit = False
                    except Exception:
                        pass

    raise RuntimeError("Failed to execute read-only query batch.")


def get_direct_connection() -> psycopg.Connection:
    """Open a direct (unpooled) connection for schema/extension setup."""
    return psycopg.connect(get_direct_database_url())


def ensure_pgvector_extension() -> None:
    """Enable the pgvector extension if it isn't enabled yet."""
    with get_direct_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
        conn.commit()


def check_database() -> dict[str, str]:
    """Read-only check verifying connectivity and pgvector version in one autocommit RTT (no DDL)."""
    (rows,) = run_read_queries(
        [
            (
                """
                SELECT version(),
                       (SELECT extversion FROM pg_extension WHERE extname = 'vector');
                """,
                (),
            )
        ]
    )
    pg_version, pgvector_version = rows[0]

    return {
        "status": "ok",
        "postgres_version": pg_version.split(",")[0],
        "pgvector_version": pgvector_version or "not installed",
    }


if __name__ == "__main__":
    print(check_database())
