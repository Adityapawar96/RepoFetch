"""Tests for Fix 5: quota enforcement on reindex/embed/search, no force param, input limits."""

import inspect
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError

from app import main
from app.auth import AuthUser


class TestQuotaAndValidation(unittest.TestCase):
    def setUp(self):
        self.user = AuthUser(user_id="user-q", email="q@example.com", name="Quota User")

    def test_embed_has_no_force_param_and_enforces_quota(self):
        sig = inspect.signature(main.embed_repo)
        self.assertNotIn("force", sig.parameters)

        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 1}),
            patch.object(main, "consume_embed_quota", return_value=(False, 10)),
            patch.object(main, "start_repo_embed_job") as mock_embed,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.embed_repo(repo_id=1, user=self.user)
        self.assertEqual(ctx.exception.status_code, 429)
        mock_embed.assert_not_called()

    def test_reindex_enforces_quota(self):
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 1, "url": "https://github.com/o/r"}),
            patch.object(main, "consume_repo_quota", return_value=(False, 5)),
            patch.object(main, "ingest_repository") as mock_ingest,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.reindex_repo(repo_id=1, user=self.user)
        self.assertEqual(ctx.exception.status_code, 429)
        mock_ingest.assert_not_called()

    def test_search_enforces_quota_and_rejects_empty_before_consuming(self):
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 1}),
            patch.object(main, "consume_question_quota") as mock_quota,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.search_repo(repo_id=1, payload=main.SearchRequest(query="   "), user=self.user)
        self.assertEqual(ctx.exception.status_code, 400)
        mock_quota.assert_not_called()

        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 1}),
            patch.object(main, "consume_question_quota", return_value=(False, 30)),
            patch.object(main, "hybrid_search") as mock_search,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.search_repo(repo_id=1, payload=main.SearchRequest(query="auth"), user=self.user)
        self.assertEqual(ctx.exception.status_code, 429)
        mock_search.assert_not_called()

    def test_ask_rejects_empty_question_before_consuming_quota(self):
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 1}),
            patch.object(main, "consume_question_quota") as mock_quota,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.ask_repo(repo_id=1, payload=main.AskRequest(question="   "), user=self.user)
        self.assertEqual(ctx.exception.status_code, 400)
        mock_quota.assert_not_called()

    def test_max_length_1000_on_question_and_query(self):
        with self.assertRaises(ValidationError):
            main.AskRequest(question="a" * 1001)
        with self.assertRaises(ValidationError):
            main.SearchRequest(query="b" * 1001)
        # Boundary value 1000 is allowed.
        self.assertEqual(len(main.AskRequest(question="a" * 1000).question), 1000)
        self.assertEqual(len(main.SearchRequest(query="b" * 1000).query), 1000)


if __name__ == "__main__":
    unittest.main()
