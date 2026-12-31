"""Real file-type validation (magic bytes) and safe filename sanitization for uploads."""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from app.config import get_max_doc_bytes

MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024  # 50 MB expanded cap
MAX_DOCX_EXPANSION_RATIO = 50
MAX_DOCX_ENTRIES = 2000
MAX_IMAGE_PIXELS = 25_000_000  # 25 MP cap safe for 512 MB RAM containers

# Enforce process-wide Pillow decompression bomb cap (rejects >2x automatically; explicit check rejects >1x).
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

ALLOWED_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "png": "image/png",
    "jpg": "image/jpeg",
    "txt": "text/plain",
}

_SAFE_NAME_RE = re.compile(r"[^\w.\- ()\u0900-\u097F]+", re.UNICODE)


@dataclass(frozen=True)
class ValidatedUpload:
    filename: str
    file_ext: str
    mime_type: str
    size_bytes: int


def sanitize_filename(raw_name: str | None) -> str:
    """Keep a clean, readable display name (supporting Devanagari) while stripping paths/control chars."""
    base = Path((raw_name or "document").replace("\\", "/")).name.strip()
    base = _SAFE_NAME_RE.sub("_", base)
    base = re.sub(r"\s+", " ", base).strip(" ._")
    if not base:
        return "document"
    return base[:160]


def _validate_docx_archive(data: bytes) -> bool:
    """Validate DOCX structure AND enforce entry count, expanded size, and compression ratio caps."""
    if not data.startswith(b"PK\x03\x04"):
        return False
    compressed_size = max(1, len(data))
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
            if len(infos) > MAX_DOCX_ENTRIES:
                raise ValueError(f"DOCX archive contains too many entries (maximum {MAX_DOCX_ENTRIES}).")
            total_uncompressed = 0
            names = set()
            for info in infos:
                names.add(info.filename)
                if info.file_size < 0:
                    raise ValueError("DOCX archive metadata is invalid.")
                total_uncompressed += info.file_size
                if total_uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES:
                    limit_mb = MAX_DOCX_UNCOMPRESSED_BYTES // (1024 * 1024)
                    raise ValueError(f"DOCX expanded content exceeds the {limit_mb} MB limit.")
            if (total_uncompressed / compressed_size) > MAX_DOCX_EXPANSION_RATIO:
                raise ValueError("DOCX archive compression ratio is too high (possible zip bomb).")
            return "[Content_Types].xml" in names and "word/document.xml" in names
    except (zipfile.BadZipFile, OSError):
        return False


def _validate_pdf_structure(data: bytes) -> None:
    """Verify PDF parses cleanly, has at least one page, and is not encrypted/password-protected."""
    try:
        import pymupdf as fitz
    except ImportError:  # pragma: no cover
        import fitz  # type: ignore

    doc = None
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ValueError("This PDF appears corrupted or unreadable. Please re-export it and try again.") from exc
    try:
        if getattr(doc, "needs_pass", False) or getattr(doc, "is_encrypted", False):
            raise ValueError("Password-protected PDFs are not supported. Please remove the password and upload again.")
        if doc.page_count <= 0:
            raise ValueError("This PDF contains no pages.")
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("This PDF appears corrupted or unreadable. Please re-export it and try again.") from exc
    finally:
        if doc is not None:
            doc.close()


def _validate_image_dimensions(data: bytes) -> None:
    """Inspect image header without decoding full pixels and reject bombs over MAX_IMAGE_PIXELS."""
    try:
        with Image.open(io.BytesIO(data)) as img:
            w, h = img.size
    except Image.DecompressionBombError as exc:
        raise ValueError("Image resolution is too large (maximum 25 megapixels).") from exc
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError("Image file is corrupted or unreadable.") from exc
    if w <= 0 or h <= 0 or (w * h) > MAX_IMAGE_PIXELS:
        raise ValueError("Image resolution is too large (maximum 25 megapixels).")


def _is_valid_text(data: bytes) -> bool:
    if not data:
        return False
    # Reject NUL-heavy binaries (UTF-16 with BOM is allowed).
    has_utf16_bom = data.startswith(b"\xff\xfe") or data.startswith(b"\xfe\xff")
    if not has_utf16_bom and b"\x00" in data[:8192]:
        return False
    sample = data[:65536]
    if has_utf16_bom:
        try:
            sample.decode("utf-16")
            return True
        except UnicodeDecodeError:
            return False
    try:
        text = sample.decode("utf-8")
    except UnicodeDecodeError:
        return False
    # Reject text dominated by non-printable control characters.
    if not text.strip():
        return False
    ctrl = sum(1 for ch in text if ord(ch) < 32 and ch not in "\t\n\r")
    return (ctrl / max(1, len(text))) < 0.02


def detect_real_file_type(data: bytes) -> tuple[str, str]:
    """Inspect magic bytes / structure to determine real file type. Never trusts client MIME."""
    if data.startswith(b"%PDF-"):
        _validate_pdf_structure(data)
        return "pdf", ALLOWED_TYPES["pdf"]
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        _validate_image_dimensions(data)
        return "png", ALLOWED_TYPES["png"]
    if data.startswith(b"\xff\xd8\xff"):
        _validate_image_dimensions(data)
        return "jpg", ALLOWED_TYPES["jpg"]
    if data.startswith(b"PK\x03\x04"):
        if _validate_docx_archive(data):
            return "docx", ALLOWED_TYPES["docx"]
        raise ValueError("Unsupported ZIP/Office archive. Only DOCX documents are allowed.")
    if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        raise ValueError("Legacy .doc files are not supported. Please save as .docx or .pdf.")
    if data.startswith((b"GIF87a", b"GIF89a", b"RIFF", b"BM")):
        raise ValueError("Unsupported image format. Please upload PNG or JPG.")
    if _is_valid_text(data):
        return "txt", ALLOWED_TYPES["txt"]
    raise ValueError("Unsupported or corrupted file. Allowed types: PDF, DOCX, PNG, JPG, TXT.")


def validate_upload(filename: str | None, data: bytes, *, max_bytes: int | None = None) -> ValidatedUpload:
    """Validate size and real file signature of an uploaded document."""
    limit = get_max_doc_bytes() if max_bytes is None else max_bytes
    size = len(data)
    if size == 0:
        raise ValueError("Uploaded file is empty.")
    if size > limit:
        limit_mb = max(1, limit // (1024 * 1024))
        raise ValueError(f"File exceeds the {limit_mb} MB limit.")

    file_ext, mime_type = detect_real_file_type(data)
    clean_name = sanitize_filename(filename)
    if not clean_name.lower().endswith(f".{file_ext}") and not (
        file_ext == "jpg" and clean_name.lower().endswith(".jpeg")
    ):
        stem = Path(clean_name).stem or "document"
        clean_name = f"{stem}.{file_ext}"

    return ValidatedUpload(
        filename=clean_name,
        file_ext=file_ext,
        mime_type=mime_type,
        size_bytes=size,
    )
