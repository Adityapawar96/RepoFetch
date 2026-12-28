"""Neon Auth (Managed Better Auth) JWT verification dependency for FastAPI.

Security model:
- Frontend authenticates with Neon Auth (email/password, Google, GitHub) and sends
  short-lived EdDSA (Ed25519) JWTs in `Authorization: Bearer <token>`.
- Backend verifies signature against Neon Auth's cached JWKS endpoint, plus expiry
  and issuer, so every protected endpoint knows the verified `user_id` (`sub`).
- Never trusts a `user_id` sent in request body, query params, or custom headers.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated
from urllib.parse import urlsplit

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.config import get_neon_auth_base_url, get_neon_auth_jwks_url

_bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthUser:
    user_id: str
    email: str | None = None
    name: str | None = None


@lru_cache(maxsize=4)
def _get_jwk_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_jwk_set=True, lifespan=300)


def _expected_origin() -> str:
    """Return the scheme://netloc origin of NEON_AUTH_BASE_URL (used for both iss and aud)."""
    base = get_neon_auth_base_url()
    parts = urlsplit(base)
    return f"{parts.scheme}://{parts.netloc}"


def verify_neon_jwt(token: str) -> AuthUser:
    """Verify a Neon Auth EdDSA JWT and return the authenticated user identity."""
    if not token or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    jwks_url = get_neon_auth_jwks_url()
    expected_origin = _expected_origin()

    try:
        jwk_client = _get_jwk_client(jwks_url)
        signing_key = jwk_client.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["EdDSA"],
            issuer=expected_origin,
            audience=expected_origin,
            options={"require": ["sub", "exp", "iss", "aud"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user_id = str(claims.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token: missing user identifier.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return AuthUser(
        user_id=user_id,
        email=claims.get("email"),
        name=claims.get("name"),
    )


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
) -> AuthUser:
    """FastAPI dependency enforcing authentication on every protected endpoint."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_neon_jwt(credentials.credentials)
