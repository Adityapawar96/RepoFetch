"""Read-only dry-run audit for L-1 (mixed-case URL/folder duplicates) and L-3 (orphan repos).

Never deletes, renames, or modifies any database row or disk directory.
Usage (from e:\\RepoFetch\\backend):
    python scripts/audit_repo_hygiene.py            # inspect local repos/ folder only
    python scripts/audit_repo_hygiene.py --check-db # also inspect DB duplicates & orphans (read-only)
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import REPO_ROOT  # noqa: E402

REPOS_DIR = REPO_ROOT / "repos"


def inspect_local_repos(repos_dir: Path = REPOS_DIR) -> dict:
    """Report mixed-case folders and case-insensitive collisions on disk without touching anything."""
    if not repos_dir.exists():
        return {"exists": False, "folders": [], "mixed_case": [], "collisions": {}}
    folders = sorted(p.name for p in repos_dir.iterdir() if p.is_dir())
    mixed_case = [name for name in folders if name != name.lower()]
    by_lower: dict[str, list[str]] = {}
    for name in folders:
        by_lower.setdefault(name.lower(), []).append(name)
    collisions = {k: v for k, v in by_lower.items() if len(v) > 1}
    return {
        "exists": True,
        "folders": folders,
        "mixed_case": mixed_case,
        "collisions": collisions,
    }


def inspect_db_repos() -> dict:
    """Read-only check for duplicate LOWER(url) rows (L-1) and 0-user orphan repos (L-3)."""
    from app.db import get_connection

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT LOWER(url), ARRAY_AGG(id ORDER BY id), ARRAY_AGG(url ORDER BY id)
                FROM repos
                GROUP BY LOWER(url)
                HAVING COUNT(*) > 1;
                """
            )
            duplicates = [
                {"normalized_url": r[0], "repo_ids": r[1], "urls": r[2]}
                for r in cur.fetchall()
            ]
            cur.execute(
                """
                SELECT r.id, r.url, r.owner, r.name, r.chunk_count
                FROM repos r
                LEFT JOIN user_repos ur ON ur.repo_id = r.id
                WHERE ur.repo_id IS NULL
                ORDER BY r.id;
                """
            )
            orphans = [
                {"repo_id": r[0], "url": r[1], "owner": r[2], "name": r[3], "chunk_count": r[4]}
                for r in cur.fetchall()
            ]
            cur.execute("SELECT id, owner, name FROM repos;")
            linked_keys = {f"{r[1].lower()}__{r[2].lower()}" for r in cur.fetchall()}
    return {"duplicates": duplicates, "orphans": orphans, "linked_keys": sorted(linked_keys)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Dry-run audit for L-1 and L-3 repo hygiene.")
    parser.add_argument("--check-db", action="store_true", help="Also run read-only DB queries.")
    args = parser.parse_args()

    local = inspect_local_repos()
    print(f"[DRY RUN] Local repos dir: {REPOS_DIR} (exists={local['exists']})")
    print(f"  Folders ({len(local['folders'])}): {local['folders']}")
    print(f"  Mixed-case folders to rename after approval ({len(local['mixed_case'])}): {local['mixed_case']}")
    print(f"  Case collisions ({len(local['collisions'])}): {local['collisions']}")

    if args.check_db:
        db_info = inspect_db_repos()
        print(f"  DB duplicate LOWER(url) groups ({len(db_info['duplicates'])}): {db_info['duplicates']}")
        print(f"  DB orphan repos (0 users) ({len(db_info['orphans'])}): {db_info['orphans']}")
        linked = set(db_info["linked_keys"])
        orphan_dirs = [d for d in local["folders"] if d.lower() not in linked]
        print(f"  Disk folders not in DB ({len(orphan_dirs)}): {orphan_dirs}")
    else:
        print("  (Skipped DB check; pass --check-db with staging/approved DB credentials to inspect rows.)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
