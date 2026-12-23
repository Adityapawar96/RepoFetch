"""Heading/paragraph-aware document chunker with Markdown table preservation & Devanagari search tokenization."""

from __future__ import annotations

import hashlib
import re

MAX_CHUNK_CHARS = 1800
OVERLAP_CHARS = 180
MAX_TABLE_CHARS = 3600

# Unicode token regex keeping Latin letters/digits AND Devanagari letters, vowel signs, anusvara/visarga/virama.
_UNICODE_TOKEN_RE = re.compile(r"[\w\u0900-\u097F]+", re.UNICODE)
_HEADING_RE = re.compile(r"^(#{1,4})\s+(.+?)\s*$")
_TABLE_ROW_RE = re.compile(r"^\s*\|.+\|\s*$")
_TABLE_SEP_RE = re.compile(r"^\s*\|?[\s:\-|]+\|[\s:\-|]*$")

MULTILINGUAL_STOPWORDS = {
    # English
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
    "in", "on", "at", "of", "to", "for", "with", "by", "from", "as", "into",
    "and", "or", "if", "then", "else", "that", "this", "these", "those",
    "it", "its", "they", "them", "their", "you", "your", "we", "our",
    "how", "what", "where", "when", "why", "which", "who", "whom",
    "do", "does", "did", "done", "can", "could", "would", "should", "will",
    "has", "have", "had", "not", "no", "all", "any", "some", "about",
    "page", "document", "doc", "pdf", "file", "tell", "me", "give", "show",
    # Hindi
    "का", "की", "के", "को", "में", "से", "पर", "है", "हैं", "था", "थी", "थे",
    "और", "या", "एक", "यह", "वह", "इस", "उस", "क्या", "क्यों", "कब", "कहां", "कहाँ", "कैसे",
    "कौन", "कि", "जो", "तो", "भी", "ही", "ने", "लिए", "द्वारा", "करें", "बताएं", "बताओ",
    # Marathi
    "आहे", "आहेत", "होता", "होती", "होते", "आणि", "किंवा", "मध्ये", "पासून", "साठी",
    "या", "त्या", "हा", "ही", "हे", "तो", "ती", "ते", "काय", "कधी", "कुठे", "कसे",
    "कोण", "का", "जे", "पण", "म्हणून", "नाही", "माहिती", "सांगा", "द्या",
}


def normalize_search_text(text: str) -> str:
    """Extract lowercase Latin + Devanagari tokens for Postgres `simple` tsvector indexing.

    Postgres regex `[^a-zA-Z0-9]+` strips Hindi/Marathi characters; doing Unicode tokenization
    in Python ensures exact keyword search works cleanly for English, Hindi, and Marathi.
    """
    tokens = _UNICODE_TOKEN_RE.findall((text or "").lower())
    return " ".join(t for t in tokens if t)


def build_multilingual_or_tsquery(query: str) -> str:
    """Build a safe OR-joined Postgres tsquery string supporting English, Hindi, and Marathi."""
    tokens = _UNICODE_TOKEN_RE.findall((query or "").lower())
    filtered = [t for t in tokens if len(t) >= 2 and t not in MULTILINGUAL_STOPWORDS]
    if not filtered:
        filtered = [t for t in tokens if len(t) >= 2]
    unique = list(dict.fromkeys(filtered))[:14]
    # Single-quote safety: tokens contain only word + Devanagari chars, never operators.
    return " | ".join(unique)


def compute_doc_chunk_hash(
    doc_id: int,
    page_number: int,
    section_heading: str,
    chunk_type: str,
    content: str,
) -> str:
    h = hashlib.sha256()
    h.update(f"{doc_id}\0{page_number}\0{section_heading}\0{chunk_type}\0{content}".encode("utf-8", errors="replace"))
    return h.hexdigest()


def _split_blocks(page_text: str) -> list[tuple[str, str]]:
    """Split a page's Markdown text into typed blocks: ('heading'|'table'|'paragraph', text)."""
    lines = page_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks: list[tuple[str, str]] = []
    i = 0

    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue

        heading_match = _HEADING_RE.match(line)
        if heading_match:
            blocks.append(("heading", heading_match.group(2).strip()))
            i += 1
            continue

        # Detect contiguous Markdown table block (header + separator + data rows).
        if _TABLE_ROW_RE.match(line) and (i + 1 < len(lines) and _TABLE_SEP_RE.match(lines[i + 1])):
            table_lines = [line, lines[i + 1]]
            i += 2
            while i < len(lines) and _TABLE_ROW_RE.match(lines[i]):
                table_lines.append(lines[i])
                i += 1
            blocks.append(("table", "\n".join(table_lines)))
            continue

        # Collect paragraph / list lines until blank line, heading, or table start.
        para_lines = []
        while i < len(lines):
            cur = lines[i]
            if not cur.strip():
                break
            if _HEADING_RE.match(cur):
                break
            if _TABLE_ROW_RE.match(cur) and (i + 1 < len(lines) and _TABLE_SEP_RE.match(lines[i + 1])):
                break
            para_lines.append(cur)
            i += 1
        blocks.append(("paragraph", "\n".join(para_lines)))

    return blocks


def _split_markdown_table(table_md: str, max_chars: int = MAX_TABLE_CHARS) -> list[str]:
    """Keep a Markdown table whole if possible; otherwise split by rows and REPEAT header + separator."""
    if len(table_md) <= max_chars:
        return [table_md]

    lines = [ln for ln in table_md.splitlines() if ln.strip()]
    if len(lines) <= 2:
        return [table_md]

    header_lines = lines[:2]
    header_block = "\n".join(header_lines)
    data_rows = lines[2:]

    parts: list[str] = []
    current_rows: list[str] = []
    current_len = len(header_block)

    for row in data_rows:
        row_len = len(row) + 1
        if current_rows and (current_len + row_len > max_chars):
            parts.append(header_block + "\n" + "\n".join(current_rows))
            current_rows = [row]
            current_len = len(header_block) + row_len
        else:
            current_rows.append(row)
            current_len += row_len

    if current_rows:
        parts.append(header_block + "\n" + "\n".join(current_rows))

    return parts


def _split_long_text(text: str, max_chars: int = MAX_CHUNK_CHARS, overlap: int = OVERLAP_CHARS) -> list[str]:
    if len(text) <= max_chars:
        return [text]

    parts: list[str] = []
    start = 0
    total = len(text)
    while start < total:
        end = min(total, start + max_chars)
        if end < total:
            # Prefer breaking on a sentence or whitespace boundary.
            cut = text.rfind("\n", start + max_chars // 2, end)
            if cut == -1:
                cut = text.rfind(". ", start + max_chars // 2, end)
            if cut == -1:
                cut = text.rfind("। ", start + max_chars // 2, end)
            if cut == -1:
                cut = text.rfind(" ", start + max_chars // 2, end)
            if cut != -1 and cut > start:
                end = cut + 1
        piece = text[start:end].strip()
        if piece:
            parts.append(piece)
        if end >= total:
            break
        start = max(start + 1, end - overlap)
    return parts


def chunk_document_page(
    *,
    doc_id: int,
    filename: str,
    page_number: int,
    page_text: str,
    initial_section: str = "",
) -> tuple[list[dict], str]:
    """Chunk one page by heading/paragraph with small overlap, keeping tables intact.

    Returns (chunks, ending_section_heading) so headings carry across page boundaries.
    """
    if not (page_text or "").strip():
        return [], initial_section

    blocks = _split_blocks(page_text)
    chunks: list[dict] = []
    current_section = initial_section.strip()
    buffer: list[str] = []
    buffer_len = 0

    def emit_chunk(content: str, chunk_type: str, section: str) -> None:
        cleaned = content.strip()
        if not cleaned:
            return
        search_source = f"{filename} {section} {cleaned}"
        chunks.append(
            {
                "doc_id": doc_id,
                "page_number": page_number,
                "section_heading": section[:240],
                "chunk_type": chunk_type,
                "content": cleaned,
                "search_text": normalize_search_text(search_source),
                "content_hash": compute_doc_chunk_hash(doc_id, page_number, section, chunk_type, cleaned),
            }
        )

    def flush_buffer(*, keep_overlap: bool) -> None:
        nonlocal buffer, buffer_len
        if not buffer:
            return
        combined = "\n\n".join(buffer).strip()
        if combined:
            for piece in _split_long_text(combined):
                emit_chunk(piece, "text", current_section)
            if keep_overlap and len(combined) > OVERLAP_CHARS:
                tail = combined[-OVERLAP_CHARS:].lstrip()
                # Start overlap cleanly on a word boundary.
                space_idx = tail.find(" ")
                if 0 < space_idx < 40:
                    tail = tail[space_idx + 1 :]
                buffer = [tail] if tail else []
                buffer_len = len(tail)
                return
        buffer = []
        buffer_len = 0

    for btype, btext in blocks:
        if btype == "heading":
            # Start a fresh chunk cleanly on headings without trailing overlap from previous section.
            flush_buffer(keep_overlap=False)
            current_section = btext
            buffer = [f"## {btext}"]
            buffer_len = len(buffer[0])
            continue

        if btype == "table":
            flush_buffer(keep_overlap=False)
            for table_part in _split_markdown_table(btext):
                emit_chunk(table_part, "table", current_section)
            continue

        # Regular paragraph / list block.
        if buffer_len and (buffer_len + len(btext) + 2 > MAX_CHUNK_CHARS):
            flush_buffer(keep_overlap=True)
        buffer.append(btext)
        buffer_len += len(btext) + 2

    flush_buffer(keep_overlap=False)
    return chunks, current_section
