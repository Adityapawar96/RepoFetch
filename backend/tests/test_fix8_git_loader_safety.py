"""Tests for Fix 8: per-repo clone locking, size/file limits, and GIT_TERMINAL_PROMPT=0."""

import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from app.ingestion import git_loader


class TestGitLoaderSafety(unittest.TestCase):
    def test_per_repo_lock_serializes_same_repo_case_insensitive(self):
        lock_a = git_loader._get_repo_lock("Owner__Repo")
        lock_b = git_loader._get_repo_lock("owner__repo")
        lock_c = git_loader._get_repo_lock("other__repo")
        self.assertIs(lock_a, lock_b)
        self.assertIsNot(lock_a, lock_c)

    def test_concurrent_clones_of_same_repo_do_not_overlap(self):
        events = []
        events_lock = threading.Lock()

        def fake_popen(cmd, **_kwargs):
            dest = Path(cmd[-1])
            dest.mkdir(parents=True, exist_ok=True)
            (dest / "app.py").write_text("x = 1\n", encoding="utf-8")
            with events_lock:
                events.append("enter")
            time.sleep(0.05)
            with events_lock:
                events.append("exit")
            return SimpleNamespace(
                returncode=0,
                poll=lambda: 0,
                kill=lambda: None,
                communicate=lambda: ("", ""),
            )

        def fake_run(_cmd, **_kwargs):
            return SimpleNamespace(returncode=0, stdout="deadbeef\n", stderr="")

        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(git_loader, "REPOS_DIR", Path(tmp)),
                patch.object(git_loader, "_check_github_repo_size_preflight"),
                patch.object(git_loader.subprocess, "Popen", side_effect=fake_popen),
                patch.object(git_loader.subprocess, "run", side_effect=fake_run),
            ):
                t1 = threading.Thread(target=git_loader.clone_repository, args=("https://github.com/a/b",))
                t2 = threading.Thread(target=git_loader.clone_repository, args=("https://github.com/a/b",))
                t1.start()
                t2.start()
                t1.join()
                t2.join()

        self.assertEqual(events, ["enter", "exit", "enter", "exit"])

    def test_git_terminal_prompt_disabled(self):
        captured_envs = []

        def fake_popen(cmd, **kwargs):
            captured_envs.append(kwargs.get("env") or {})
            dest = Path(cmd[-1])
            dest.mkdir(parents=True, exist_ok=True)
            (dest / "main.py").write_text("print('hi')\n", encoding="utf-8")
            return SimpleNamespace(
                returncode=0,
                poll=lambda: 0,
                kill=lambda: None,
                communicate=lambda: ("", ""),
            )

        def fake_run(_cmd, **kwargs):
            captured_envs.append(kwargs.get("env") or {})
            return SimpleNamespace(returncode=0, stdout="cafebabe\n", stderr="")

        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(git_loader, "REPOS_DIR", Path(tmp)),
                patch.object(git_loader, "_check_github_repo_size_preflight"),
                patch.object(git_loader.subprocess, "Popen", side_effect=fake_popen),
                patch.object(git_loader.subprocess, "run", side_effect=fake_run),
            ):
                git_loader.clone_repository("https://github.com/octocat/hello")

        self.assertGreaterEqual(len(captured_envs), 2)
        for env in captured_envs:
            self.assertEqual(env.get("GIT_TERMINAL_PROMPT"), "0")

    def test_rejects_repo_exceeding_file_count_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for i in range(4):
                (root / f"f{i}.py").write_text("pass\n", encoding="utf-8")
            with self.assertRaises(ValueError) as ctx:
                git_loader._enforce_repo_limits(root, max_bytes=10_000_000, max_files=3)
            self.assertIn("file limit", str(ctx.exception))

    def test_rejects_repo_exceeding_size_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "big.txt").write_bytes(b"a" * 2048)
            with self.assertRaises(ValueError) as ctx:
                git_loader._enforce_repo_limits(root, max_bytes=1024, max_files=100)
            self.assertIn("size limit", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
