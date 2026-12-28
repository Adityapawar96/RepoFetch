"""Prompt-boundary helpers and server-side inline citation verification (H-3).

Important:
- Never HTML-escape code or document body text (that would corrupt operators, JSX, and citations).
- Escape ONLY XML attribute values (`file`, `symbol`, `filename`, `section`, etc.).
- Wrap untrusted context blocks in fresh random per-request delimiter tags.
"""

from __future__ import annotations

import html
import re
import secrets


def make_boundary_tag(prefix: str) -> str:
    """Generate an unpredictable per-request XML wrapper tag name."""
    return f"{prefix}_{secrets.token_hex(8)}"


def escape_xml_attr(value: object) -> str:
    """Escape XML attribute values so untrusted names cannot inject extra attributes or close tags."""
    return html.escape(str("" if value is None else value), quote=True)


def neutralize_boundary_tag(text: str, tag: str) -> str:
    """Break any accidental literal occurrence of the random boundary tag inside passive body text."""
    if not text or tag not in text:
        return text
    return text.replace(tag, f"{tag}_text")


_CODE_REF_RE = re.compile(r"\[([^\[\]\n:]+):(\d+)(?:-(\d+))?\]")
_DOC_REF_RE = re.compile(
    r"\[([^\[\]\n]+?),\s*(?:pp?\.?|pages?)\s*(\d+(?:\s*(?:[-–]|,)\s*\d+)*)\]",
    re.IGNORECASE,
)


def _code_ref_matches(file_path: str, start: int, end: int, verified_citations: list[dict]) -> bool:
    norm = file_path.strip().replace("\\", "/")
    for c in verified_citations:
        c_path = (c.get("file_path") or "").strip().replace("\\", "/")
        if norm != c_path and not c_path.endswith(f"/{norm}") and not norm.endswith(f"/{c_path}"):
            continue
        if int(c["start_line"]) <= end and int(c["end_line"]) >= start:
            return True
    return False


def strip_unverified_code_citations(answer: str, verified_citations: list[dict]) -> str:
    """Drop inline [path:start-end] citations that do not match any verified DB citation."""

    def _replace(match: re.Match[str]) -> str:
        raw_path = match.group(1).strip()
        # Leave Markdown links like [label](https://...) untouched; _CODE_REF_RE only matches path:digits.
        start = int(match.group(2))
        end = int(match.group(3)) if match.group(3) else start
        if _code_ref_matches(raw_path, start, end, verified_citations):
            return match.group(0)
        return ""

    cleaned = _CODE_REF_RE.sub(_replace, answer or "")
    cleaned = re.sub(r" {2,}", " ", cleaned)
    cleaned = re.sub(r" +([.,;:!?])", r"\1", cleaned)
    return cleaned.strip()


def _expand_doc_pages(spec: str) -> list[int]:
    pages: list[int] = []
    seen: set[int] = set()
    for part in spec.split(","):
        p = part.strip()
        m = re.match(r"^(\d+)\s*[-–]\s*(\d+)$", p)
        if m:
            lo, hi = sorted((int(m.group(1)), int(m.group(2))))
            for num in range(lo, min(hi, lo + 25) + 1):
                if num not in seen:
                    seen.add(num)
                    pages.append(num)
        elif p.isdigit():
            num = int(p)
            if num not in seen:
                seen.add(num)
                pages.append(num)
    return pages


def strip_unverified_doc_citations(answer: str, verified_citations: list[dict]) -> str:
    """Drop inline [filename, p. N] citations that do not match any verified DB citation."""
    valid_pairs = {
        ((c.get("filename") or "").strip().lower(), int(c["page_number"])): (c.get("filename") or "").strip()
        for c in verified_citations
        if c.get("filename") and c.get("page_number") is not None
    }

    def _replace(match: re.Match[str]) -> str:
        raw_name = match.group(1).strip()
        low_name = raw_name.lower()
        pages = _expand_doc_pages(match.group(2))
        kept = [p for p in pages if (low_name, p) in valid_pairs]
        if not kept:
            return ""
        if len(kept) == len(pages):
            return match.group(0)
        canonical = valid_pairs[(low_name, kept[0])]
        return " ".join(f"[{canonical}, p. {p}]" for p in kept)

    cleaned = _DOC_REF_RE.sub(_replace, answer or "")
    cleaned = re.sub(r" {2,}", " ", cleaned)
    cleaned = re.sub(r" +([.,;:!?])", r"\1", cleaned)
    return cleaned.strip()
