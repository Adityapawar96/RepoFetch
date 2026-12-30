"""Unit tests for new-commits check endpoint and GitHub HEAD commit helper."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app import main
from app.auth import AuthUser
from app.ingestion.git_loader import fetch_latest_default_branch_commit


class _FakeResp:
    def __init__(self, body: dict):
        self._raw = json.dumps(body).encode("utf-8")

    def read(self, _n: int = -1) -> bytes:
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


class TestRepoUpdates(unittest.TestCase):
    def setUp(self):
        main._UPDATES_LIMITER.reset()

    def test_fetch_latest_commit_validates_slug_and_sha(self):
        with self.assertRaises(ValueError):
            fetch_latest_default_branch_commit("../bad", "repo")

        valid_sha = "A1b2C3d4" * 5
        with patch("app.ingestion.git_loader.urllib.request.urlopen", return_value=_FakeResp({"sha": valid_sha})):
            self.assertEqual(fetch_latest_default_branch_commit("acme", "demo"), valid_sha.lower())

        with patch("app.ingestion.git_loader.urllib.request.urlopen", return_value=_FakeResp({"sha": "not-a-sha!"})):
            with self.assertRaises(RuntimeError):
                fetch_latest_default_branch_commit("acme", "demo")

    def test_updates_endpoint_uses_fresh_cache_without_calling_github(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        recent = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
        repo = {
            "repo_id": 1,
            "owner": "acme",
            "name": "demo",
            "commit_sha": "1111111111111111111111111111111111111111",
            "latest_commit_sha": "2222222222222222222222222222222222222222",
            "latest_commit_checked_at": recent,
        }
        with (
            patch.object(main, "_require_user_repo", return_value=repo),
            patch.object(main, "fetch_latest_default_branch_commit") as mock_fetch,
        ):
            res = main.check_repo_updates(1, refresh=False, user=user)

        mock_fetch.assert_not_called()
        self.assertTrue(res["cached"])
        self.assertTrue(res["has_updates"])
        self.assertEqual(res["latest_commit_sha"], "2222222222222222222222222222222222222222")

    def test_updates_endpoint_refreshes_expired_cache_and_handles_same_commit(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        stale = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
        sha = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        repo = {
            "repo_id": 2,
            "owner": "acme",
            "name": "demo",
            "commit_sha": sha,
            "latest_commit_sha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            "latest_commit_checked_at": stale,
        }
        with (
            patch.object(main, "_require_user_repo", return_value=repo),
            patch.object(main, "fetch_latest_default_branch_commit", return_value=sha) as mock_fetch,
            patch.object(main, "update_repo_latest_commit", return_value="2026-12-30T10:00:00+00:00") as mock_save,
        ):
            res = main.check_repo_updates(2, refresh=False, user=user)

        mock_fetch.assert_called_once_with("acme", "demo")
        mock_save.assert_called_once_with(2, sha)
        self.assertFalse(res["cached"])
        self.assertFalse(res["has_updates"])
        self.assertIsNone(res["error"])

    def test_updates_endpoint_graceful_on_github_error_and_rate_limit(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        repo = {
            "repo_id": 3,
            "owner": "acme",
            "name": "demo",
            "commit_sha": "1111111111111111111111111111111111111111",
            "latest_commit_sha": None,
            "latest_commit_checked_at": None,
        }
        with (
            patch.object(main, "_require_user_repo", return_value=repo),
            patch.object(main, "fetch_latest_default_branch_commit", side_effect=OSError("offline")),
        ):
            res = main.check_repo_updates(3, refresh=True, user=user)
        self.assertFalse(res["has_updates"])
        self.assertIsNotNone(res["error"])

        with (
            patch.object(main, "_require_user_repo", return_value=repo),
            patch.object(main._UPDATES_LIMITER, "allow", return_value=False),
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.check_repo_updates(3, refresh=True, user=user)
        self.assertEqual(ctx.exception.status_code, 429)


if __name__ == "__main__":
    unittest.main()
