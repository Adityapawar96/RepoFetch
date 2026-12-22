"""Safely validates and shallow-clones a public GitHub repository.

Security rules:
- Only accepts https://github.com/<owner>/<repo> URLs (blocks local file://, SSH, flags).
- Uses subprocess.run with shell=False and `--` separator to prevent command injection.
- Disables symlinks and submodules so untrusted repos cannot point outside repos/.
- Never executes any code or install scripts from the cloned repository.
"""

import os
import re
import shutil
import stat
import subprocess
from dataclasses import dataclass
from pathlib import Path

from app.config import REPO_ROOT

REPOS_DIR = REPO_ROOT / "repos"

GITHUB_URL_RE = re.compile(
    r"^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$"
)


@dataclass(frozen=True)
class RepoInfo:
    canonical_url: str
    owner: str
    name: str
    local_path: Path
    commit_sha: str


def parse_github_url(url: str) -> tuple[str, str, str]:
    """Validate and normalize a public GitHub repository URL."""
    cleaned = url.strip()
    match = GITHUB_URL_RE.match(cleaned)
    if not match:
        raise ValueError(
            "Invalid URL. Please provide a public GitHub URL like https://github.com/owner/repo"
        )

    owner, name = match.group(1), match.group(2)
    if owner in {".", ".."} or name in {".", ".."} or ".." in owner or ".." in name:
        raise ValueError("Invalid repository owner or name in URL.")

    canonical_url = f"https://github.com/{owner}/{name}"
    return canonical_url, owner, name


def _remove_readonly_and_delete(func, path: str, _exc: BaseException) -> None:
    """Windows helper: .git/objects files are read-only, so clear the bit before deleting."""
    os.chmod(path, stat.S_IWRITE)
    func(path)


def _safe_rmtree(target: Path) -> None:
    """Delete an existing cloned repo directory only if it sits strictly inside REPOS_DIR."""
    resolved_root = REPOS_DIR.resolve()
    resolved_target = target.resolve()
    if resolved_target == resolved_root or not resolved_target.is_relative_to(resolved_root):
        raise RuntimeError("Refusing to delete a path outside the repos directory.")

    if resolved_target.exists():
        shutil.rmtree(resolved_target, onexc=_remove_readonly_and_delete)


def clone_repository(url: str) -> RepoInfo:
    """Shallow-clone a public GitHub repo into e:\\RepoFetch\\repos\\<owner>__<repo>."""
    canonical_url, owner, name = parse_github_url(url)
    REPOS_DIR.mkdir(parents=True, exist_ok=True)

    dest = REPOS_DIR / f"{owner}__{name}"
    _safe_rmtree(dest)

    # Shallow clone (--depth 1) downloads only the latest snapshot, saving time and disk.
    clone_cmd = [
        "git",
        "-c", "core.symlinks=false",
        "-c", "protocol.file.allow=never",
        "clone",
        "--depth", "1",
        "--no-recurse-submodules",
        "--single-branch",
        "--",
        f"{canonical_url}.git",
        str(dest),
    ]

    try:
        result = subprocess.run(
            clone_cmd,
            shell=False,
            capture_output=True,
            text=True,
            timeout=120,
        )
    except subprocess.TimeoutExpired as exc:
        _safe_rmtree(dest)
        raise RuntimeError("Cloning timed out after 120 seconds. Try a smaller repository.") from exc
    except FileNotFoundError as exc:
        raise RuntimeError("Git is not installed or not available on PATH.") from exc

    if result.returncode != 0:
        _safe_rmtree(dest)
        stderr_hint = (result.stderr or "").strip().splitlines()
        msg = stderr_hint[-1] if stderr_hint else "Unknown git error."
        raise RuntimeError(f"Could not clone repository (make sure it is public): {msg}")

    sha_result = subprocess.run(
        ["git", "-C", str(dest), "rev-parse", "HEAD"],
        shell=False,
        capture_output=True,
        text=True,
        timeout=15,
    )
    commit_sha = sha_result.stdout.strip() if sha_result.returncode == 0 else ""

    return RepoInfo(
        canonical_url=canonical_url,
        owner=owner,
        name=name,
        local_path=dest,
        commit_sha=commit_sha,
    )
