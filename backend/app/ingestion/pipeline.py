"""Orchestrates Phase 2 ingestion: clone -> filter -> parse -> save to Neon."""

from app.ingestion.file_filter import collect_source_files
from app.ingestion.git_loader import clone_repository
from app.ingestion.parser import parse_file_to_chunks
from app.schema import init_schema, save_repo_chunks


def ingest_repository(url: str) -> dict:
    """Ingest a public GitHub repo's .js/.jsx files into PostgreSQL."""
    # Safe to call repeatedly (uses IF NOT EXISTS).
    init_schema()

    repo = clone_repository(url)
    source_files = collect_source_files(repo.local_path)

    all_chunks: list[dict] = []
    for rel_path, abs_path in source_files:
        all_chunks.extend(parse_file_to_chunks(rel_path, abs_path))

    return save_repo_chunks(
        url=repo.canonical_url,
        owner=repo.owner,
        name=repo.name,
        commit_sha=repo.commit_sha,
        file_count=len(source_files),
        chunks=all_chunks,
    )
