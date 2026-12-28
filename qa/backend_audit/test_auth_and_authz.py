"""Phase 2: Authentication (JWT) and cross-user Authorization (IDOR / tenant isolation) tests."""

from __future__ import annotations

import pytest

from conftest import TEST_ISSUER, USER_A, USER_B


PROTECTED_ENDPOINTS = [
    ("GET", "/me", None),
    ("GET", "/repos", None),
    ("POST", "/repos/ingest", {"json": {"url": "https://github.com/acme/demo"}}),
    ("DELETE", "/repos/1", None),
    ("POST", "/repos/1/reindex", None),
    ("GET", "/repos/1/status", None),
    ("GET", "/repos/1/chunks", None),
    ("GET", "/repos/1/chunks/1", None),
    ("POST", "/repos/1/embed", None),
    ("POST", "/repos/1/embed/stop", None),
    ("POST", "/repos/1/search", {"json": {"query": "hello"}}),
    ("GET", "/repos/1/messages", None),
    ("DELETE", "/repos/1/messages", None),
    ("POST", "/repos/1/ask", {"json": {"question": "hello"}}),
    ("GET", "/documents", None),
    ("POST", "/documents/upload", {"files": [("files", ("a.txt", b"hello world", "text/plain"))]}),
    ("GET", "/documents/chat/messages", None),
    ("DELETE", "/documents/chat/messages", None),
    ("POST", "/documents/ask", {"json": {"question": "hello"}}),
    ("GET", "/documents/1", None),
    ("POST", "/documents/1/retry", None),
    ("DELETE", "/documents/1", None),
    ("GET", "/documents/1/pages/1", None),
    ("GET", "/documents/1/pages/1/image", None),
    ("GET", "/documents/1/file", None),
]


@pytest.mark.parametrize("method,path,kwargs", PROTECTED_ENDPOINTS)
def test_unauthenticated_rejected_on_all_protected_endpoints(api, method, path, kwargs):
    client, _store, _keys, _headers = api
    resp = client.request(method, path, **(kwargs or {}))
    assert resp.status_code == 401, f"{method} {path} returned {resp.status_code}"


def test_jwt_attacks_rejected(api):
    client, _store, keys, _headers = api

    bad_headers = [
        ("missing_scheme", {"Authorization": keys.make_token(USER_A)}),
        ("basic_scheme", {"Authorization": "Basic dXNlcjpwYXNz"}),
        ("empty_bearer", {"Authorization": "Bearer   "}),
        ("malformed", {"Authorization": "Bearer not.a.jwt"}),
        ("expired", {"Authorization": f"Bearer {keys.make_token(USER_A, exp_offset=-60)}"}),
        ("wrong_sig", {"Authorization": f"Bearer {keys.make_token(USER_A, key=keys.ed_other)}"}),
        ("wrong_issuer", {"Authorization": f"Bearer {keys.make_token(USER_A, iss='https://evil.example')}"}),
        ("alg_none", {"Authorization": f"Bearer {keys.make_token(USER_A, alg='none')}"}),
        ("hs256_confusion", {"Authorization": f"Bearer {keys.make_token(USER_A, alg='HS256')}"}),
        ("missing_sub", {"Authorization": f"Bearer {keys.make_token(USER_A, drop_claims=('sub',))}"}),
        ("blank_sub", {"Authorization": f"Bearer {keys.make_token(USER_A, extra={'sub': '   '})}"}),
        ("missing_exp", {"Authorization": f"Bearer {keys.make_token(USER_A, drop_claims=('exp',))}"}),
        ("missing_iss", {"Authorization": f"Bearer {keys.make_token(USER_A, drop_claims=('iss',))}"}),
    ]
    for label, hdr in bad_headers:
        r = client.get("/me", headers=hdr)
        assert r.status_code == 401, f"JWT attack '{label}' should return 401, got {r.status_code}"


def test_jwt_missing_or_wrong_audience_rejected(api):
    """H-2: Neon Auth JWTs must carry aud matching NEON_AUTH_BASE_URL origin."""
    client, _store, keys, _headers = api
    wrong_aud = keys.make_token(USER_A, aud="https://completely-different-service.example")
    assert client.get("/me", headers={"Authorization": f"Bearer {wrong_aud}"}).status_code == 401
    missing_aud = keys.make_token(USER_A, aud=None)
    assert client.get("/me", headers={"Authorization": f"Bearer {missing_aud}"}).status_code == 401
    valid_aud = keys.make_token(USER_A, aud=TEST_ISSUER)
    r = client.get("/me", headers={"Authorization": f"Bearer {valid_aud}"})
    assert r.status_code == 200
    assert r.json()["user_id"] == USER_A["sub"]


def test_jwt_only_eddsa_algorithm_accepted(api):
    """H-2: Pin algorithm strictly to EdDSA (Neon Auth Ed25519)."""
    client, _store, keys, _headers = api
    assert client.get("/me", headers={"Authorization": f"Bearer {keys.make_token(USER_A, alg='EdDSA', iss=TEST_ISSUER)}"}).status_code == 200
    for disallowed_alg in ("ES256", "RS256"):
        tok = keys.make_token(USER_A, alg=disallowed_alg, iss=TEST_ISSUER)
        assert client.get("/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401, (
            f"Expected {disallowed_alg} to be rejected"
        )


def test_idor_user_a_cannot_access_user_b_repos(api):
    client, store, _keys, headers = api
    repo_a, chunks_a = store.seed_repo(USER_A["sub"], "https://github.com/alice/private-a", owner="alice", name="private-a")
    repo_b, chunks_b = store.seed_repo(USER_B["sub"], "https://github.com/bob/private-b", owner="bob", name="private-b")

    ha = headers(USER_A)
    hb = headers(USER_B)

    # List isolation
    a_repos = [r["repo_id"] for r in client.get("/repos", headers=ha).json()]
    assert a_repos == [repo_a["repo_id"]]

    # User A tries EVERY repo endpoint with User B's repo_id
    bid = repo_b["repo_id"]
    bchunk = chunks_b[0]["id"]
    attempts = [
        ("GET", f"/repos/{bid}/status", None),
        ("GET", f"/repos/{bid}/chunks", None),
        ("GET", f"/repos/{bid}/chunks/{bchunk}", None),
        ("POST", f"/repos/{bid}/embed", None),
        ("POST", f"/repos/{bid}/embed/stop", None),
        ("POST", f"/repos/{bid}/reindex", None),
        ("POST", f"/repos/{bid}/search", {"json": {"query": "secret"}}),
        ("GET", f"/repos/{bid}/messages", None),
        ("DELETE", f"/repos/{bid}/messages", None),
        ("POST", f"/repos/{bid}/ask", {"json": {"question": "secret"}}),
        ("DELETE", f"/repos/{bid}", None),
    ]
    for method, path, kw in attempts:
        resp = client.request(method, path, headers=ha, **(kw or {}))
        assert resp.status_code == 404, f"IDOR {method} {path} returned {resp.status_code}: {resp.text}"

    # Cross-repo chunk_id under User A's valid repo_id
    r_cross = client.get(f"/repos/{repo_a['repo_id']}/chunks/{bchunk}", headers=ha)
    assert r_cross.status_code == 404
    assert "user-b" not in r_cross.text

    # Sanity: User B still owns their repo and chunk
    assert client.get(f"/repos/{bid}/chunks/{bchunk}", headers=hb).status_code == 200
    assert chunks_a[0]["repo_id"] == repo_a["repo_id"]


def test_idor_user_a_cannot_access_user_b_documents(api):
    client, store, _keys, headers = api
    doc_a = store.seed_doc(USER_A["sub"], filename="alice.pdf", text="Alice payroll 123")
    doc_b = store.seed_doc(USER_B["sub"], filename="bob.pdf", text="Bob secret salary 999")

    ha = headers(USER_A)

    # List isolation
    docs_a = client.get("/documents", headers=ha).json()["documents"]
    assert [d["doc_id"] for d in docs_a] == [doc_a["doc_id"]]

    # User A tries EVERY doc endpoint with User B's doc_id
    bid = doc_b["doc_id"]
    attempts = [
        ("GET", f"/documents/{bid}", None),
        ("POST", f"/documents/{bid}/retry", None),
        ("DELETE", f"/documents/{bid}", None),
        ("GET", f"/documents/{bid}/pages/1", None),
        ("GET", f"/documents/{bid}/pages/1/image", None),
        ("GET", f"/documents/{bid}/file", None),
        ("POST", "/documents/ask", {"json": {"question": "salary", "doc_ids": [bid]}}),
        # Mixed list containing A's doc and B's doc must reject with 404
        ("POST", "/documents/ask", {"json": {"question": "salary", "doc_ids": [doc_a["doc_id"], bid]}}),
    ]
    for method, path, kw in attempts:
        resp = client.request(method, path, headers=ha, **(kw or {}))
        assert resp.status_code == 404, f"Doc IDOR {method} {path} returned {resp.status_code}: {resp.text}"

    # Verify User B's document and blob are untouched
    assert bid in store.documents
    assert (USER_B["sub"], bid, "original", 0) in store.doc_blobs


def test_shared_public_repo_only_job_starter_can_stop_and_stop_is_rate_limited(api):
    """H-4: Only the user who started a shared repo embed job can stop it, and stops/reindexes are rate-limited."""
    client, store, _keys, headers = api
    repo_a, _ = store.seed_repo(USER_A["sub"], "https://github.com/oss/shared", owner="oss", name="shared", chunk_count=10, embed_done=3, index_status="ready")

    # User A starts the embedding job
    r_start = client.post(f"/repos/{repo_a['repo_id']}/embed", headers=headers(USER_A))
    assert r_start.status_code == 202
    assert store.repos[repo_a["repo_id"]]["index_started_by"] == USER_A["sub"]

    # User B links the same shared repo via /repos/ingest
    r_link = client.post("/repos/ingest", json={"url": "https://github.com/oss/shared"}, headers=headers(USER_B))
    assert r_link.status_code == 200
    assert r_link.json()["repo_id"] == repo_a["repo_id"]
    assert r_link.json()["reused_shared_repo"] is False  # Half-embedded

    # User B cannot stop User A's active job -> 403 Forbidden
    r_stop_b = client.post(f"/repos/{repo_a['repo_id']}/embed/stop", headers=headers(USER_B))
    assert r_stop_b.status_code == 403
    assert store.repos[repo_a["repo_id"]]["index_status"] == "embedding"

    # User B cannot re-index while User A's job is active -> 409 Conflict
    r_reindex_b = client.post(f"/repos/{repo_a['repo_id']}/reindex", headers=headers(USER_B))
    assert r_reindex_b.status_code == 409

    # User A (starter) CAN stop their own job
    r_stop_a = client.post(f"/repos/{repo_a['repo_id']}/embed/stop", headers=headers(USER_A))
    assert r_stop_a.status_code == 200
    assert store.repos[repo_a["repo_id"]]["index_status"] == "stopped"

    # Repeated /embed/stop calls by User A hit per-user rate limit -> 429
    codes = [client.post(f"/repos/{repo_a['repo_id']}/embed/stop", headers=headers(USER_A)).status_code for _ in range(8)]
    assert 429 in codes


def test_reindex_rate_limit_and_keeps_old_chunks_on_clone_failure(api):
    """H-4: Re-index is rate-limited and clone failures never overwrite existing repo status or chunks."""
    from unittest.mock import patch
    from app.ingestion import pipeline as pipeline_mod

    client, store, _keys, headers = api
    repo_a, _ = store.seed_repo(USER_A["sub"], "https://github.com/oss/keep-old", owner="oss", name="keep-old", chunk_count=4, embed_done=4, index_status="ready")

    codes = [client.post(f"/repos/{repo_a['repo_id']}/reindex", headers=headers(USER_A)).status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200]
    assert 429 in codes

    # Verify real pipeline leaves DB status untouched when clone fails on re-index.
    with (
        patch.object(pipeline_mod, "clone_repository", side_effect=RuntimeError("clone failed")),
        patch.object(pipeline_mod, "update_repo_index_state") as mock_update,
    ):
        try:
            pipeline_mod.ingest_repository("https://github.com/oss/keep-old", repo_id_hint=repo_a["repo_id"])
            assert False, "Expected RuntimeError"
        except RuntimeError:
            pass
    mock_update.assert_not_called()


def test_real_stop_repo_embed_job_rejects_non_owner():
    """H-4: Real stop_repo_embed_job raises PermissionError for a non-owner without touching cancel event."""
    import threading
    from unittest.mock import MagicMock, patch
    from app import embeddings as emb_mod

    ev = threading.Event()
    fake_conn = MagicMock()
    cur = MagicMock()
    cur.fetchone.return_value = (777, "embedding", USER_A["sub"], 20, 5)
    fake_conn.__enter__.return_value = fake_conn
    fake_conn.cursor.return_value.__enter__.return_value = cur

    with emb_mod._JOB_LOCK:
        emb_mod._ACTIVE_REPO_JOBS.add(777)
        emb_mod._CANCEL_EVENTS[777] = ev
        emb_mod._REPO_LIVE_META[777] = {"started_by": USER_A["sub"]}
    try:
        with (
            patch.object(emb_mod, "get_connection", return_value=fake_conn),
            patch.object(emb_mod, "update_repo_index_state") as mock_update,
        ):
            try:
                emb_mod.stop_repo_embed_job(777, requested_by_user_id=USER_B["sub"])
                assert False, "Expected PermissionError"
            except PermissionError:
                pass
        assert not ev.is_set()
        mock_update.assert_not_called()
    finally:
        with emb_mod._JOB_LOCK:
            emb_mod._ACTIVE_REPO_JOBS.discard(777)
            emb_mod._CANCEL_EVENTS.pop(777, None)
            emb_mod._REPO_LIVE_META.pop(777, None)
