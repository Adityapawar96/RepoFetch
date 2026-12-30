"""Unit tests for Option B: Retry/Edit erases the previous paired assistant answer only after success."""

import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import main
from app.auth import AuthUser
from app.documents import router as doc_router


class TestReplacePreviousAnswer(unittest.TestCase):
    def test_strip_reply_after_removes_only_immediate_assistant_reply(self):
        history = [
            {"id": "10", "role": "user", "text": "Q1"},
            {"id": "11", "role": "assistant", "text": "Old A1"},
            {"id": "12", "role": "user", "text": "Q2"},
            {"id": "13", "role": "assistant", "text": "A2"},
        ]
        out = main._strip_reply_after(history, 10)
        self.assertEqual([m["id"] for m in out], ["10", "12", "13"])

        # Does not remove a following user message if there was no assistant reply.
        no_reply = [
            {"id": "10", "role": "user", "text": "Q1"},
            {"id": "12", "role": "user", "text": "Q2"},
        ]
        self.assertEqual([m["id"] for m in main._strip_reply_after(no_reply, 10)], ["10", "12"])

    def test_ask_repo_deletes_old_reply_only_after_generation_succeeds(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        payload = main.AskRequest(question="Updated Q1", replace_after_id=10)
        order = []

        def fake_answer(*_args, **_kwargs):
            order.append("answer")
            return {"answer": "New A1", "found": True, "model": "gemini-3.5-flash-lite", "citations": []}

        def fake_delete(uid, rid, after_id):
            order.append(("delete", uid, rid, after_id))
            return "11"

        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 7}),
            patch.object(main, "consume_question_quota", return_value=(True, 2)),
            patch.object(main, "list_chat_messages", return_value=[]),
            patch.object(main, "save_chat_message", side_effect=[{"id": "20"}, {"id": "21"}]),
            patch.object(main, "answer_question", side_effect=fake_answer),
            patch.object(main, "delete_assistant_reply_after", side_effect=fake_delete),
        ):
            res = main.ask_repo(7, payload, user=user)

        self.assertEqual(order, ["answer", ("delete", "u1", 7, 10)])
        self.assertEqual(res["replaced_message_id"], "11")
        self.assertEqual(res["questions_used_today"], 2)

    def test_ask_repo_does_not_delete_old_reply_when_generation_fails(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        payload = main.AskRequest(question="Updated Q1", replace_after_id=10)
        with (
            patch.object(main, "_require_user_repo", return_value={"repo_id": 7}),
            patch.object(main, "consume_question_quota", return_value=(True, 2)),
            patch.object(main, "list_chat_messages", return_value=[]),
            patch.object(main, "save_chat_message", return_value={"id": "20"}),
            patch.object(main, "answer_question", side_effect=RuntimeError("boom")),
            patch.object(main, "_safe_refund_question_quota"),
            patch.object(main, "delete_assistant_reply_after") as mock_del,
        ):
            with self.assertRaises(HTTPException):
                main.ask_repo(7, payload, user=user)
        mock_del.assert_not_called()

    def test_ask_documents_deletes_old_reply_only_after_generation_succeeds(self):
        user = AuthUser(user_id="u1", email="u1@example.com", name="U1")
        payload = doc_router.DocumentAskRequest(question="Retry doc Q", replace_after_id=50)
        with (
            patch.object(doc_router, "list_user_documents", return_value=[{"doc_id": 1, "status": "ready"}]),
            patch.object(doc_router, "consume_question_quota", return_value=(True, 2)),
            patch.object(doc_router, "list_document_chat_messages", return_value=[]),
            patch.object(doc_router, "save_document_chat_message", side_effect=[{"id": "60"}, {"id": "61"}]),
            patch.object(
                doc_router,
                "answer_document_question",
                return_value={"answer": "New doc A", "found": True, "model": "gemini-3.5-flash-lite", "citations": []},
            ),
            patch.object(doc_router, "delete_document_assistant_reply_after", return_value="51") as mock_del,
        ):
            res = doc_router.ask_documents(payload, user=user)
        mock_del.assert_called_once_with("u1", 50)
        self.assertEqual(res["replaced_message_id"], "51")


if __name__ == "__main__":
    unittest.main()
