"""Tests for Fix 6: list_chat_messages returns newest rows ordered oldest-to-newest."""

import unittest
from contextlib import nullcontext
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from app import schema


class TestListChatMessagesNewest(unittest.TestCase):
    def test_query_selects_newest_in_subquery_then_orders_asc(self):
        now = datetime.now(timezone.utc)
        mock_cur = MagicMock()
        mock_cur.fetchall.return_value = [
            (201, "user", "msg 201", None, None, None, False, now),
            (202, "assistant", "msg 202", True, "m", "[]", False, now),
        ]
        mock_conn = MagicMock()
        mock_conn.cursor.return_value = nullcontext(mock_cur)

        with patch.object(schema, "get_user_connection", return_value=nullcontext(mock_conn)):
            rows = schema.list_chat_messages("user-1", 15, limit=2)

        sql = " ".join(mock_cur.execute.call_args.args[0].split()).upper()
        self.assertIn("FROM ( SELECT", sql)
        self.assertIn("ORDER BY ID DESC LIMIT %S", sql)
        self.assertTrue(sql.endswith("ORDER BY ID ASC;"))
        self.assertEqual([r["id"] for r in rows], ["201", "202"])


if __name__ == "__main__":
    unittest.main()
