"""Loads and validates environment variables from .env.local (repo root) or .env.

Never log or return secret values from this module.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

# Resolve paths relative to this file so commands work from either repo root or backend/.
BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

# override=False ensures real environment variables (e.g. in production hosting) win.
load_dotenv(REPO_ROOT / ".env.local", override=False)
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)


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
