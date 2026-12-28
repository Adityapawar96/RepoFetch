"""Phase 1 & 2: Functional API tests across all 27 endpoints, cascades, restart state, and quota abuse."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

from conftest import USER_A, USER_B


def test_health_and_db_endpoints(api):
    client, _store, _keys, _headers = api
    r1 = client.get("/health")
    assert r1.status_code == 200
    assert r1.json() == {"status": "ok", "auth": "neon_auth_jwt"}

    r2 = client.get("/health/db")
    assert r2.status_code == 200
    # M-8: public /health/db must not disclose PostgreSQL or pgvector versions
    assert r2.json() == {"status": "ok"}
    assert "postgres_version" not in r2.json()
    assert "pgvector_version" not in r2.json()


def test_full_repo_lifecycle_and_validation(api):
    client, store, _keys, headers = api
    ha = headers(USER_A)

    # /me (L-4: includes embeds_run and embeds_limit)
    me = client.get("/me", headers=ha)
    assert me.status_code == 200
    assert me.json()["usage"]["embeds_run"] == 0
    assert me.json()["usage"]["embeds_limit"] >= 1

    # Ingest invalid URL -> 400
    assert client.post("/repos/ingest", json={"url": "https://gitlab.com/a/b"}, headers=ha).status_code == 400
    # Missing field -> 422
    assert client.post("/repos/ingest", json={}, headers=ha).status_code == 422
    # Wrong type -> 422
    assert client.post("/repos/ingest", json={"url": 12345}, headers=ha).status_code == 422

    # Valid ingest -> 200
    r_ing = client.post("/repos/ingest", json={"url": "https://github.com/acme/alpha"}, headers=ha)
    assert r_ing.status_code == 200
    rid = r_ing.json()["repo_id"]
    assert r_ing.json()["reused_shared_repo"] is False

    # Embed -> 202
    assert client.post(f"/repos/{rid}/embed", headers=ha).status_code == 202
    # Status -> 200
    assert client.get(f"/repos/{rid}/status", headers=ha).status_code == 200
    # Stop -> 200
    assert client.post(f"/repos/{rid}/embed/stop", headers=ha).status_code == 200
    # Reindex -> 200
    assert client.post(f"/repos/{rid}/reindex", headers=ha).status_code == 200

    # Chunks query bounds
    assert client.get(f"/repos/{rid}/chunks?limit=0", headers=ha).status_code == 422
    assert client.get(f"/repos/{rid}/chunks?limit=501", headers=ha).status_code == 422
    assert client.get(f"/repos/{rid}/chunks?limit=10&include_content=true", headers=ha).status_code == 200
    assert client.get(f"/repos/{rid}/chunks/999999", headers=ha).status_code == 404
    assert client.get(f"/repos/{rid}/chunks/1?context=101", headers=ha).status_code == 422

    # Search validation
    assert client.post(f"/repos/{rid}/search", json={"query": "   "}, headers=ha).status_code == 400
    assert client.post(f"/repos/{rid}/search", json={"query": "x" * 1001}, headers=ha).status_code == 422
    assert client.post(f"/repos/{rid}/search", json={"query": "hello", "mode": "bogus"}, headers=ha).status_code == 400
    assert client.post(f"/repos/{rid}/search", json={"query": "hello", "top_k": 26}, headers=ha).status_code == 422
    assert client.post(f"/repos/{rid}/search", json={"query": "hello", "mode": "hybrid"}, headers=ha).status_code == 200

    # Ask validation & messages lifecycle
    assert client.post(f"/repos/{rid}/ask", json={"question": "   "}, headers=ha).status_code == 400
    assert client.post(f"/repos/{rid}/ask", json={"question": "q" * 1001}, headers=ha).status_code == 422
    r_ask = client.post(f"/repos/{rid}/ask", json={"question": "What does alpha do?"}, headers=ha)
    assert r_ask.status_code == 200
    msgs = client.get(f"/repos/{rid}/messages", headers=ha).json()
    assert len(msgs) == 2
    assert client.delete(f"/repos/{rid}/messages", headers=ha).json()["deleted_count"] == 2

    # Delete unlinks User A only; leaves orphan repo in repos table
    assert client.delete(f"/repos/{rid}", headers=ha).status_code == 200
    assert client.delete(f"/repos/{rid}", headers=ha).status_code == 404
    assert rid in store.repos  # Orphan repo remains when 0 users link it


def test_full_documents_lifecycle_and_validation(api):
    client, store, _keys, headers = api
    ha = headers(USER_A)

    # Empty upload list / empty file
    assert client.post("/documents/upload", files=[("files", ("empty.txt", b"", "text/plain"))], headers=ha).status_code == 400

    # Valid upload
    r_up = client.post(
        "/documents/upload",
        files=[("files", ("notes.txt", b"Hello Marathi \xe0\xa4\xa8\xe0\xa4\xae\xe0\xa4\xb8\xe0\xa5\x8d\xe0\xa4\x95\xe0\xa4\xbe\xe0\xa4\xb0", "text/plain"))],
        headers=ha,
    )
    assert r_up.status_code == 200
    did = r_up.json()["uploaded"][0]["doc_id"]
    assert (USER_A["sub"], did) in store.started_doc_jobs

    # Mark ready with page 1
    store.documents[did]["status"] = "ready"
    store.documents[did]["page_count"] = 1
    store.doc_pages[(USER_A["sub"], did, 1)] = {
        "doc_id": did, "page_number": 1, "method": "text", "warnings": [], "ocr_done": True, "has_image": True, "extracted_text": "Hello"
    }
    store.doc_blobs[(USER_A["sub"], did, "page_image", 1)] = (b"\x89PNG\r\n\x1a\nOK", "image/png")

    # Detail, page, image, file
    assert client.get(f"/documents/{did}", headers=ha).status_code == 200
    assert client.get(f"/documents/{did}/pages/1", headers=ha).status_code == 200
    assert client.get(f"/documents/{did}/pages/99", headers=ha).status_code == 404
    r_img = client.get(f"/documents/{did}/pages/1/image", headers=ha)
    assert r_img.status_code == 200
    assert r_img.headers.get("x-content-type-options") == "nosniff"
    r_file = client.get(f"/documents/{did}/file", headers=ha)
    assert r_file.status_code == 200
    assert r_file.headers.get("x-content-type-options") == "nosniff"
    # M-7: serve untrusted original downloads as attachment (never inline)
    assert r_file.headers.get("content-disposition", "").startswith("attachment;")

    # Ask validation
    assert client.post("/documents/ask", json={"question": "  "}, headers=ha).status_code == 400
    assert client.post("/documents/ask", json={"question": "x" * 1001}, headers=ha).status_code == 422
    assert client.post("/documents/ask", json={"question": "hi", "mode": "bad"}, headers=ha).status_code == 400
    assert client.post("/documents/ask", json={"question": "hi", "top_k": 13}, headers=ha).status_code == 422
    assert client.post("/documents/ask", json={"question": "What is in notes?", "doc_ids": [did]}, headers=ha).status_code == 200

    # Messages & clear
    assert len(client.get("/documents/chat/messages", headers=ha).json()) == 2
    assert client.delete("/documents/chat/messages", headers=ha).json()["deleted_count"] == 2

    # Delete cascades blobs & pages
    assert client.delete(f"/documents/{did}", headers=ha).status_code == 200
    assert (USER_A["sub"], did, "original", 0) not in store.doc_blobs
    assert (USER_A["sub"], did, 1) not in store.doc_pages


def test_parallel_repo_quota_enforced_atomically(api):
    client, _store, _keys, headers = api
    ha = headers(USER_A)

    def send_ingest(idx: int) -> int:
        return client.post(
            "/repos/ingest",
            json={"url": f"https://github.com/acme/parallel-repo-{idx}"},
            headers=ha,
        ).status_code

    with ThreadPoolExecutor(max_workers=10) as pool:
        codes = list(pool.map(send_ingest, range(10)))

    assert codes.count(200) == 5, f"Expected 5 allowed repos/day, got codes={codes}"
    assert codes.count(429) == 5


def test_parallel_document_upload_is_non_blocking_capped_and_atomic(api):
    """M-3: Upload endpoint runs sync I/O off the event loop, caps files/request, and enforces max_docs atomically."""
    import inspect
    from app.documents import router as doc_router_mod
    from app.documents import schema as doc_schema_mod

    # Must be a sync `def` endpoint (FastAPI threadpool) so DB/file I/O cannot block the event loop.
    assert not inspect.iscoroutinefunction(doc_router_mod.upload_documents)
    # Must expose atomic DB helper using advisory transaction lock + conditional INSERT.
    assert hasattr(doc_schema_mod, "create_document_if_under_limit")
    src = inspect.getsource(doc_schema_mod.create_document_if_under_limit)
    assert "pg_advisory_xact_lock" in src
    assert "SELECT COUNT(*)" in src

    client, store, _keys, headers = api
    ha = headers(USER_A)

    # Rejects too many files in a single upload request (default cap 10).
    too_many = [("files", (f"f{i}.txt", b"hello", "text/plain")) for i in range(11)]
    r_cap = client.post("/documents/upload", files=too_many, headers=ha)
    assert r_cap.status_code == 400
    assert "10" in r_cap.json()["detail"]

    # Parallel single-file uploads enforce max_docs=10 strictly.
    def upload_one(idx: int) -> int:
        return client.post(
            "/documents/upload",
            files=[("files", (f"race_{idx}.txt", b"safe test text", "text/plain"))],
            headers=ha,
        ).status_code

    with ThreadPoolExecutor(max_workers=12) as pool:
        codes = list(pool.map(upload_one, range(12)))

    created = sum(1 for d in store.documents.values() if d["user_id"] == USER_A["sub"])
    assert created == 10
    assert codes.count(200) == 10
    assert codes.count(400) == 2


def test_document_retry_rejects_ready_docs_and_rate_limits(api):
    """H-5: /documents/{id}/retry allows only failed or stalled docs and enforces per-user rate limit."""
    client, store, _keys, headers = api
    ready_doc = store.seed_doc(USER_A["sub"], filename="ready.pdf", status="ready")
    ha = headers(USER_A)

    # Ready documents must be rejected with 409 Conflict and start zero jobs.
    r_ready = client.post(f"/documents/{ready_doc['doc_id']}/retry", headers=ha)
    assert r_ready.status_code == 409
    assert len(store.started_doc_jobs) == 0

    # Active non-stalled document must also be rejected with 409 Conflict.
    active_doc = store.seed_doc(USER_A["sub"], filename="active.pdf", status="ocr")
    r_active = client.post(f"/documents/{active_doc['doc_id']}/retry", headers=ha)
    assert r_active.status_code == 409
    assert len(store.started_doc_jobs) == 0

    # Stalled document (>15 min old) IS allowed to retry.
    stalled_doc = store.seed_doc(USER_A["sub"], filename="stalled.pdf", status="indexing")
    store.documents[stalled_doc["doc_id"]]["updated_at"] = "2020-01-01T00:00:00+00:00"
    r_stalled = client.post(f"/documents/{stalled_doc['doc_id']}/retry", headers=ha)
    assert r_stalled.status_code == 200
    assert len(store.started_doc_jobs) == 1

    # Repeated retries on a failed document hit per-user rate limit -> 429.
    failed_doc = store.seed_doc(USER_A["sub"], filename="failed.pdf", status="failed")
    codes = []
    for _ in range(8):
        store.documents[failed_doc["doc_id"]]["status"] = "failed"
        codes.append(client.post(f"/documents/{failed_doc['doc_id']}/retry", headers=ha).status_code)
    assert codes[:4] == [200, 200, 200, 200]
    assert 429 in codes


def test_delete_document_handles_null_doc_id_and_filters_in_sql(api):
    """M-6: delete_document_and_citations handles doc_id=None/malformed safely and filters rows in SQL."""
    from unittest.mock import MagicMock, patch
    from app.documents import schema as doc_schema

    client, store, _keys, headers = api
    doc = store.seed_doc(USER_A["sub"], filename="corrupt_cit.pdf", status="ready")
    store.doc_messages[USER_A["sub"]] = [
        {
            "id": "1",
            "role": "assistant",
            "text": "hi",
            "doc_ids": [doc["doc_id"], None],
            "citations": [
                {"doc_id": None, "filename": "x.pdf"},
                {"doc_id": doc["doc_id"], "filename": "corrupt_cit.pdf"},
                {"doc_id": "bad-id", "filename": "y.pdf"},
            ],
        }
    ]
    r = client.delete(f"/documents/{doc['doc_id']}", headers=headers(USER_A))
    assert r.status_code == 200
    assert doc["doc_id"] not in store.documents
    msg = store.doc_messages[USER_A["sub"]][0]
    assert len(msg["citations"]) == 2  # Only the deleted doc's citation removed
    assert msg["doc_ids"] == [None]

    # Verify real SQL helper filters candidate rows with LIKE and survives null/malformed doc_id.
    cur = MagicMock()
    cur.fetchone.return_value = (42,)
    cur.fetchall.return_value = [
        (7, '[{"doc_id": null}, {"doc_id": 42}, {"doc_id": "oops"}]', "[42, null]"),
    ]
    conn = MagicMock()
    conn.__enter__.return_value = conn
    conn.cursor.return_value.__enter__.return_value = cur
    with patch.object(doc_schema, "get_user_connection", return_value=conn):
        assert doc_schema.delete_document_and_citations("u1", 42) is True
    select_sql, select_params = cur.execute.call_args_list[1].args
    assert "LIKE %s" in select_sql
    assert "%42%" in select_params
    update_sql, update_params = cur.execute.call_args_list[2].args
    assert "UPDATE document_chat_messages" in update_sql
    assert '"doc_id": 42' not in update_params[0]
    assert "null" in update_params[0]


def test_user_a_quota_isolated_from_user_b(api):
    client, _store, _keys, headers = api
    ha = headers(USER_A)
    hb = headers(USER_B)
    for i in range(5):
        assert client.post("/repos/ingest", json={"url": f"https://github.com/alice/r{i}"}, headers=ha).status_code == 200
    assert client.post("/repos/ingest", json={"url": "https://github.com/alice/r5"}, headers=ha).status_code == 429
    # User B still has full quota
    assert client.post("/repos/ingest", json={"url": "https://github.com/bob/r0"}, headers=hb).status_code == 200


def test_orphan_repo_cleanup_defaults_to_dry_run(tmp_path):
    """L-3: cleanup helper defaults to dry_run=True and only deletes orphans when explicitly approved."""
    from unittest.mock import MagicMock, patch
    from app import schema as repo_schema

    orphan_dir = tmp_path / "ghost__repo"
    orphan_dir.mkdir()
    (orphan_dir / "README.md").write_text("hi", encoding="utf-8")

    cur = MagicMock()
    cur.fetchall.return_value = [(99, "https://github.com/ghost/repo", "ghost", "repo", 5)]
    conn = MagicMock()
    conn.__enter__.return_value = conn
    conn.cursor.return_value.__enter__.return_value = cur

    with (
        patch.object(repo_schema, "REPOS_DIR", tmp_path),
        patch.object(repo_schema, "get_direct_connection", return_value=conn),
    ):
        plan = repo_schema.cleanup_orphan_repos()

    assert plan["dry_run"] is True
    assert len(plan["orphan_repos"]) == 1
    assert orphan_dir.exists()  # Untouched on dry run!
    assert all("DELETE FROM repos" not in str(c.args[0]) for c in cur.execute.call_args_list)
