"""Unit tests for cited, cached repo overview generation and Mermaid sanitization."""

from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import main, overview
from app.auth import AuthUser


class TestRepoOverview(unittest.TestCase):
    def test_sanitize_mermaid_strips_dangerous_directives_and_html(self):
        dirty = """```mermaid
%%{init: {'theme':'dark'}}%%
flowchart TD
  A["<script>alert(1)</script>API;Server"] --> B[DB & Cache #1]
  click A "javascript:alert(1)"
  style A fill:#f00
  classDef bad fill:#000
  C[Evil] --> D[https://evil.example/x]
```"""
        cleaned = overview.sanitize_mermaid_diagram(dirty)
        self.assertTrue(cleaned.startswith("flowchart TD"))
        self.assertNotIn("%%{", cleaned)
        self.assertNotIn("<script", cleaned.lower())
        self.assertNotIn("click ", cleaned.lower())
        self.assertNotIn("style ", cleaned.lower())
        self.assertNotIn("classdef", cleaned.lower())
        self.assertNotIn("javascript:", cleaned.lower())
        self.assertNotIn("https://", cleaned.lower())
        self.assertIn("APIServer", cleaned.replace(" ", ""))
        self.assertIn("DB and Cache 1", cleaned)

        self.assertEqual(overview.sanitize_mermaid_diagram("sequenceDiagram\nA->>B: hi"), "")
        self.assertEqual(overview.sanitize_mermaid_diagram("flowchart TD\n"), "")

    def test_generate_repo_overview_drops_uncited_claims(self):
        sample_chunks = [
            {
                "id": 11,
                "file_path": "README.md",
                "language": "markdown",
                "symbol_name": "intro",
                "chunk_type": "section",
                "start_line": 1,
                "end_line": 10,
                "content": "# Demo\nWeb API",
            },
            {
                "id": 12,
                "file_path": "app/main.py",
                "language": "python",
                "symbol_name": "create_app",
                "chunk_type": "function",
                "start_line": 5,
                "end_line": 20,
                "content": "def create_app(): pass",
            },
        ]
        draft = overview.RepoOverviewDraft(
            purpose="Demo web API.",
            purpose_cited_chunk_ids=[11, 999],
            key_folders=[
                overview.OverviewFolderDraft(path="app", summary="API entry.", cited_chunk_ids=[12]),
                overview.OverviewFolderDraft(path="ghost", summary="Hallucinated.", cited_chunk_ids=[999]),
            ],
            entry_points=[
                overview.OverviewEntryPointDraft(
                    file_path="app/main.py",
                    symbol_name="create_app",
                    summary="Creates FastAPI app.",
                    cited_chunk_ids=[12],
                ),
                overview.OverviewEntryPointDraft(
                    file_path="fake.py",
                    symbol_name="fake",
                    summary="No valid cite.",
                    cited_chunk_ids=[],
                ),
            ],
            mermaid_diagram="flowchart LR\n  A[Client] --> B[app/main.py]",
        )
        with (
            patch.object(overview, "get_overview_representative_chunks", return_value=sample_chunks),
            patch.object(overview, "get_gemini_api_key", return_value="test-key"),
            patch.object(overview, "get_gemini_model", return_value="test-model"),
            patch.object(overview.genai, "Client"),
            patch.object(overview, "_generate_draft", return_value=draft),
        ):
            res = overview.generate_repo_overview(5, owner="acme", name="demo")

        self.assertEqual([c["chunk_id"] for c in res["purpose_citations"]], [11])
        self.assertEqual([f["path"] for f in res["key_folders"]], ["app"])
        self.assertEqual([e["file_path"] for e in res["entry_points"]], ["app/main.py"])
        self.assertTrue(res["mermaid_diagram"].startswith("flowchart LR"))

    def test_post_overview_uses_cache_free_and_refunds_on_failure(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        repo = {"repo_id": 5, "owner": "acme", "name": "demo", "commit_sha": "abc1234"}
        cached_doc = {"purpose": "Cached purpose", "purpose_citations": [], "key_folders": [], "entry_points": [], "mermaid_diagram": ""}

        with (
            patch.object(main, "_require_user_repo", return_value=repo),
            patch.object(main, "get_repo_overview", return_value=cached_doc),
            patch.object(main, "consume_question_quota") as mock_consume,
        ):
            res = main.create_repo_overview(5, user=user)
        self.assertTrue(res["cached"])
        mock_consume.assert_not_called()

        with (
            patch.object(main, "_require_user_repo", return_value=repo),
            patch.object(main, "get_repo_overview", return_value=None),
            patch.object(main, "consume_question_quota", return_value=(True, 2)),
            patch.object(main, "generate_repo_overview", side_effect=RuntimeError("boom")),
            patch.object(main, "_safe_refund_question_quota") as mock_refund,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.create_repo_overview(5, user=user)
        self.assertEqual(ctx.exception.status_code, 500)
        mock_refund.assert_called_once_with("u1", 1)


if __name__ == "__main__":
    unittest.main()
