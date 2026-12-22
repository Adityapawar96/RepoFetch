"""Walks a cloned repo and returns only safe, allowed source files (.js, .jsx)."""

import os
from pathlib import Path

# Phase 2 keeps scope focused on JavaScript & JSX.
# Additional extensions (.ts, .tsx, .kt, .java, .cs, .py) can be added here alongside parser.py.
ALLOWED_EXTENSIONS = {".js", ".jsx"}

# Folders we always skip (dependencies, builds, VCS, IDE, caches).
SKIP_DIRS = {
    ".git",
    "node_modules",
    "dist",
    "build",
    "out",
    ".next",
    ".nuxt",
    ".vite",
    "coverage",
    "__pycache__",
    "venv",
    ".venv",
    "bin",
    "obj",
    ".gradle",
    "vendor",
    "vendors",
    "bower_components",
    "third_party",
}

SKIP_FILENAMES = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "uv.lock",
}

# Real source files are rarely >120 KB; larger .js files are usually vendored libraries or bundles.
MAX_FILE_BYTES = 120_000


def _should_skip_file(filename: str) -> bool:
    lower = filename.lower()
    if lower in SKIP_FILENAMES:
        return True
    if lower.startswith(".env"):
        return True
    if lower.endswith(".min.js") or lower.endswith(".bundle.js"):
        return True
    return False


def collect_source_files(repo_root: Path) -> list[tuple[str, Path]]:
    """Return sorted (relative_posix_path, absolute_path) tuples for allowed files."""
    resolved_root = repo_root.resolve()
    files: list[tuple[str, Path]] = []

    for dirpath, dirnames, filenames in os.walk(resolved_root, followlinks=False):
        # Prune skipped directories in-place so os.walk doesn't even descend into node_modules.
        dirnames[:] = sorted(
            d for d in dirnames if d not in SKIP_DIRS and not (Path(dirpath) / d).is_symlink()
        )

        for filename in sorted(filenames):
            if _should_skip_file(filename):
                continue

            full_path = Path(dirpath) / filename
            if full_path.suffix.lower() not in ALLOWED_EXTENSIONS:
                continue

            # Extra safety: never follow symlinks or read outside the cloned repo directory.
            if full_path.is_symlink():
                continue
            resolved_file = full_path.resolve()
            if not resolved_file.is_relative_to(resolved_root):
                continue

            try:
                if resolved_file.stat().st_size > MAX_FILE_BYTES:
                    continue
            except OSError:
                continue

            rel_path = resolved_file.relative_to(resolved_root).as_posix()
            files.append((rel_path, resolved_file))

    return files
