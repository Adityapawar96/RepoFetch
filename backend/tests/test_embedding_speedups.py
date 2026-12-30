"""Unit tests for shared embedding rate limiter, DB connection reuse, background jobs, and .agents/ skip."""

import threading
import time
import unittest
from unittest.mock import MagicMock, patch

import psycopg

from app import embeddings, main
from app.auth import AuthUser
from app.embedding_limiter import (
    EmbeddingCancelledError,
    EmbeddingDailyLimitError,
    SharedEmbeddingRateLimiter,
    split_into_token_batches,
)
from app.ingestion.file_rules import is_skipped_dir


class TestSharedEmbeddingRateLimiter(unittest.TestCase):
    def test_counts_each_text_and_reserves_query_capacity(self):
        now = [1000.0]
        slept = []

        def fake_clock():
            return now[0]

        def fake_sleep(s):
            slept.append(s)
            now[0] += s

        limiter = SharedEmbeddingRateLimiter(
            rpm_limit=10,
            tpm_limit=10000,
            rpd_limit=10,
            reserve_rpm=2,
            reserve_tpm=500,
            reserve_rpd=2,
            clock=fake_clock,
            sleeper=fake_sleep,
        )

        # Background can consume up to 8 texts (10 - 2 reserved for chat queries).
        limiter.acquire(["a", "b", "c", "d", "e", "f", "g", "h"], priority="background")
        snap = limiter.snapshot()
        self.assertEqual(snap["rpm_used"], 8)
        self.assertEqual(snap["rpd_used"], 8)

        # Background trying to take a 9th text hits reserved daily budget.
        with self.assertRaises(EmbeddingDailyLimitError) as ctx:
            limiter.acquire(["i"], priority="background")
        self.assertTrue(ctx.exception.reset_at)

        # User chat query CAN still use the reserved capacity!
        waited = limiter.acquire(["question 1"], priority="query")
        self.assertEqual(waited, 0.0)
        self.assertEqual(limiter.snapshot()["rpd_used"], 9)

    def test_waits_with_cooldown_callback_when_tpm_exceeded(self):
        now = [2000.0]
        waits = []

        limiter = SharedEmbeddingRateLimiter(
            rpm_limit=100,
            tpm_limit=100,
            rpd_limit=1000,
            reserve_rpm=0,
            reserve_tpm=0,
            reserve_rpd=0,
            clock=lambda: now[0],
            sleeper=lambda s: now.__setitem__(0, now[0] + s),
        )
        # 280 chars ~= 80 tokens
        limiter.acquire(["x" * 280], priority="background")
        waited = limiter.acquire(
            ["y" * 140],  # ~= 40 tokens -> exceeds 100 TPM
            priority="background",
            on_wait=lambda secs, reason: waits.append((secs, reason)),
        )
        self.assertGreater(waited, 50.0)
        self.assertTrue(any(r == "rate_limit" and s > 0 for s, r in waits))

    def test_split_into_token_batches_preserves_order_and_respects_budget(self):
        texts = ["a" * 350, "b" * 350, "c" * 350, "d" * 3500]  # 100, 100, 100, 1000 est tokens
        groups = split_into_token_batches(texts, max_texts=10, max_tokens=250)
        self.assertEqual(groups, [[0, 1], [2], [3]])

        groups_cap = split_into_token_batches(["x"] * 5, max_texts=2, max_tokens=5000)
        self.assertEqual(groups_cap, [[0, 1], [2, 3], [4]])


class TestReusableConnectionAndJobs(unittest.TestCase):
    def test_reusable_connection_reconnects_on_operational_error(self):
        conn1 = MagicMock()
        conn1.closed = False
        conn2 = MagicMock()
        conn2.closed = False
        factory = MagicMock(side_effect=[conn1, conn2])

        calls = []

        def op(conn):
            calls.append(conn)
            if conn is conn1:
                raise psycopg.OperationalError("connection dropped")
            return "ok"

        with embeddings._ReusableConnection(factory) as db:
            self.assertEqual(db.run(op), "ok")

        self.assertEqual(factory.call_count, 2)
        self.assertEqual(calls, [conn1, conn2])
        conn1.close.assert_called()
        conn2.close.assert_called()

    def test_start_repo_embed_job_prevents_duplicate_jobs_for_same_repo(self):
        gate = threading.Event()
        entered = threading.Event()

        def fake_embed_repo_chunks(repo_id, force=False, stop_event=None):
            entered.set()
            gate.wait(timeout=3.0)
            return {}

        fake_conn = MagicMock()
        cur = MagicMock()
        cur.fetchone.return_value = (999, "parsing", 0, 10, 10, 0)
        fake_conn.__enter__.return_value = fake_conn
        fake_conn.cursor.return_value.__enter__.return_value = cur

        with (
            patch.object(embeddings, "get_connection", return_value=fake_conn),
            patch.object(embeddings, "update_repo_index_state"),
            patch.object(embeddings, "embed_repo_chunks", side_effect=fake_embed_repo_chunks),
        ):
            first = embeddings.start_repo_embed_job(999)
            self.assertTrue(first["started"])
            self.assertTrue(entered.wait(timeout=2.0))

            second = embeddings.start_repo_embed_job(999)
            self.assertFalse(second["started"])
            self.assertEqual(second["index_status"], "embedding")

            gate.set()
            # Wait for worker thread cleanup.
            for _ in range(50):
                if not embeddings.is_repo_embed_job_active(999):
                    break
                time.sleep(0.02)
            self.assertFalse(embeddings.is_repo_embed_job_active(999))

    def test_repo_status_includes_cooldown_seconds(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 5}),
            patch.object(
                main,
                "get_repo_status",
                return_value={
                    "repo_id": 5,
                    "index_status": "embedding",
                    "index_message": "Cooling down...",
                    "embed_done": 20,
                    "embed_total": 100,
                    "total_chunks": 100,
                    "total_embedded": 20,
                    "cooldown_seconds": 0,
                    "reset_at": None,
                },
            ),
            patch.object(
                main,
                "get_repo_live_meta",
                return_value={"job_active": True, "cooldown_seconds": 17, "reset_at": None},
            ),
        ):
            st = main.repo_status(5, user=user)
        self.assertEqual(st["index_status"], "cooling_down")
        self.assertEqual(st["cooldown_seconds"], 17)
        self.assertTrue(st["job_active"])

    def test_agents_dir_is_skipped(self):
        self.assertTrue(is_skipped_dir(".agents"))
        self.assertTrue(is_skipped_dir(".AGENTS"))

    def test_stop_repo_embed_job_signals_cancel_event_and_persists_stopped(self):
        ev = threading.Event()
        fake_conn = MagicMock()
        cur = MagicMock()
        cur.fetchone.return_value = (42, "embedding", "u1", 500, 120)
        fake_conn.__enter__.return_value = fake_conn
        fake_conn.cursor.return_value.__enter__.return_value = cur

        with embeddings._JOB_LOCK:
            embeddings._CANCEL_EVENTS[42] = ev
            embeddings._REPO_LIVE_META[42] = {"started_by": "u1"}
        try:
            with (
                patch.object(embeddings, "get_connection", return_value=fake_conn),
                patch.object(embeddings, "update_repo_index_state") as mock_update,
            ):
                res = embeddings.stop_repo_embed_job(42, requested_by_user_id="u1")
            self.assertTrue(ev.is_set())
            self.assertTrue(res["stopped"])
            self.assertEqual(res["index_status"], "stopped")
            self.assertEqual(res["embed_done"], 120)
            self.assertEqual(res["embed_total"], 500)
            mock_update.assert_called_once()
            self.assertEqual(mock_update.call_args.kwargs["status"], "stopped")
        finally:
            with embeddings._JOB_LOCK:
                embeddings._CANCEL_EVENTS.pop(42, None)
                embeddings._REPO_LIVE_META.pop(42, None)

    def test_limiter_acquire_cancels_immediately_on_stop_event(self):
        limiter = SharedEmbeddingRateLimiter(
            rpm_limit=10,
            tpm_limit=100,
            rpd_limit=100,
            reserve_rpm=0,
            reserve_tpm=0,
            reserve_rpd=0,
        )
        limiter.acquire(["x" * 350], priority="background")
        stop_ev = threading.Event()
        stop_ev.set()
        with self.assertRaises(EmbeddingCancelledError):
            limiter.acquire(["y" * 100], priority="background", stop_event=stop_ev)

    def test_ask_repo_returns_429_for_daily_embedding_limit(self):
        from fastapi import HTTPException
        from app.embedding_limiter import EmbeddingDailyLimitError

        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        payload = main.AskRequest(question="is there any instruction for setting phone in pocket")
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 5}),
            patch.object(main, "consume_question_quota", return_value=(True, 1)),
            patch.object(main, "list_chat_messages", return_value=[]),
            patch.object(main, "save_chat_message", return_value={"id": 1}) as mock_save,
            patch.object(
                main,
                "answer_question",
                side_effect=EmbeddingDailyLimitError(
                    "Daily embedding limit reached. Resets at 2026-12-30T08:00:00+00:00.",
                    reset_at="2026-12-30T08:00:00+00:00",
                ),
            ),
            patch.object(main, "_safe_refund_question_quota") as mock_refund,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.ask_repo(5, payload, user=user)
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertIn("Daily embedding limit reached", ctx.exception.detail)
        mock_refund.assert_called_once_with("u1", 1)
        self.assertTrue(mock_save.call_args.kwargs.get("is_error"))


if __name__ == "__main__":
    unittest.main()
