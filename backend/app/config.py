"""Loads and validates environment variables from .env.local (repo root) or .env.

Never log or return secret values from this module.
"""

import os
from pathlib import Path
import threading
from dotenv import load_dotenv

# Resolve paths relative to this file so commands work from either repo root or backend/.
BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

# override=False ensures real environment variables (e.g. in production hosting) win.
load_dotenv(REPO_ROOT / ".env.local", override=False)
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)

_GENAI_CLIENT_LOCK = threading.Lock()
_GENAI_CLIENT = None
_GENAI_CLIENT_KEY: str | None = None


def get_gemini_client():
    """Return a shared thread-safe Gemini SDK client (reuses HTTPX/TLS connections)."""
    global _GENAI_CLIENT, _GENAI_CLIENT_KEY
    api_key = get_gemini_api_key()
    client = _GENAI_CLIENT
    if client is not None and _GENAI_CLIENT_KEY == api_key:
        return client
    with _GENAI_CLIENT_LOCK:
        if _GENAI_CLIENT is not None and _GENAI_CLIENT_KEY == api_key:
            return _GENAI_CLIENT
        from google import genai

        _GENAI_CLIENT = genai.Client(api_key=api_key)
        _GENAI_CLIENT_KEY = api_key
        return _GENAI_CLIENT


def get_database_url() -> str:
    """Pooled Postgres URL for regular app queries."""
    url = os.getenv("DATABASE_URL", "").strip()
    if not url:
        raise RuntimeError(
            "DATABASE_URL is missing. Add it to .env.local in the project root."
        )
    return url


def get_direct_database_url() -> str:
    """Direct (non-pooled) Postgres URL for DDL/migrations (e.g. CREATE EXTENSION).

    Falls back to DATABASE_URL if DATABASE_URL_UNPOOLED is not set.
    """
    url = os.getenv("DATABASE_URL_UNPOOLED", "").strip()
    return url if url else get_database_url()


def get_gemini_api_key() -> str:
    """Gemini API key from Google AI Studio (used for embeddings and answers)."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key or key == "your_gemini_api_key_here":
        raise RuntimeError(
            "GEMINI_API_KEY is missing. Add it to .env.local in the project root."
        )
    return key


def get_gemini_model() -> str:
    """Active Gemini generation model (override via GEMINI_MODEL env var)."""
    return os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"


def get_allowed_origins() -> list[str]:
    """Comma-separated CORS origins for the React frontend."""
    raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def get_neon_auth_base_url() -> str:
    """Neon Auth (Managed Better Auth) base URL for this branch."""
    url = os.getenv("NEON_AUTH_BASE_URL", "").strip().rstrip("/")
    if not url:
        raise RuntimeError(
            "NEON_AUTH_BASE_URL is missing. Add it to .env.local or your Render env vars."
        )
    return url


def get_neon_auth_jwks_url() -> str:
    """Neon Auth JWKS endpoint used to verify EdDSA (Ed25519) session JWTs."""
    url = os.getenv("NEON_AUTH_JWKS_URL", "").strip()
    if url:
        return url
    return f"{get_neon_auth_base_url()}/.well-known/jwks.json"


def get_max_repos_per_day() -> int:
    """Daily per-user cap on adding new repositories (protects Gemini embedding quota)."""
    raw = os.getenv("MAX_REPOS_PER_DAY", "5").strip()
    return max(1, int(raw)) if raw.isdigit() else 5


def get_max_questions_per_day() -> int:
    """Daily per-user cap on asking questions/searches (protects Gemini generation quota)."""
    raw = os.getenv("MAX_QUESTIONS_PER_DAY", "30").strip()
    return max(1, int(raw)) if raw.isdigit() else 30


def get_max_embeds_per_day() -> int:
    """Daily per-user cap on /embed calls (protects Gemini embedding quota)."""
    raw = os.getenv("MAX_EMBEDS_PER_DAY", "10").strip()
    return max(1, int(raw)) if raw.isdigit() else 10


def get_max_doc_bytes() -> int:
    """Max allowed upload size per document in bytes (default 10 MB)."""
    raw = os.getenv("MAX_DOC_MB", "10").strip()
    mb = max(1, int(raw)) if raw.isdigit() else 10
    return mb * 1024 * 1024


def get_max_doc_pages() -> int:
    """Max allowed pages per document (default 100)."""
    raw = os.getenv("MAX_DOC_PAGES", "100").strip()
    return max(1, int(raw)) if raw.isdigit() else 100


def get_max_docs_per_user() -> int:
    """Max stored documents per user (default 10)."""
    raw = os.getenv("MAX_DOCS_PER_USER", "10").strip()
    return max(1, int(raw)) if raw.isdigit() else 10


def get_max_doc_upload_files() -> int:
    """Max files accepted in a single multipart upload request (default 10)."""
    return min(50, _get_int_env("MAX_DOC_UPLOAD_FILES", 10, minimum=1))


def get_doc_ocr_dpi() -> int:
    """Render DPI for PDF page images sent to OCR / viewer (default 150)."""
    raw = os.getenv("DOC_OCR_DPI", "150").strip()
    return max(96, min(240, int(raw))) if raw.isdigit() else 150


def _get_int_env(name: str, default: int, *, minimum: int = 0) -> int:
    raw = os.getenv(name, "").strip()
    if raw.isdigit():
        return max(minimum, int(raw))
    return default


def get_embed_rpm_limit() -> int:
    """Shared embedding requests/min limit (each text item counts as 1 request)."""
    return _get_int_env("EMBED_RPM_LIMIT", 100, minimum=1)


def get_embed_tpm_limit() -> int:
    """Shared estimated embedding tokens/min limit."""
    return _get_int_env("EMBED_TPM_LIMIT", 30000, minimum=500)


def get_embed_rpd_limit() -> int:
    """Shared embedding requests/day limit (each text item counts as 1 request)."""
    return _get_int_env("EMBED_RPD_LIMIT", 1000, minimum=1)


def get_embed_query_reserve_rpm() -> int:
    """Texts/min reserved strictly for interactive user questions."""
    return _get_int_env("EMBED_QUERY_RESERVE_RPM", 10, minimum=0)


def get_embed_query_reserve_tpm() -> int:
    """Estimated tokens/min reserved strictly for interactive user questions."""
    return _get_int_env("EMBED_QUERY_RESERVE_TPM", 3000, minimum=0)


def get_embed_query_reserve_rpd() -> int:
    """Texts/day reserved strictly for interactive user questions."""
    return _get_int_env("EMBED_QUERY_RESERVE_RPD", 50, minimum=0)


def get_embed_max_batch_texts() -> int:
    """Max chunk texts per embed_content API call (<=20 keeps commits frequent)."""
    return min(100, _get_int_env("EMBED_MAX_BATCH_TEXTS", 20, minimum=1))


def get_embed_max_batch_tokens() -> int:
    """Token budget per embed_content call so batches never spike past TPM."""
    return _get_int_env("EMBED_MAX_BATCH_TOKENS", 12000, minimum=500)


def get_max_summary_batches() -> int:
    """Max map batches allowed per full-document summary request (default 3)."""
    return min(10, _get_int_env("MAX_SUMMARY_BATCHES", 3, minimum=1))


def get_stale_job_minutes() -> int:
    """Minutes without a heartbeat before an in-progress job is treated as stalled (default 15)."""
    return _get_int_env("STALE_JOB_MINUTES", 15, minimum=1)


def get_commit_check_cache_minutes() -> int:
    """Minutes to cache GitHub default-branch HEAD commit checks per repo (default 60)."""
    return _get_int_env("COMMIT_CHECK_CACHE_MINUTES", 60, minimum=1)


def is_production() -> bool:
    """Return True when running in production (`ENV=prod` or `ENV=production`)."""
    return os.getenv("ENV", "").strip().lower() in {"prod", "production"}


def public_error_detail(dev_detail: str, prod_detail: str) -> str:
    """Return a generic error message in production while keeping helpful details in local dev."""
    return prod_detail if is_production() else dev_detail
