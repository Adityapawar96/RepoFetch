"""Tests for Fix 4: re-index preserves unchanged chunk IDs and stale citations return clear 404."""

import unittest
from contextlib import nullcontext
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app import main, schema
from app.auth import AuthUser
from app.ingestion.parser import compute_chunk_hash


class TestPreserveChunkIdsOnReindex(unittest.TestCase):
    def test_save_repo_chunks_keeps_unchanged_ids_and_deletes_only_changed(self):
        unchanged_hash = compute_chunk_hash("a.py", "python", "keep_fn", "function", 1, 2, "def keep_fn():\n  pass")
        old_changed_hash = compute_chunk_hash("b.py", "python", "old_fn", "function", 1, 2, "def old_fn():\n  pass")
        new_changed_hash = compute_chunk_hash("b.py", "python", "new_fn", "function", 1, 2, "def new_fn():\n  pass")

        mock_cur = MagicMock()
        mock_cur.fetchone.return_value = (77,)
        mock_cur.fetchall.return_value = [
            (101, "a.py", "python", "keep_fn", "function", 1, 2, "def keep_fn():\n  pass", unchanged_hash, "[0.1]", "gemini-embedding-001"),
            (102, "b.py", "python", "old_fn", "function", 1, 2, "def old_fn():\n  pass", old_changed_hash, "[0.2]", "gemini-embedding-001"),
        ]
        mock_conn = MagicMock()
        mock_conn.cursor.return_value = nullcontext(mock_cur)

        chunks = [
            {
                "file_path": "a.py",
                "language": "python",
                "symbol_name": "keep_fn",
                "chunk_type": "function",
                "start_line": 1,
                "end_line": 2,
                "content": "def keep_fn():\n  pass",
                "content_hash": unchanged_hash,
            },
            {
                "file_path": "b.py",
                "language": "python",
                "symbol_name": "new_fn",
                "chunk_type": "function",
                "start_line": 1,
                "end_line": 2,
                "content": "def new_fn():\n  pass",
                "content_hash": new_changed_hash,
            },
        ]

        with patch.object(schema, "get_connection", return_value=nullcontext(mock_conn)):
            res = schema.save_repo_chunks(
                url="https://github.com/owner/repo",
                owner="owner",
                name="repo",
                commit_sha="sha2",
                file_count=2,
                chunks=chunks,
            )

        # Ensure DELETE keeps unchanged ID 101 and never wipes all chunks.
        delete_calls = [c for c in mock_cur.execute.call_args_list if "DELETE FROM code_chunks" in c.args[0]]
        self.assertEqual(len(delete_calls), 1)
        self.assertIn("id <> ALL(%s)", delete_calls[0].args[0])
        self.assertEqual(delete_calls[0].args[1], (77, [101]))

        # Only the new chunk should be inserted.
        mock_cur.executemany.assert_called_once()
        inserted = mock_cur.executemany.call_args.args[1]
        self.assertEqual(len(inserted), 1)
        self.assertEqual(inserted[0][3], "new_fn")

        self.assertEqual(res["chunks_reused"], 1)
        self.assertEqual(res["chunks_needing_embed"], 1)

    def test_missing_chunk_returns_friendly_stale_citation_message(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 77}),
            patch.object(main, "get_chunk_by_id", return_value=None),
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.get_single_chunk(repo_id=77, chunk_id=999999, user=user)
        self.assertEqual(ctx.exception.status_code, 404)
        self.assertEqual(ctx.exception.detail, "This code changed since the answer was given.")


if __name__ == "__main__":
    unittest.main()
