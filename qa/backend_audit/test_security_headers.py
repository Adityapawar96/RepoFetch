"""H-6: Security headers on FastAPI and Vercel config, plus externalized theme-init script."""

from __future__ import annotations

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
VERCEL_JSON = REPO_ROOT / "frontend" / "vercel.json"
INDEX_HTML = REPO_ROOT / "frontend" / "index.html"
THEME_INIT_JS = REPO_ROOT / "frontend" / "public" / "theme-init.js"


def test_fastapi_responses_include_security_headers(api):
    client, _store, _keys, _headers = api
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    assert resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in (resp.headers.get("permissions-policy") or "")
    csp_ro = resp.headers.get("content-security-policy-report-only") or ""
    assert "default-src 'none'" in csp_ro
    assert "frame-ancestors 'none'" in csp_ro


def test_fastapi_error_responses_also_include_security_headers(api):
    client, _store, _keys, _headers = api
    resp = client.get("/repos")  # 401 unauthorized
    assert resp.status_code == 401
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    assert "content-security-policy-report-only" in {k.lower() for k in resp.headers.keys()}


def test_vercel_json_defines_security_headers_and_csp_report_only():
    cfg = json.loads(VERCEL_JSON.read_text(encoding="utf-8"))
    rules = cfg.get("headers") or []
    assert rules, "frontend/vercel.json must define a headers array"
    header_map = {h["key"].lower(): h["value"] for h in rules[0].get("headers", [])}
    assert header_map.get("x-content-type-options") == "nosniff"
    assert header_map.get("x-frame-options") == "DENY"
    assert header_map.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "camera=()" in (header_map.get("permissions-policy") or "")
    assert "max-age=31536000" in (header_map.get("strict-transport-security") or "")
    csp = header_map.get("content-security-policy-report-only") or ""
    assert "default-src 'self'" in csp
    assert "script-src 'self'" in csp
    assert "'unsafe-inline'" not in csp.split("script-src", 1)[1].split(";", 1)[0]
    assert "frame-ancestors 'none'" in csp
    assert "object-src 'none'" in csp
    assert "https://*.neon.tech" in csp
    assert "https://*.onrender.com" in csp


def test_index_html_has_no_inline_scripts_and_loads_external_theme_init():
    html = INDEX_HTML.read_text(encoding="utf-8")
    # Match any <script ...>...</script> that lacks a src= attribute.
    inline_scripts = [
        m.group(0)
        for m in re.finditer(r"<script\b([^>]*)>([\s\S]*?)</script>", html, re.IGNORECASE)
        if "src=" not in m.group(1).lower() and m.group(2).strip()
    ]
    assert inline_scripts == [], f"Unexpected inline scripts in index.html: {inline_scripts}"
    assert 'src="/theme-init.js"' in html
    assert THEME_INIT_JS.exists(), "frontend/public/theme-init.js must exist"
    js = THEME_INIT_JS.read_text(encoding="utf-8")
    assert "repofetch-theme" in js
