"""Tests for Fix 7: init_schema runs once in FastAPI lifespan, not per request or /health/db."""

import asyncio
import inspect
import unittest
from contextlib import nullcontext
from unittest.mock import MagicMock, patch

from app import db, embeddings, main
from app.ingestion import pipeline


class TestDatabaseSetupLifespan(unittest.TestCase):
    def test_lifespan_calls_init_schema_once(self):
        async def _run():
            with (
                patch.object(main, "init_pool") as mock_pool,
                patch.object(main, "close_pool") as mock_close,
                patch.object(main, "get_direct_connection", return_value=nullcontext(MagicMock())),
                patch.object(main, "init_schema") as mock_init,
                patch.object(main, "recover_stale_repo_jobs", return_value=0),
                patch.object(main, "recover_stale_document_jobs", return_value=0),
            ):
                async with main.lifespan(main.app):
                    mock_pool.assert_called_once()
                    mock_init.assert_called_once()
                mock_close.assert_called_once()

        asyncio.run(_run())

    def test_pipeline_and_embeddings_do_not_call_init_schema(self):
        self.assertNotIn("init_schema", inspect.getsource(pipeline.ingest_repository))
        self.assertNotIn("init_schema", inspect.getsource(embeddings.embed_repo_chunks))

    def test_check_database_does_not_create_extension(self):
        mock_cur = MagicMock()
        mock_cur.fetchone.return_value = ("PostgreSQL 18.0, x86_64", "0.8.0")
        mock_conn = MagicMock()
        mock_conn.cursor.return_value = nullcontext(mock_cur)

        with (
            patch.object(db, "ensure_pgvector_extension") as mock_ext,
            patch.object(db, "get_connection", return_value=nullcontext(mock_conn)),
        ):
            res = db.check_database()

        mock_ext.assert_not_called()
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["pgvector_version"], "0.8.0")


if __name__ == "__main__":
    unittest.main()
