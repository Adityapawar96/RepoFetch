"""Unit tests for Phase 1 Feature 4: starter files and follow-up question sanitization."""

import unittest
from unittest.mock import patch

from app import main, rag, schema
from app.auth import AuthUser


class TestStartersAndFollowUps(unittest.TestCase):
    def test_sanitize_follow_ups_trims_dedupes_and_caps_at_3(self):
        raw = [
            "  How does auth validate tokens?  ",
            "how does auth validate tokens?",
            "",
            "Which middleware checks roles?\nExtra line",
            "Where are errors logged?",
            "Fourth extra question should be dropped",
        ]
        cleaned = rag._sanitize_follow_ups(raw)
        self.assertEqual(
            cleaned,
            [
                "How does auth validate tokens?",
                "Which middleware checks roles? Extra line",
                "Where are errors logged?",
            ],
        )

    def test_answer_question_returns_follow_ups_only_when_found(self):
        chunks = [
            {
                "id": 1,
                "file_path": "app.py",
                "language": "python",
                "symbol_name": "main",
                "chunk_type": "function",
                "start_line": 1,
                "end_line": 5,
                "content": "def main(): pass",
                "score": 0.9,
                "vector_score": 0.9,
            }
        ]
        with (
            patch.object(rag, "hybrid_search", return_value=chunks),
            patch.object(rag, "rerank_chunks", return_value=chunks),
            patch.object(rag, "get_gemini_api_key", return_value="fake"),
            patch.object(rag.genai, "Client"),
            patch.object(
                rag,
                "_generate_with_retry",
                return_value=rag.GroundedAnswer(
                    found=True,
                    answer="Defined in `app.py` [app.py:1-5].",
                    cited_chunk_ids=[1],
                    follow_up_questions=["What calls main?", "Where is config loaded?"],
                ),
            ),
        ):
            res = rag.answer_question(1, "Where is main?")
        self.assertEqual(res["follow_ups"], ["What calls main?", "Where is config loaded?"])

        # found=False must return empty follow_ups.
        with (
            patch.object(rag, "hybrid_search", return_value=chunks),
            patch.object(rag, "rerank_chunks", return_value=chunks),
            patch.object(rag, "get_gemini_api_key", return_value="fake"),
            patch.object(rag.genai, "Client"),
            patch.object(
                rag,
                "_generate_with_retry",
                return_value=rag.GroundedAnswer(
                    found=False,
                    answer="I don't know",
                    cited_chunk_ids=[],
                    follow_up_questions=["Should be ignored"],
                ),
            ),
        ):
            res_idk = rag.answer_question(1, "Where is Stripe?")
        self.assertEqual(res_idk["follow_ups"], [])

    def test_row_to_repo_handles_old_and_new_tuple_shapes(self):
        from datetime import datetime, timezone

        now = datetime.now(timezone.utc)
        base_row = (
            1, "https://github.com/o/r", "o", "r", "abc", 5, 10,
            '{"python": 5}', 0, "{}", "[]", "ready", "Ready", 10, 10, now, None,
        )
        self.assertEqual(schema._row_to_repo(base_row)["sample_files"], [])
        with_files = base_row + (["main.py", "pyproject.toml"],)
        self.assertEqual(schema._row_to_repo(with_files)["sample_files"], ["main.py", "pyproject.toml"])

    def test_ask_repo_persists_follow_ups(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        payload = main.AskRequest(question="Where is main?")
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 1}),
            patch.object(main, "consume_question_quota", return_value=(True, 1)),
            patch.object(main, "list_chat_messages", return_value=[]),
            patch.object(
                main,
                "answer_question",
                return_value={
                    "answer": "In main.py [main.py:1-5]",
                    "found": True,
                    "model": "gemini-3.5-flash-lite",
                    "citations": [],
                    "follow_ups": ["Who calls main?"],
                },
            ),
            patch.object(main, "save_chat_message", return_value={"id": "2"}) as mock_save,
        ):
            main.ask_repo(1, payload, user=user)
        self.assertEqual(mock_save.call_args.kwargs["follow_ups"], ["Who calls main?"])


if __name__ == "__main__":
    unittest.main()
