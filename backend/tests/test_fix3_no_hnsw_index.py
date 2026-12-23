"""Tests for Fix 3: HNSW index is removed so vector search uses exact per-repo scan."""

import unittest

from app.schema import SCHEMA_SQL


class TestNoHnswIndex(unittest.TestCase):
    def test_schema_does_not_create_hnsw_index(self):
        lower = SCHEMA_SQL.lower()
        self.assertNotIn("create index if not exists idx_code_chunks_embedding_hnsw", lower)
        self.assertNotIn("using hnsw", lower)
        self.assertIn("drop index if exists idx_code_chunks_embedding_hnsw", lower)


if __name__ == "__main__":
    unittest.main()
