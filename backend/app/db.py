"""Database connection helpers for Neon PostgreSQL + pgvector + RLS user scoping.

Why two connection helpers?
- Pooled (DATABASE_URL): Best for normal app queries through Neon's pooler (PgBouncer).
  We set prepare_threshold=None because transaction-mode poolers reuse server connections
  across clients, which can break server-side prepared statements.
- Direct (DATABASE_URL_UNPOOLED): Best for DDL/migrations like CREATE EXTENSION or
  CREATE INDEX, which should bypass the transaction pooler.

Why set_user_context?
- Sets `app.user_id` transaction-locally (`is_local=true`) so Neon Postgres Row-Level
  Security (RLS) enforces strict per-user isolation even under transaction pooling.
"""

from contextlib import contextmanager
from typing import Iterator

import psycopg

from app.config import get_database_url, get_direct_database_url


def get_connection() -> psycopg.Connection:
    """Open a pooled connection for standard application queries."""
    return psycopg.connect(get_database_url(), prepare_threshold=None)


@contextmanager
def get_user_connection(user_id: str) -> Iterator[psycopg.Connection]:
    """Open a pooled connection scoped to one authenticated user via RLS (`repofetch_rls` + `app.user_id`)."""
    if not user_id:
        raise ValueError("user_id is required for RLS-scoped database access.")
    conn = psycopg.connect(get_database_url(), prepare_threshold=None)
    try:
        with conn.cursor() as cur:
            # Drop neondb_owner's BYPASSRLS privilege transaction-locally so Postgres enforces RLS policies.
            cur.execute("SET LOCAL ROLE repofetch_rls;")
            cur.execute("SELECT set_config('app.user_id', %s, true);", (user_id,))
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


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
    """Ensure pgvector is enabled, then verify connectivity and return versions."""
    ensure_pgvector_extension()

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT version();")
            pg_version = cur.fetchone()[0]

            cur.execute(
                "SELECT extversion FROM pg_extension WHERE extname = 'vector';"
            )
            row = cur.fetchone()
            pgvector_version = row[0] if row else "not installed"

    return {
        "status": "ok",
        "postgres_version": pg_version.split(",")[0],
        "pgvector_version": pgvector_version,
    }


if __name__ == "__main__":
    print(check_database())
