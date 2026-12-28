"""Process-wide shared rate limiter for ALL Gemini embedding calls.

Design goals:
- Shared across all users, repo indexing jobs, document indexing jobs, and chat queries.
- Counts EACH text item as 1 request (matching Gemini gemini-embedding-001 accounting).
- Tracks conservative estimated tokens per minute (TPM) alongside RPM and RPD.
- Reserves configurable RPM/TPM/RPD headroom strictly for user questions (`priority="query"`)
  so background indexing never starves interactive chat.
- Splits batches dynamically by token budget without modifying any chunk text.
"""

from __future__ import annotations

import math
import re
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo

    _PT_TZ = ZoneInfo("America/Los_Angeles")
except Exception:  # pragma: no cover - fallback when tzdata is absent on minimal images
    _PT_TZ = timezone(timedelta(hours=-8))

from app.config import (
    get_embed_query_reserve_rpd,
    get_embed_query_reserve_rpm,
    get_embed_query_reserve_tpm,
    get_embed_rpd_limit,
    get_embed_rpm_limit,
    get_embed_tpm_limit,
)

WINDOW_SECONDS = 60.0
_DAILY_RETRY_HMS_RE = re.compile(
    r"retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?",
    re.IGNORECASE,
)


def estimate_tokens(text: str) -> int:
    """Conservative token estimate for code and multilingual text (no chunk text changes)."""
    if not text:
        return 1
    return max(1, math.ceil(len(text) / 3.5))


def next_daily_reset_iso(now_ts: float | None = None, *, error_message: str = "") -> str:
    """Compute next Gemini daily quota reset timestamp (ISO-8601 UTC).

    Honors an explicit `retry in XhYmZs` hint from Gemini 429 errors when present;
    otherwise returns next midnight Pacific Time (Google AI Studio's reset boundary).
    """
    base_ts = time.time() if now_ts is None else now_ts
    if error_message:
        m = _DAILY_RETRY_HMS_RE.search(error_message)
        if m and (m.group(1) or m.group(2) or m.group(3)):
            hours = int(m.group(1) or 0)
            mins = int(m.group(2) or 0)
            secs = float(m.group(3) or 0.0)
            total_s = hours * 3600 + mins * 60 + secs
            if total_s > 0:
                return datetime.fromtimestamp(base_ts + total_s, tz=timezone.utc).isoformat()

    now_pt = datetime.fromtimestamp(base_ts, tz=_PT_TZ)
    next_midnight_pt = (now_pt + timedelta(days=1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    return next_midnight_pt.astimezone(timezone.utc).isoformat()


def split_into_token_batches(
    texts: list[str],
    *,
    max_texts: int = 20,
    max_tokens: int = 12000,
) -> list[list[int]]:
    """Return index groups obeying max_texts and max_tokens (order preserved, text untouched)."""
    if not texts:
        return []
    max_texts = max(1, max_texts)
    max_tokens = max(1, max_tokens)

    batches: list[list[int]] = []
    cur: list[int] = []
    cur_tokens = 0
    for idx, text in enumerate(texts):
        tok = estimate_tokens(text)
        if cur and (len(cur) >= max_texts or cur_tokens + tok > max_tokens):
            batches.append(cur)
            cur = []
            cur_tokens = 0
        cur.append(idx)
        cur_tokens += tok
    if cur:
        batches.append(cur)
    return batches


class EmbeddingDailyLimitError(RuntimeError):
    """Raised when the shared daily embedding quota (or background share) is exhausted."""

    def __init__(self, message: str, *, reset_at: str) -> None:
        super().__init__(message)
        self.reset_at = reset_at


class EmbeddingCancelledError(RuntimeError):
    """Raised when a user cancels an active background embedding job."""


class SharedEmbeddingRateLimiter:
    """Thread-safe shared sliding-window limiter with reserved interactive query capacity."""

    def __init__(
        self,
        *,
        rpm_limit: int | None = None,
        tpm_limit: int | None = None,
        rpd_limit: int | None = None,
        reserve_rpm: int | None = None,
        reserve_tpm: int | None = None,
        reserve_rpd: int | None = None,
        clock: Callable[[], float] = time.time,
        sleeper: Callable[[float], None] = time.sleep,
    ) -> None:
        self._overrides = {
            "rpm_limit": rpm_limit,
            "tpm_limit": tpm_limit,
            "rpd_limit": rpd_limit,
            "reserve_rpm": reserve_rpm,
            "reserve_tpm": reserve_tpm,
            "reserve_rpd": reserve_rpd,
        }
        self._clock = clock
        self._sleep = sleeper
        self._lock = threading.Lock()
        self._events: deque[tuple[float, int, int]] = deque()
        self._day_key: str = ""
        self._day_used: int = 0
        self._cooldown_until: float = 0.0
        self._daily_blocked_until: float = 0.0
        self._daily_reset_iso: str = ""
        self._waiting_queries: int = 0

    def _limits(self) -> tuple[int, int, int, int, int, int]:
        rpm = self._overrides["rpm_limit"] if self._overrides["rpm_limit"] is not None else get_embed_rpm_limit()
        tpm = self._overrides["tpm_limit"] if self._overrides["tpm_limit"] is not None else get_embed_tpm_limit()
        rpd = self._overrides["rpd_limit"] if self._overrides["rpd_limit"] is not None else get_embed_rpd_limit()
        res_rpm = (
            self._overrides["reserve_rpm"]
            if self._overrides["reserve_rpm"] is not None
            else get_embed_query_reserve_rpm()
        )
        res_tpm = (
            self._overrides["reserve_tpm"]
            if self._overrides["reserve_tpm"] is not None
            else get_embed_query_reserve_tpm()
        )
        res_rpd = (
            self._overrides["reserve_rpd"]
            if self._overrides["reserve_rpd"] is not None
            else get_embed_query_reserve_rpd()
        )
        # Ensure reserves never exceed total limits.
        res_rpm = max(0, min(res_rpm, rpm - 1))
        res_tpm = max(0, min(res_tpm, tpm - 1))
        res_rpd = max(0, min(res_rpd, rpd - 1))
        return rpm, tpm, rpd, res_rpm, res_tpm, res_rpd

    def _current_day_key(self, now: float) -> str:
        return datetime.fromtimestamp(now, tz=_PT_TZ).strftime("%Y-%m-%d")

    def _prune_locked(self, now: float) -> None:
        cutoff = now - WINDOW_SECONDS
        while self._events and self._events[0][0] <= cutoff:
            self._events.popleft()
        day_key = self._current_day_key(now)
        if day_key != self._day_key:
            self._day_key = day_key
            self._day_used = 0
            self._daily_blocked_until = 0.0
            self._daily_reset_iso = ""
        elif self._daily_blocked_until and now >= self._daily_blocked_until:
            self._daily_blocked_until = 0.0
            self._daily_reset_iso = ""

    def _window_usage_locked(self) -> tuple[int, int]:
        reqs = sum(ev[1] for ev in self._events)
        toks = sum(ev[2] for ev in self._events)
        return reqs, toks

    def _wait_needed_locked(
        self,
        now: float,
        req_count: int,
        tok_count: int,
        eff_rpm: int,
        eff_tpm: int,
    ) -> float:
        wait_s = max(0.0, self._cooldown_until - now)
        used_req, used_tok = self._window_usage_locked()

        # If a single batch fits under eff_rpm/eff_tpm once old entries expire, wait only as long as needed.
        if (used_req + req_count <= eff_rpm) and (used_tok + tok_count <= eff_tpm):
            return wait_s

        # Simulate popping oldest events until both RPM and TPM budgets fit.
        rem_req = used_req
        rem_tok = used_tok
        release_ts = now
        for ts, ev_req, ev_tok in self._events:
            if (rem_req + req_count <= eff_rpm) and (rem_tok + tok_count <= eff_tpm):
                break
            rem_req -= ev_req
            rem_tok -= ev_tok
            release_ts = ts + WINDOW_SECONDS + 0.05
        return max(wait_s, max(0.0, release_ts - now))

    def acquire(
        self,
        texts: list[str],
        *,
        priority: str = "background",
        on_wait: Callable[[int, str], None] | None = None,
        stop_event: threading.Event | None = None,
    ) -> float:
        """Reserve quota for `texts` (each text counts as 1 request). Returns total seconds waited."""
        if not texts:
            return 0.0
        req_count = len(texts)
        tok_count = sum(estimate_tokens(t) for t in texts)
        is_query = priority == "query"
        waited_total = 0.0

        if is_query:
            with self._lock:
                self._waiting_queries += 1

        try:
            while True:
                if stop_event is not None and stop_event.is_set():
                    raise EmbeddingCancelledError("Embedding stopped by user.")
                wait_s = 0.0
                reason = "rate_limit"
                with self._lock:
                    now = self._clock()
                    self._prune_locked(now)
                    rpm, tpm, rpd, res_rpm, res_tpm, res_rpd = self._limits()

                    eff_rpm = rpm if is_query else max(1, rpm - res_rpm)
                    eff_tpm = tpm if is_query else max(1, tpm - res_tpm)
                    eff_rpd = rpd if is_query else max(1, rpd - res_rpd)

                    if self._daily_blocked_until and now < self._daily_blocked_until:
                        raise EmbeddingDailyLimitError(
                            f"Daily embedding limit reached. Resets at {self._daily_reset_iso}.",
                            reset_at=self._daily_reset_iso,
                        )

                    if self._day_used + req_count > eff_rpd:
                        reset_iso = next_daily_reset_iso(now)
                        if is_query:
                            raise EmbeddingDailyLimitError(
                                f"Daily embedding limit reached ({self._day_used}/{rpd} texts used). Resets at {reset_iso}.",
                                reset_at=reset_iso,
                            )
                        raise EmbeddingDailyLimitError(
                            f"Daily background embedding budget reached ({self._day_used}/{eff_rpd}; "
                            f"{res_rpd} reserved for chat). Resets at {reset_iso}.",
                            reset_at=reset_iso,
                        )

                    # Yield briefly so interactive user questions jump ahead of background indexing.
                    if not is_query and self._waiting_queries > 0:
                        wait_s = 0.25
                        reason = "query_priority"
                    else:
                        # Clamp single huge item check so it doesn't loop forever.
                        need_req = min(req_count, eff_rpm)
                        need_tok = min(tok_count, eff_tpm)
                        wait_s = self._wait_needed_locked(now, need_req, need_tok, eff_rpm, eff_tpm)

                    if wait_s <= 0.0:
                        self._events.append((now, req_count, tok_count))
                        self._day_used += req_count
                        return waited_total

                if on_wait and reason == "rate_limit":
                    on_wait(max(1, math.ceil(wait_s)), reason)
                # Sleep in short chunks so UI countdown stays fresh and Stop cancels immediately.
                step = min(wait_s, 1.0 if is_query else 5.0)
                if stop_event is not None:
                    if stop_event.wait(step):
                        raise EmbeddingCancelledError("Embedding stopped by user.")
                else:
                    self._sleep(step)
                waited_total += step
        finally:
            if is_query:
                with self._lock:
                    self._waiting_queries = max(0, self._waiting_queries - 1)

    def record_transient_429(self, wait_seconds: float) -> None:
        """Apply a shared cooldown across all callers after a real Gemini 429 response."""
        with self._lock:
            target = self._clock() + max(1.0, wait_seconds)
            if target > self._cooldown_until:
                self._cooldown_until = target

    def record_daily_limit(self, error_message: str = "") -> str:
        """Latch daily quota exhaustion across all callers and return ISO reset timestamp."""
        with self._lock:
            now = self._clock()
            reset_iso = next_daily_reset_iso(now, error_message=error_message)
            reset_ts = datetime.fromisoformat(reset_iso).timestamp()
            self._daily_blocked_until = max(self._daily_blocked_until, reset_ts)
            self._daily_reset_iso = reset_iso
            return reset_iso

    def snapshot(self) -> dict:
        """Return live usage snapshot for diagnostics/status endpoints."""
        with self._lock:
            now = self._clock()
            self._prune_locked(now)
            rpm, tpm, rpd, res_rpm, res_tpm, res_rpd = self._limits()
            used_req, used_tok = self._window_usage_locked()
            cooldown_s = max(0, math.ceil(self._cooldown_until - now))
            daily_limited = bool(self._daily_blocked_until and now < self._daily_blocked_until)
            return {
                "rpm_used": used_req,
                "rpm_limit": rpm,
                "tpm_used": used_tok,
                "tpm_limit": tpm,
                "rpd_used": self._day_used,
                "rpd_limit": rpd,
                "reserve_rpm": res_rpm,
                "reserve_tpm": res_tpm,
                "reserve_rpd": res_rpd,
                "cooldown_seconds": cooldown_s,
                "daily_limit_reached": daily_limited,
                "reset_at": self._daily_reset_iso if daily_limited else None,
            }


_LIMITER_SINGLETON: SharedEmbeddingRateLimiter | None = None
_LIMITER_INIT_LOCK = threading.Lock()


def get_embedding_limiter() -> SharedEmbeddingRateLimiter:
    global _LIMITER_SINGLETON
    if _LIMITER_SINGLETON is None:
        with _LIMITER_INIT_LOCK:
            if _LIMITER_SINGLETON is None:
                _LIMITER_SINGLETON = SharedEmbeddingRateLimiter()
    return _LIMITER_SINGLETON
