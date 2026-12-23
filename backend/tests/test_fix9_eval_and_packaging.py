"""Tests for Fix 9: held-out evaluation dataset, pinned Python deps, and committed lockfile."""

import json
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestEvalAndPackaging(unittest.TestCase):
    def test_drishti_questions_has_at_least_20_answerable_questions(self):
        qpath = REPO_ROOT / "backend" / "eval" / "drishti_questions.json"
        self.assertTrue(qpath.is_file())
        data = json.loads(qpath.read_text(encoding="utf-8"))
        self.assertIsInstance(data, list)
        answerable = [
            item
            for item in data
            if item.get("question", "").strip()
            and item.get("expected_file", "").strip()
            and item.get("expected_file", "").strip().upper() != "NONE"
        ]
        self.assertGreaterEqual(len(answerable), 20)

    def test_requirements_txt_pins_exact_versions(self):
        req_path = REPO_ROOT / "backend" / "requirements.txt"
        lines = [
            line.strip()
            for line in req_path.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        self.assertGreater(len(lines), 0)
        for line in lines:
            self.assertIn("==", line, f"Unpinned dependency: {line}")
            self.assertNotIn(">=", line, f"Lower-bounded dependency should be pinned: {line}")

    def test_package_lock_is_tracked_not_ignored(self):
        gitignore = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
        ignored_lines = {line.strip() for line in gitignore.splitlines()}
        self.assertNotIn("package-lock.json", ignored_lines)
        self.assertTrue((REPO_ROOT / "frontend" / "package-lock.json").is_file())


if __name__ == "__main__":
    unittest.main()
