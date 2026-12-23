"""One-time helper to assign existing legacy repos to a Neon Auth user email.

Usage (from e:\\RepoFetch\\backend):
    python -m app.assign_legacy_repos --email you@example.com
"""

from __future__ import annotations

import argparse

from app.db import get_connection
from app.schema import link_user_repo


def assign_all_unlinked_repos(email: str) -> None:
    cleaned = email.strip().lower()
    if not cleaned:
        raise ValueError("Email is required.")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                'SELECT id, email FROM neon_auth."user" WHERE LOWER(email) = %s LIMIT 1;',
                (cleaned,),
            )
            user_row = cur.fetchone()
            if user_row is None:
                raise RuntimeError(
                    f"No Neon Auth user found with email '{cleaned}'. Sign up in RepoFetch first, then re-run."
                )
            user_id = str(user_row[0])

            cur.execute("SELECT id, owner, name FROM repos ORDER BY id;")
            repos = cur.fetchall()

    linked = 0
    for repo_id, owner, name in repos:
        if link_user_repo(user_id, repo_id):
            linked += 1
            print(f"Assigned {owner}/{name} (id={repo_id}) -> {cleaned}")
        else:
            print(f"Already linked: {owner}/{name} (id={repo_id})")

    print(f"Done. Newly assigned {linked}/{len(repos)} repos to {cleaned} ({user_id}).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--email", required=True, help="Neon Auth email to assign existing repos to")
    args = parser.parse_args()
    assign_all_unlinked_repos(args.email)
