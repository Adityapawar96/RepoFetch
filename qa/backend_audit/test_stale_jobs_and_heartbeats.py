"""H-7: Database job heartbeats, stale-only recovery across instances, and lifespan wiring."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from app import main as main_mod
from app import schema as repo_schema
from app.documents import schema as doc_schema
from app.documents import worker as doc_worker


def _make_fake_conn(rows_affected: int = 1):
    cur = MagicMock()
    cur.rowcount = rows_affected
    conn = MagicMock()
    conn.__enter__.return_value = conn
    conn.cursor.return_value.__enter__.return_value = cur
    return conn, cur


def test_repo_schema_defines_heartbeat_and_stale_only_recovery():
    assert "heartbeat_at TIMESTAMPTZ" in repo_schema.SCHEMA_SQL
    assert hasattr(repo_schema, "recover_stale_repo_jobs")
    assert hasattr(repo_schema, "touch_repo_heartbeat")

    conn, cur = _make_fake_conn(rows_affected=2)
    with patch.object(repo_schema, "get_direct_connection", return_value=conn):
        count = repo_schema.recover_stale_repo_jobs(stale_minutes=15)

    assert count == 2
    sql, params = cur.execute.call_args.args
    assert "heartbeat_at" in sql
    assert "make_interval" in sql
    assert "index_status = 'paused'" in sql
    assert "index_started_by = NULL" in sql
    assert "heartbeat_at = NULL" in sql
    assert params[-1] == 15
    conn.commit.assert_called_once()


def test_document_schema_defines_heartbeat_and_stale_only_recovery():
    assert "heartbeat_at TIMESTAMPTZ" in doc_schema.DOCUMENTS_SCHEMA_SQL
    assert hasattr(doc_schema, "recover_stale_document_jobs")
    assert hasattr(doc_schema, "touch_document_heartbeat")

    conn, cur = _make_fake_conn(rows_affected=1)
    with patch.object(doc_schema, "get_direct_connection", return_value=conn):
        count = doc_schema.recover_stale_document_jobs(stale_minutes=15)

    assert count == 1
    sql, params = cur.execute.call_args.args
    assert "heartbeat_at" in sql
    assert "make_interval" in sql
    assert "status = 'failed'" in sql
    assert "heartbeat_at = NULL" in sql
    assert params[-1] == 15
    conn.commit.assert_called_once()


def test_update_repo_and_doc_state_maintain_heartbeat():
    rconn, rcur = _make_fake_conn()
    with patch.object(repo_schema, "get_connection", return_value=rconn):
        repo_schema.update_repo_index_state(1, status="embedding", message="go")
    sql_active = rcur.execute.call_args.args[0]
    assert "heartbeat_at = NOW()" in sql_active

    rconn2, rcur2 = _make_fake_conn()
    with patch.object(repo_schema, "get_connection", return_value=rconn2):
        repo_schema.update_repo_index_state(1, status="ready", message="done")
    sql_done = rcur2.execute.call_args.args[0]
    assert "heartbeat_at = NULL" in sql_done

    dconn, dcur = _make_fake_conn()
    with patch.object(doc_schema, "get_user_connection", return_value=dconn):
        doc_schema.update_document_state("u1", 2, status="ocr", status_message="p1")
    assert "heartbeat_at = NOW()" in dcur.execute.call_args.args[0]

    dconn2, dcur2 = _make_fake_conn()
    with patch.object(doc_schema, "get_user_connection", return_value=dconn2):
        doc_schema.update_document_state("u1", 2, status="ready", status_message="done")
    assert "heartbeat_at = NULL" in dcur2.execute.call_args.args[0]


def test_lifespan_recovers_only_stale_jobs_on_startup():
    with (
        patch.object(main_mod, "init_schema") as mock_init,
        patch.object(main_mod, "recover_stale_repo_jobs", return_value=1) as mock_repo_rec,
        patch.object(main_mod, "recover_stale_document_jobs", return_value=2) as mock_doc_rec,
    ):
        from fastapi.testclient import TestClient

        with TestClient(main_mod.app):
            pass

    mock_init.assert_called_once()
    mock_repo_rec.assert_called_once_with(15)
    mock_doc_rec.assert_called_once_with(15)


def test_doc_worker_and_repo_embeddings_have_heartbeat_helpers():
    assert hasattr(doc_worker, "_HeartbeatThread")
    from app import embeddings as emb_mod

    assert hasattr(emb_mod, "_HeartbeatThread")

    # Verify a live heartbeat prevents a document from appearing stalled.
    from app.documents import router as doc_router

    now = datetime.now(timezone.utc)
    live_doc = {
        "status": "ocr",
        "heartbeat_at": (now - timedelta(minutes=2)).isoformat(),
        "updated_at": (now - timedelta(minutes=30)).isoformat(),
    }
    stale_doc = {
        "status": "ocr",
        "heartbeat_at": (now - timedelta(minutes=20)).isoformat(),
        "updated_at": (now - timedelta(minutes=20)).isoformat(),
    }
    assert doc_router._is_doc_stalled(live_doc) is False
    assert doc_router._is_doc_stalled(stale_doc) is True
