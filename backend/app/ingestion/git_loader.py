"""Safely validates and shallow-clones a public GitHub repository.

Security rules:
- Only accepts https://github.com/<owner>/<repo> URLs (blocks local file://, SSH, flags).
- Uses subprocess.run with shell=False and `--` separator to prevent command injection.
- Disables symlinks and submodules so untrusted repos cannot point outside repos/.
- Never executes any code or install scripts from the cloned repository.
"""

import json
import os
import re
import shutil
import stat
import subprocess
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from app.config import REPO_ROOT

REPOS_DIR = REPO_ROOT / "repos"

GITHUB_URL_RE = re.compile(
    r"^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$"
)

MAX_REPO_BYTES = max(1, int(os.getenv("MAX_REPO_SIZE_MB", "200"))) * 1024 * 1024
MAX_REPO_FILES = max(1, int(os.getenv("MAX_REPO_FILES", "5000")))
_SLUG_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
_COMMIT_SHA_RE = re.compile(r"^[0-9a-fA-F]{7,40}$")


def fetch_latest_default_branch_commit(owner: str, name: str, *, timeout: float = 5.0) -> str:
    """Fetch the latest commit SHA on a public GitHub repo's default branch via strict HTTPS API."""
    clean_owner = (owner or "").strip()
    clean_name = (name or "").strip()
    if (
        not _SLUG_RE.match(clean_owner)
        or not _SLUG_RE.match(clean_name)
        or clean_owner in {".", ".."}
        or clean_name in {".", ".."}
        or ".." in clean_owner
        or ".." in clean_name
    ):
        raise ValueError("Invalid repository owner or name.")

    api_url = f"https://api.github.com/repos/{clean_owner}/{clean_name}/commits/HEAD"
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "RepoFetch/1.0",
    }
    token = os.getenv("GITHUB_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(api_url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # nosec B310 - strict https://api.github.com URL
        payload = json.loads(resp.read(65536).decode("utf-8", errors="replace"))
    sha = str(payload.get("sha", "")).strip() if isinstance(payload, dict) else ""
    if not _COMMIT_SHA_RE.match(sha):
        raise RuntimeError("GitHub API returned an invalid commit SHA.")
    return sha.lower()

_REPO_LOCKS_GUARD = threading.Lock()
_REPO_LOCKS: dict[str, threading.Lock] = {}


def _get_repo_lock(repo_key: str) -> threading.Lock:
    """Return a per-repo lock keyed case-insensitively (safe on Windows & POSIX)."""
    normalized = repo_key.lower()
    with _REPO_LOCKS_GUARD:
        lock = _REPO_LOCKS.get(normalized)
        if lock is None:
            lock = threading.Lock()
            _REPO_LOCKS[normalized] = lock
        return lock


def _dir_size_bytes(repo_dir: Path) -> int:
    """Return total byte size of a directory tree, including `.git/`, without following symlinks."""
    total_bytes = 0
    for root, _dirs, files in os.walk(repo_dir, followlinks=False):
        for fname in files:
            fpath = Path(root) / fname
            if fpath.is_symlink():
                continue
            try:
                total_bytes += fpath.stat().st_size
            except OSError:
                continue
    return total_bytes


def _check_github_repo_size_preflight(
    owner: str,
    name: str,
    *,
    max_bytes: int = MAX_REPO_BYTES,
) -> None:
    """Check GitHub API repo size (KB) before cloning to avoid filling disk on huge repos."""
    api_url = f"https://api.github.com/repos/{owner}/{name}"
    req = urllib.request.Request(
        api_url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "RepoFetch/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:  # nosec B310 - strict https://api.github.com URL
            payload = json.loads(resp.read(65536).decode("utf-8", errors="replace"))
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, ValueError):
        return
    size_kb = payload.get("size") if isinstance(payload, dict) else None
    if isinstance(size_kb, (int, float)) and not isinstance(size_kb, bool):
        if size_kb * 1024 > max_bytes:
            limit_mb = max_bytes // (1024 * 1024)
            raise ValueError(
                f"Repository exceeds the size limit ({limit_mb} MB). Try a smaller repository."
            )


def _enforce_repo_limits(
    repo_dir: Path,
    *,
    max_bytes: int = MAX_REPO_BYTES,
    max_files: int = MAX_REPO_FILES,
) -> None:
    """Reject overly large repositories (bytes incl. `.git/`, working-tree file count) before parsing."""
    total_files = 0
    total_bytes = 0
    for root, dirs, files in os.walk(repo_dir, followlinks=False):
        rel = Path(root).relative_to(repo_dir)
        in_git = ".git" in rel.parts
        for fname in files:
            fpath = Path(root) / fname
            if fpath.is_symlink():
                continue
            try:
                total_bytes += fpath.stat().st_size
            except OSError:
                continue
            if total_bytes > max_bytes:
                limit_mb = max_bytes // (1024 * 1024)
                raise ValueError(
                    f"Repository exceeds the size limit ({limit_mb} MB). Try a smaller repository."
                )
            if not in_git:
                total_files += 1
                if total_files > max_files:
                    raise ValueError(
                        f"Repository exceeds the file limit ({max_files} files). Try a smaller repository."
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

    owner, name = match.group(1).lower(), match.group(2).lower()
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
    _check_github_repo_size_preflight(owner, name, max_bytes=MAX_REPO_BYTES)
    REPOS_DIR.mkdir(parents=True, exist_ok=True)

    repo_key = f"{owner}__{name}"
    dest = REPOS_DIR / repo_key
    git_env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}

    # Serialize clones/deletes per repo so concurrent requests cannot wipe each other's folder.
    with _get_repo_lock(repo_key):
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
            proc = subprocess.Popen(
                clone_cmd,
                shell=False,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                env=git_env,
            )
        except FileNotFoundError as exc:
            raise RuntimeError("Git is not installed or not available on PATH.") from exc

        deadline = time.monotonic() + 120.0
        size_exceeded = False
        try:
            while proc.poll() is None:
                if time.monotonic() >= deadline:
                    proc.kill()
                    proc.communicate()
                    _safe_rmtree(dest)
                    raise RuntimeError("Cloning timed out after 120 seconds. Try a smaller repository.")
                if dest.exists() and _dir_size_bytes(dest) > MAX_REPO_BYTES:
                    size_exceeded = True
                    proc.kill()
                    proc.communicate()
                    _safe_rmtree(dest)
                    break
                time.sleep(0.25)
        except RuntimeError:
            raise
        if size_exceeded:
            limit_mb = MAX_REPO_BYTES // (1024 * 1024)
            raise ValueError(
                f"Repository exceeds the size limit ({limit_mb} MB). Try a smaller repository."
            )

        _stdout, stderr_text = proc.communicate()
        if proc.returncode != 0:
            _safe_rmtree(dest)
            stderr_hint = (stderr_text or "").strip().splitlines()
            msg = stderr_hint[-1] if stderr_hint else "Unknown git error."
            raise RuntimeError(f"Could not clone repository (make sure it is public): {msg}")

        try:
            _enforce_repo_limits(dest)
        except ValueError:
            _safe_rmtree(dest)
            raise

        sha_result = subprocess.run(
            ["git", "-C", str(dest), "rev-parse", "HEAD"],
            shell=False,
            capture_output=True,
            text=True,
            timeout=15,
            env=git_env,
        )
        commit_sha = sha_result.stdout.strip() if sha_result.returncode == 0 else ""

    return RepoInfo(
        canonical_url=canonical_url,
        owner=owner,
        name=name,
        local_path=dest,
        commit_sha=commit_sha,
    )
