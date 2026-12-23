"""Tests for Fix 2: half-embedded repos return reused_shared_repo=False."""

import unittest
from unittest.mock import patch

from app import main
from app.auth import AuthUser


class TestHalfEmbeddedRepoReuse(unittest.TestCase):
    def setUp(self):
        self.user = AuthUser(user_id="user-1", email="u1@example.com", name="User 1")

    def _existing(self, chunk_count: int, embed_done: int) -> dict:
        return {
            "repo_id": 42,
            "url": "https://github.com/owner/repo",
            "owner": "owner",
            "name": "repo",
            "commit_sha": "abc123",
            "file_count": 5,
            "chunk_count": chunk_count,
            "embed_done": embed_done,
            "embed_total": chunk_count,
            "languages": {"python": 5},
        }

    def test_owned_half_embedded_returns_false(self):
        with (
            patch.object(main, "get_repo_by_url", return_value=self._existing(10, 4)),
            patch.object(main, "user_has_repo", return_value=True),
            patch.object(main, "link_user_repo") as mock_link,
        ):
            res = main.ingest_repo(main.IngestRequest(url="https://github.com/owner/repo"), user=self.user)
        mock_link.assert_not_called()
        self.assertFalse(res["reused_shared_repo"])
        self.assertEqual(res["chunks_reused"], 4)
        self.assertEqual(res["chunks_needing_embed"], 6)

    def test_shared_half_embedded_links_and_returns_false(self):
        with (
            patch.object(main, "get_repo_by_url", return_value=self._existing(10, 3)),
            patch.object(main, "user_has_repo", return_value=False),
            patch.object(main, "link_user_repo") as mock_link,
        ):
            res = main.ingest_repo(main.IngestRequest(url="https://github.com/owner/repo"), user=self.user)
        mock_link.assert_called_once_with("user-1", 42)
        self.assertFalse(res["reused_shared_repo"])
        self.assertEqual(res["chunks_reused"], 3)
        self.assertEqual(res["chunks_needing_embed"], 7)

    def test_fully_embedded_shared_returns_true(self):
        with (
            patch.object(main, "get_repo_by_url", return_value=self._existing(10, 10)),
            patch.object(main, "user_has_repo", return_value=False),
            patch.object(main, "link_user_repo") as mock_link,
        ):
            res = main.ingest_repo(main.IngestRequest(url="https://github.com/owner/repo"), user=self.user)
        mock_link.assert_called_once_with("user-1", 42)
        self.assertTrue(res["reused_shared_repo"])
        self.assertEqual(res["chunks_reused"], 10)
        self.assertEqual(res["chunks_needing_embed"], 0)


if __name__ == "__main__":
    unittest.main()
