"""Tests for Fix 1: top-level uncovered code is indexed."""

import tempfile
import unittest
from pathlib import Path

from app.ingestion.parser import parse_file_to_chunks


class TestUncoveredTopLevelCode(unittest.TestCase):
    def _parse_temp(self, filename: str, content: str, language: str | None = None) -> list[dict]:
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / filename
            p.write_text(content, encoding="utf-8")
            return parse_file_to_chunks(filename, p, language=language)

    def test_js_route_setup_and_schema_fields_are_indexed(self):
        code = (
            'import express from "express";\n'
            'const ROUTE_PREFIX = "/api/orders";\n'
            'const router = express.Router();\n'
            "\n"
            "function getOrders(req, res) {\n"
            "  return res.json([]);\n"
            "}\n"
            "\n"
            'router.get("/mine", getOrders);\n'
            "export default router;\n"
        )
        chunks = self._parse_temp("orderRoutes.js", code, "javascript")
        joined = "\n".join(c["content"] for c in chunks)
        self.assertTrue(any(c["symbol_name"] == "getOrders" for c in chunks))
        self.assertIn('ROUTE_PREFIX = "/api/orders"', joined)
        self.assertIn('router.get("/mine", getOrders)', joined)
        # Every non-blank line must be covered by at least one chunk.
        covered = set()
        for c in chunks:
            covered.update(range(c["start_line"], c["end_line"] + 1))
        for idx, line in enumerate(code.splitlines(), start=1):
            if line.strip():
                self.assertIn(idx, covered, f"Line {idx} was dropped: {line!r}")

    def test_python_module_constants_and_blank_lines(self):
        code = (
            "DEFAULT_TIMEOUT = 30\n"
            "API_BASE = 'https://example.com'\n"
            "\n"
            "\n"
            "def fetch_data():\n"
            "    return DEFAULT_TIMEOUT\n"
            "\n"
            "\n"
            "REGISTRY = {'default': fetch_data}\n"
        )
        chunks = self._parse_temp("client.py", code, "python")
        self.assertTrue(any(c["symbol_name"] == "fetch_data" for c in chunks))
        joined = "\n".join(c["content"] for c in chunks)
        self.assertIn("DEFAULT_TIMEOUT = 30", joined)
        self.assertIn("REGISTRY = {'default': fetch_data}", joined)
        # Ensure pure blank gap chunks were not emitted.
        for c in chunks:
            self.assertTrue(c["content"].strip())


if __name__ == "__main__":
    unittest.main()
