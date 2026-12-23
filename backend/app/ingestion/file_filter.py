"""Walks a cloned repo using rules from file_rules.py and tracks skip reasons."""

from __future__ import annotations

import os
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from app.ingestion.file_rules import (
    SourceFile,
    classify_skip_reason,
    detect_language,
    get_max_file_bytes,
    inspect_file_content_skip,
    is_skipped_dir,
)

MAX_SKIPPED_SAMPLE = 200
# Notebooks can carry big cell outputs/images we discard; allow a higher raw cap before parsing cells.
NOTEBOOK_RAW_CAP_MULTIPLIER = 8
NOTEBOOK_MAX_RAW_BYTES = 2 * 1024 * 1024


@dataclass
class RepoScanResult:
    files: list[SourceFile]
    languages: dict[str, int]
    skipped_count: int
    skipped_summary: dict[str, int]
    skipped_files: list[dict[str, str]]


def scan_repository(repo_root: Path) -> RepoScanResult:
    """Scan a cloned repo and return allowed files plus skip statistics and reasons."""
    resolved_root = repo_root.resolve()
    max_file_bytes = get_max_file_bytes()
    notebook_max_bytes = min(NOTEBOOK_MAX_RAW_BYTES, max_file_bytes * NOTEBOOK_RAW_CAP_MULTIPLIER)

    files: list[SourceFile] = []
    language_counts: Counter[str] = Counter()
    skipped_counts: Counter[str] = Counter()
    skipped_samples: list[dict[str, str]] = []

    def record_skip(rel_path: str, reason: str) -> None:
        skipped_counts[reason] += 1
        if len(skipped_samples) < MAX_SKIPPED_SAMPLE:
            skipped_samples.append({"path": rel_path, "reason": reason})

    for dirpath, dirnames, filenames in os.walk(resolved_root, followlinks=False):
        current_dir = Path(dirpath)

        kept_dirs: list[str] = []
        for dirname in sorted(dirnames):
            dir_path = current_dir / dirname
            rel_dir = dir_path.relative_to(resolved_root).as_posix() + "/"
            if dir_path.is_symlink():
                record_skip(rel_dir, "symlink")
                continue
            if is_skipped_dir(dirname):
                record_skip(rel_dir, "skipped_dir")
                continue
            kept_dirs.append(dirname)
        dirnames[:] = kept_dirs

        for filename in sorted(filenames):
            full_path = current_dir / filename
            rel_path = full_path.relative_to(resolved_root).as_posix()

            # Extra safety: never follow symlinks or read outside the cloned repo directory.
            if full_path.is_symlink():
                record_skip(rel_path, "symlink")
                continue

            resolved_file = full_path.resolve()
            if not resolved_file.is_relative_to(resolved_root):
                record_skip(rel_path, "outside_repo")
                continue

            skip_reason = classify_skip_reason(filename)
            if skip_reason is not None:
                record_skip(rel_path, skip_reason)
                continue

            language = detect_language(filename)
            if language is None:
                record_skip(rel_path, "unsupported_extension")
                continue

            try:
                size_bytes = resolved_file.stat().st_size
            except OSError:
                record_skip(rel_path, "unreadable")
                continue

            limit = notebook_max_bytes if language == "jupyter" else max_file_bytes
            if size_bytes > limit:
                record_skip(rel_path, "too_large")
                continue

            content_skip = inspect_file_content_skip(resolved_file, language)
            if content_skip is not None:
                record_skip(rel_path, content_skip)
                continue

            files.append(
                SourceFile(
                    rel_path=rel_path,
                    abs_path=resolved_file,
                    language=language,
                    size_bytes=size_bytes,
                )
            )
            language_counts[language] += 1

    # Sort languages by descending file count for clean UI display.
    sorted_languages = dict(sorted(language_counts.items(), key=lambda kv: (-kv[1], kv[0])))
    sorted_skips = dict(sorted(skipped_counts.items(), key=lambda kv: (-kv[1], kv[0])))

    return RepoScanResult(
        files=files,
        languages=sorted_languages,
        skipped_count=sum(skipped_counts.values()),
        skipped_summary=sorted_skips,
        skipped_files=skipped_samples,
    )


def collect_source_files(repo_root: Path) -> list[tuple[str, Path]]:
    """Backwards-compatible helper returning sorted (rel_path, abs_path) tuples."""
    scan = scan_repository(repo_root)
    return [(f.rel_path, f.abs_path) for f in scan.files]
