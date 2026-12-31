"""Unit tests for SSE word-by-word streaming and server-side citation verification."""

import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main, rag
from app.auth import AuthUser, get_current_user
from app.documents import rag as doc_rag
from app.documents import router as doc_router
from app.prompt_safety import (
    extract_verified_code_citations,
    extract_verified_doc_citations,
    strip_unverified_code_citations,
    strip_unverified_doc_citations,
)


class TestStreamingHelpers(unittest.TestCase):
    def test_follow_up_marker_holdback_handles_split_chunks(self):
        chunks = [
            "Auth lives in `auth.py` [backend/app/auth.py:10-20].\n",
            "[[FOL",
            "LOW_UPS]]\n",
            "- How are keys cached?\n",
            "- Where are tokens decoded?\n",
        ]
        sample_chunk = {
            "id": 42,
            "file_path": "backend/app/auth.py",
            "language": "python",
            "symbol_name": "verify",
            "chunk_type": "function",
            "start_line": 10,
            "end_line": 20,
            "content": "def verify(): pass",
            "score": 0.91,
            "vector_score": 0.91,
        }
        with (
            patch.object(rag, "hybrid_search", return_value=[sample_chunk]),
            patch.object(rag, "rerank_chunks", return_value=[sample_chunk]),
            patch.object(rag, "get_gemini_client"),
            patch.object(rag, "_stream_markdown_with_retry", return_value=iter(chunks)),
        ):
            events = list(rag.stream_answer_question(1, "How does auth work?"))

        deltas = "".join(e["text"] for e in events if e["event"] == "delta")
        self.assertIn("Auth lives in `auth.py`", deltas)
        self.assertNotIn("[[FOLLOW_UPS]]", deltas)
        self.assertNotIn("[[FOL", deltas)

        result = next(e["data"] for e in events if e["event"] == "result")
        self.assertTrue(result["found"])
        self.assertEqual([c["chunk_id"] for c in result["citations"]], [42])
        self.assertEqual(
            result["follow_ups"],
            ["How are keys cached?", "Where are tokens decoded?"],
        )

    def test_stream_strips_fabricated_code_citations(self):
        retrieved = [
            {
                "id": 7,
                "file_path": "src/real.py",
                "language": "python",
                "symbol_name": "real",
                "chunk_type": "function",
                "start_line": 1,
                "end_line": 10,
                "content": "def real(): pass",
                "score": 0.88,
                "vector_score": 0.88,
            }
        ]
        answer = "Real fact [src/real.py:1-5] and fake [src/fake.py:99-120]."
        verified = extract_verified_code_citations(answer, retrieved)
        self.assertEqual([c["chunk_id"] for c in verified], [7])
        cleaned = strip_unverified_code_citations(answer, verified)
        self.assertIn("[src/real.py:1-5]", cleaned)
        self.assertNotIn("fake.py", cleaned)

    def test_stream_below_score_skips_llm(self):
        weak_chunk = {
            "id": 1,
            "file_path": "a.py",
            "symbol_name": "a",
            "chunk_type": "function",
            "start_line": 1,
            "end_line": 2,
            "content": "x = 1",
            "score": 0.1,
            "vector_score": 0.1,
        }
        with (
            patch.object(rag, "hybrid_search", return_value=[weak_chunk]),
            patch.object(rag, "rerank_chunks") as mock_rerank,
            patch.object(rag, "_stream_markdown_with_retry") as mock_stream,
        ):
            events = list(rag.stream_answer_question(1, "Unrelated question"))

        mock_rerank.assert_not_called()
        mock_stream.assert_not_called()
        result = next(e["data"] for e in events if e["event"] == "result")
        self.assertFalse(result["found"])
        self.assertEqual(result["answer"], rag.IDK_ANSWER)

    def test_doc_stream_handles_split_not_found_marker_and_verifies_pages(self):
        doc_chunk = {
            "id": 99,
            "doc_id": 5,
            "filename": "Report.pdf",
            "page_number": 3,
            "section_heading": "Budget",
            "chunk_type": "text",
            "content": "Budget is 100.",
            "score": 0.85,
            "vector_score": 0.85,
        }
        with (
            patch.object(doc_rag, "doc_hybrid_search", return_value=[doc_chunk]),
            patch.object(doc_rag, "doc_rerank_chunks", return_value=[doc_chunk]),
            patch.object(doc_rag, "get_gemini_client"),
            patch.object(
                doc_rag,
                "_stream_doc_markdown_with_retry",
                return_value=iter(["[[NOT_", "FOUND]] ", "Not in the document."]),
            ),
        ):
            events = list(doc_rag.stream_answer_document_question("u1", [5], "What is revenue?"))

        deltas = "".join(e["text"] for e in events if e["event"] == "delta")
        self.assertNotIn("[[NOT_FOUND]]", deltas)
        self.assertIn("Not in the document.", deltas)
        result = next(e["data"] for e in events if e["event"] == "result")
        self.assertFalse(result["found"])
        self.assertEqual(result["citations"], [])

        # Citation verification keeps only retrieved pages.
        txt = "Budget is 100 [Report.pdf, p. 3] and fake [Report.pdf, p. 99]."
        vc = extract_verified_doc_citations(txt, [doc_chunk])
        self.assertEqual([c["page_number"] for c in vc], [3])
        cleaned = strip_unverified_doc_citations(txt, vc)
        self.assertIn("[Report.pdf, p. 3]", cleaned)
        self.assertNotIn("p. 99", cleaned)

    def test_doc_citations_all_types_double_spaces_and_semicolon_groups(self):
        from app.documents.validation import sanitize_filename

        self.assertEqual(
            sanitize_filename("Chapter 2 Intero Chat  GPT.pdf"),
            "Chapter 2 Intero Chat GPT.pdf",
        )
        chunks = [
            {"id": 1, "doc_id": 10, "filename": "Chapter 2 Intero Chat  GPT.pdf", "page_number": 17, "section_heading": "", "chunk_type": "text", "score": 0.9},
            {"id": 2, "doc_id": 11, "filename": "Notes (Final).docx", "page_number": 2, "section_heading": "", "chunk_type": "text", "score": 0.85},
            {"id": 3, "doc_id": 12, "filename": "Scan_1.png", "page_number": 1, "section_heading": "", "chunk_type": "ocr", "score": 0.8},
            {"id": 4, "doc_id": 13, "filename": "IMG_2026.jpg", "page_number": 1, "section_heading": "", "chunk_type": "ocr", "score": 0.78},
            {"id": 5, "doc_id": 14, "filename": "Readme.txt", "page_number": 3, "section_heading": "", "chunk_type": "text", "score": 0.75},
        ]
        answer = (
            "PDF [Chapter 2 Intero Chat GPT.pdf, p. 17], "
            "DOCX [Notes (Final).docx, p. 2], "
            "combo [Scan_1.png, p. 1; IMG_2026.jpg, p. 1; Fake.pdf, p. 9], "
            "TXT [Readme.txt, page 3], and [unclear]."
        )
        verified = extract_verified_doc_citations(answer, chunks)
        self.assertEqual([c["chunk_id"] for c in verified], [1, 2, 3, 4, 5])
        self.assertEqual(verified[0]["filename"], "Chapter 2 Intero Chat  GPT.pdf")

        cleaned = strip_unverified_doc_citations(answer, verified)
        self.assertIn("[Chapter 2 Intero Chat GPT.pdf, p. 17]", cleaned)
        self.assertIn("[Notes (Final).docx, p. 2]", cleaned)
        self.assertIn("[Scan_1.png, p. 1]", cleaned)
        self.assertIn("[IMG_2026.jpg, p. 1]", cleaned)
        self.assertIn("[Readme.txt, page 3]", cleaned)
        self.assertIn("[unclear]", cleaned)
        self.assertNotIn("Fake.pdf", cleaned)

    def test_summary_citations_keep_all_cited_docs_past_page_30(self):
        # 1 + 33 + 26 = 60 pages (mirrors Resume + Chapter 2 + 1. Introduction.pdf)
        all_pages = [
            {"chunk_id": None, "doc_id": 23, "filename": "Resume12.26.pdf", "page_number": 1, "section_heading": "Page 1", "chunk_type": "text", "score": 1.0}
        ]
        for p in range(1, 34):
            all_pages.append({"chunk_id": None, "doc_id": 20, "filename": "Chapter 2 Intero Chat  GPT.pdf", "page_number": p, "section_heading": f"Page {p}", "chunk_type": "text", "score": 1.0})
        for p in range(1, 27):
            all_pages.append({"chunk_id": None, "doc_id": 18, "filename": "1. Introduction.pdf", "page_number": p, "section_heading": f"Page {p}", "chunk_type": "text", "score": 1.0})

        summary_text = (
            "Resume [Resume12.26.pdf, p. 1]. "
            "Ch2 [Chapter 2 Intero Chat GPT.pdf, p. 33]. "
            "Intro [1. Introduction.pdf, pp. 10–11] [1. Introduction.pdf, p. 16]."
        )
        cited = extract_verified_doc_citations(summary_text, all_pages)
        pairs = [(c["doc_id"], c["page_number"]) for c in cited]
        self.assertEqual(pairs, [(23, 1), (20, 33), (18, 10), (18, 11), (18, 16)])
        cleaned = strip_unverified_doc_citations(summary_text, cited)
        self.assertIn("[1. Introduction.pdf, p. 16]", cleaned)
        self.assertIn("[Chapter 2 Intero Chat GPT.pdf, p. 33]", cleaned)

    def test_sse_endpoints_bypass_gzip_and_emit_expected_events(self):
        fake_user = AuthUser(user_id="user-1", email="u1@example.com", name="U1")
        app = main.create_app()
        app.dependency_overrides[get_current_user] = lambda: fake_user

        def fake_repo_stream(*_args, **_kwargs):
            yield {"event": "status", "stage": "searching"}
            yield {"event": "delta", "text": "Hello "}
            yield {"event": "delta", "text": "world."}
            yield {
                "event": "result",
                "data": {
                    "repo_id": 7,
                    "question": "Hi",
                    "model": "gemini-3.5-flash-lite",
                    "retrieval_mode": "hybrid_rerank",
                    "found": True,
                    "answer": "Hello world.",
                    "citations": [],
                    "follow_ups": ["Next?"],
                    "retrieved_count": 1,
                },
            }

        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 7}),
            patch.object(main, "consume_question_quota", return_value=(True, 1)),
            patch.object(main, "list_chat_messages", return_value=[]),
            patch.object(main, "save_chat_message", return_value={"id": "m1", "role": "assistant", "text": "Hello world."}),
            patch.object(main, "stream_answer_question", side_effect=fake_repo_stream),
        ):
            client = TestClient(app)
            resp = client.post(
                "/repos/7/ask/stream",
                json={"question": "Hi"},
                headers={"Accept-Encoding": "gzip"},
            )

        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.headers["content-type"].startswith("text/event-stream"))
        self.assertNotEqual(resp.headers.get("content-encoding"), "gzip")
        self.assertEqual(resp.headers.get("x-accel-buffering"), "no")
        self.assertIn("event: delta", resp.text)
        self.assertIn("event: final", resp.text)

        # Parse final payload cleanly.
        frames = [f.strip() for f in resp.text.split("\n\n") if f.strip()]
        final_frame = next(f for f in frames if f.startswith("event: final"))
        data_line = next(line for line in final_frame.splitlines() if line.startswith("data:"))
        payload = json.loads(data_line[5:].strip())
        self.assertEqual(payload["answer"], "Hello world.")
        self.assertEqual(payload["follow_ups"], ["Next?"])

        # Document SSE endpoint check
        def fake_doc_stream(*_args, **_kwargs):
            yield {"event": "status", "stage": "searching"}
            yield {"event": "delta", "text": "Doc answer."}
            yield {
                "event": "result",
                "data": {
                    "found": True,
                    "answer": "Doc answer.",
                    "citations": [],
                    "model": "gemini-3.5-flash-lite",
                    "retrieval_mode": "hybrid_rerank",
                    "retrieved_count": 1,
                },
            }

        with (
            patch.object(doc_router, "list_user_documents", return_value=[{"doc_id": 5, "status": "ready"}]),
            patch.object(doc_router, "consume_question_quota", return_value=(True, 1)),
            patch.object(doc_router, "list_document_chat_messages", return_value=[]),
            patch.object(doc_router, "save_document_chat_message", return_value={"id": "d1", "role": "assistant", "text": "Doc answer."}),
            patch.object(doc_router, "stream_answer_document_question", side_effect=fake_doc_stream),
        ):
            dresp = client.post(
                "/documents/ask/stream",
                json={"question": "Summary?"},
                headers={"Accept-Encoding": "gzip"},
            )

        self.assertEqual(dresp.status_code, 200)
        self.assertTrue(dresp.headers["content-type"].startswith("text/event-stream"))
        self.assertNotEqual(dresp.headers.get("content-encoding"), "gzip")
        self.assertIn("event: delta", dresp.text)
        self.assertIn("event: final", dresp.text)


if __name__ == "__main__":
    unittest.main()
