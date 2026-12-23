"""Orchestrates repository ingestion: clone -> scan rules -> parse -> incremental save."""

from __future__ import annotations

from collections.abc import Callable

from app.ingestion.file_filter import scan_repository
from app.ingestion.git_loader import clone_repository
from app.ingestion.parser import parse_file_to_chunks
from app.schema import init_schema, save_repo_chunks, update_repo_index_state


def ingest_repository(
    url: str,
    *,
    repo_id_hint: int | None = None,
    on_progress: Callable[[str, str], None] | None = None,
) -> dict:
    """Ingest a public GitHub repo (any language) into PostgreSQL without losing unchanged embeddings."""
    init_schema()

    if repo_id_hint is not None:
        update_repo_index_state(
            repo_id_hint,
            status="cloning",
            message="Cloning repository from GitHub...",
        )
    if on_progress:
        on_progress("cloning", "Cloning repository from GitHub...")

    repo = clone_repository(url)

    if repo_id_hint is not None:
        update_repo_index_state(
            repo_id_hint,
            status="parsing",
            message="Scanning files and parsing code with Tree-sitter...",
        )
    if on_progress:
        on_progress("parsing", "Scanning files and parsing code with Tree-sitter...")

    scan = scan_repository(repo.local_path)

    all_chunks: list[dict] = []
    for source_file in scan.files:
        all_chunks.extend(
            parse_file_to_chunks(source_file.rel_path, source_file.abs_path, source_file.language)
        )

    result = save_repo_chunks(
        url=repo.canonical_url,
        owner=repo.owner,
        name=repo.name,
        commit_sha=repo.commit_sha,
        file_count=len(scan.files),
        chunks=all_chunks,
        languages=scan.languages,
        skipped_count=scan.skipped_count,
        skipped_summary=scan.skipped_summary,
        skipped_files=scan.skipped_files,
    )

    update_repo_index_state(
        result["repo_id"],
        status="embedding" if result["chunks_needing_embed"] > 0 else "ready",
        message=(
            f"Parsed {len(scan.files)} files ({result['chunks_reused']} unchanged chunks reused, "
            f"{result['chunks_needing_embed']} to embed)."
        ),
        embed_done=result["chunks_reused"],
        embed_total=result["chunks_saved"],
    )

    return result
