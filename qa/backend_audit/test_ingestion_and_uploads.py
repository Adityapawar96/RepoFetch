"""Phase 2: Repo ingestion safety, path traversal, symlinks, and malicious file upload tests."""

from __future__ import annotations

import io
import os
import zipfile
from pathlib import Path

import pytest
from PIL import Image

from app.documents import extractor as doc_ext
from app.documents.validation import sanitize_filename, validate_upload
from app.ingestion import file_filter, git_loader
from app.schema import _read_disk_context


MALICIOUS_URLS = [
    "file:///etc/passwd",
    "file://C:/Windows/System32/config/SAM",
    "git@github.com:owner/repo.git",
    "ssh://git@github.com/owner/repo.git",
    "http://github.com/owner/repo",
    "https://evil.com/github.com/owner/repo",
    "https://github.com.evil.com/owner/repo",
    "https://127.0.0.1:8000/owner/repo",
    "https://169.254.169.254/latest/meta-data/",
    "https://github.com/owner/repo;rm -rf /",
    "https://github.com/owner/repo && id",
    "https://github.com/owner/repo\n--upload-pack=evil",
    "https://github.com/../repo",
    "https://github.com/owner/..",
    "https://github.com/owner/foo..bar",
    "https://github.com/owner/repo?token=abc",
    "https://github.com/owner/repo#fragment",
    "https://user:pass@github.com/owner/repo",
    "--upload-pack=evil",
    "-c core.sshCommand=evil",
]


@pytest.mark.parametrize("bad_url", MALICIOUS_URLS)
def test_malicious_github_urls_rejected(bad_url):
    with pytest.raises(ValueError):
        git_loader.parse_github_url(bad_url)


def test_ingest_url_enforces_max_length():
    """L-2: IngestRequest.url rejects URLs longer than 300 chars."""
    from pydantic import ValidationError
    from app.main import IngestRequest

    with pytest.raises(ValidationError):
        IngestRequest(url="https://github.com/acme/" + "a" * 300)
    ok = IngestRequest(url="https://github.com/acme/demo")
    assert ok.url == "https://github.com/acme/demo"


def test_git_loader_normalizes_url_case_and_shares_lock():
    """L-1: Owner/Repo and owner/repo normalize to the same canonical URL, owner, name, and lock."""
    assert git_loader.parse_github_url("https://github.com/Owner/Repo") == (
        "https://github.com/owner/repo",
        "owner",
        "repo",
    )
    assert git_loader.parse_github_url("https://github.com/Owner/Repo") == git_loader.parse_github_url(
        "https://github.com/owner/repo"
    )
    l1 = git_loader._get_repo_lock("Owner__Repo")
    l2 = git_loader._get_repo_lock("owner__repo")
    assert l1 is l2


def test_enforce_repo_limits_counts_git_directory_and_preflights(tmp_path: Path):
    """M-5: .git directory bytes count toward MAX_REPO_BYTES, and preflight rejects oversized repos before clone."""
    from unittest.mock import MagicMock, patch

    git_dir = tmp_path / ".git" / "objects"
    git_dir.mkdir(parents=True)
    # 2 MB inside .git, only 2 bytes in working tree
    (git_dir / "pack-big.pack").write_bytes(b"X" * (2 * 1024 * 1024))
    (tmp_path / "README.md").write_text("hi", encoding="utf-8")

    with pytest.raises(ValueError, match="size limit"):
        git_loader._enforce_repo_limits(tmp_path, max_bytes=1 * 1024 * 1024, max_files=100)

    # Pre-clone GitHub API check rejects repos above limit before invoking git clone.
    fake_resp = MagicMock()
    fake_resp.read.return_value = b'{"size": 500000}'  # 500,000 KB (~488 MB)
    fake_resp.__enter__.return_value = fake_resp
    with patch("urllib.request.urlopen", return_value=fake_resp):
        with pytest.raises(ValueError, match="size limit"):
            git_loader._check_github_repo_size_preflight("big", "repo", max_bytes=200 * 1024 * 1024)

    # In-flight clone monitor kills git and cleans up when directory crosses MAX_REPO_BYTES.
    killed = []

    class FakeProc:
        def __init__(self, dest: Path):
            self._polls = 0
            self.returncode = -9
            (dest / ".git").mkdir(parents=True, exist_ok=True)
            (dest / ".git" / "huge.pack").write_bytes(b"Z" * 4096)

        def poll(self):
            self._polls += 1
            return None if self._polls == 1 else self.returncode

        def kill(self):
            killed.append(True)

        def communicate(self):
            return "", ""

    with (
        patch.object(git_loader, "REPOS_DIR", tmp_path / "repos"),
        patch.object(git_loader, "MAX_REPO_BYTES", 1024),
        patch.object(git_loader, "_check_github_repo_size_preflight"),
        patch.object(git_loader.subprocess, "Popen", side_effect=lambda cmd, **_kw: FakeProc(Path(cmd[-1]))),
    ):
        with pytest.raises(ValueError, match="size limit"):
            git_loader.clone_repository("https://github.com/acme/inflight")
    assert killed == [True]
    assert not (tmp_path / "repos" / "acme__inflight").exists()


def test_read_disk_context_blocks_path_traversal(tmp_path: Path, monkeypatch):
    from app import schema as schema_mod

    monkeypatch.setattr(schema_mod, "REPOS_DIR", tmp_path)
    repo_dir = tmp_path / "acme__demo"
    repo_dir.mkdir()
    (repo_dir / "safe.py").write_text("line1\nline2\n", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("TOP_SECRET", encoding="utf-8")

    assert _read_disk_context("acme", "demo", "../secret.txt", 1, 1, 5) is None
    assert _read_disk_context("acme", "demo", "..\\secret.txt", 1, 1, 5) is None
    assert _read_disk_context("acme", "demo", str(tmp_path / "secret.txt"), 1, 1, 5) is None
    assert _read_disk_context("..", "demo", "safe.py", 1, 1, 5) is None
    assert _read_disk_context("acme/sub", "demo", "safe.py", 1, 1, 5) is None
    ok = _read_disk_context("acme", "demo", "safe.py", 1, 1, 5)
    assert ok is not None and "line1" in ok[2]


def test_file_filter_skips_secrets_and_allows_env_example(tmp_path: Path):
    (tmp_path / ".env").write_text("SECRET=123", encoding="utf-8")
    (tmp_path / ".env.local").write_text("SECRET=456", encoding="utf-8")
    (tmp_path / ".env.example").write_text("SECRET=placeholder", encoding="utf-8")
    (tmp_path / "id_rsa").write_text("-----BEGIN RSA PRIVATE KEY-----", encoding="utf-8")
    (tmp_path / "cert.pem").write_text("pem", encoding="utf-8")
    (tmp_path / "app.min.js").write_text("var a=1;", encoding="utf-8")
    (tmp_path / "package-lock.json").write_text("{}", encoding="utf-8")
    (tmp_path / "main.py").write_text("print('ok')\n", encoding="utf-8")
    (tmp_path / ".agents").mkdir()
    (tmp_path / ".agents" / "skill.md").write_text("ignore", encoding="utf-8")

    scan = file_filter.scan_repository(tmp_path)
    kept = {f.rel_path for f in scan.files}
    assert kept == {".env.example", "main.py"}


def test_file_filter_skips_symlink_if_supported(tmp_path: Path):
    outside = tmp_path / "outside.py"
    outside.write_text("SECRET = 'nope'", encoding="utf-8")
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "real.py").write_text("x = 1", encoding="utf-8")
    link = repo / "escape.py"
    try:
        os.symlink(outside, link)
    except OSError:
        pytest.skip("OS does not allow creating symlinks without privilege")

    scan = file_filter.scan_repository(repo)
    assert {f.rel_path for f in scan.files} == {"real.py"}
    assert scan.skipped_summary.get("symlink", 0) >= 1


def test_upload_validation_blocks_fake_mime_and_traversal_names():
    # Fake PDF (actually EXE MZ header)
    with pytest.raises(ValueError):
        validate_upload("invoice.pdf", b"MZ\x90\x00\x03\x00\x00\x00")

    # Fake DOCX (generic zip missing word/document.xml)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("evil.sh", "echo pwned")
    with pytest.raises(ValueError):
        validate_upload("notes.docx", buf.getvalue())

    # GIF renamed PNG
    with pytest.raises(ValueError):
        validate_upload("pic.png", b"GIF89a\x01\x00\x01\x00")

    # Path traversal & header injection in filename
    assert sanitize_filename("../../etc/passwd.pdf") == "passwd.pdf"
    assert sanitize_filename("..\\..\\evil.pdf") == "evil.pdf"
    assert "\r" not in sanitize_filename('bad\r\nname";x.pdf')
    assert '"' not in sanitize_filename('bad"name.pdf')
    assert ";" not in sanitize_filename("bad;name.pdf")


def test_upload_polyglots_and_html_as_txt_accepted_behavior():
    # HTML/JS uploaded as .txt passes because it is valid UTF-8 text
    v_html = validate_upload("page.html", b"<script>alert(1)</script>")
    assert v_html.file_ext == "txt"
    assert v_html.filename.endswith(".txt")
    assert v_html.mime_type == "text/plain"

    # Real PDF + trailing HTML payload passes structure check (mitigated by attachment + nosniff)
    import pymupdf

    pdf_doc = pymupdf.open()
    pdf_doc.new_page()
    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()
    v_pdf = validate_upload("poly.pdf", pdf_bytes + b"\n<html><script>alert(1)</script></html>")
    assert v_pdf.file_ext == "pdf"

    # Real PNG + appended ZIP payload passes magic-byte/header check (mitigated by attachment + nosniff)
    png_buf = io.BytesIO()
    Image.new("RGB", (1, 1), (255, 255, 255)).save(png_buf, format="PNG")
    v_png = validate_upload("poly.png", png_buf.getvalue() + b"PK\x03\x04trailing")
    assert v_png.file_ext == "png"


def test_docx_zip_bomb_and_ratio_rejected():
    """M-1: validate_upload rejects DOCX archives exceeding uncompressed size or expansion ratio limits."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<w:document/>")
        # 5 MB of zeros compresses to ~5 KB (~1000x ratio)
        zf.writestr("word/bomb.xml", b"0" * (5 * 1024 * 1024))
    compressed = buf.getvalue()
    assert len(compressed) < 50_000
    with pytest.raises(ValueError, match="DOCX|archive|compressed|ratio|large"):
        validate_upload("bomb.docx", compressed)


def test_oversized_image_pixel_bomb_rejected():
    """M-1: Images exceeding MAX_IMAGE_PIXELS (25 MP) are rejected before full decompression."""
    assert Image.MAX_IMAGE_PIXELS is not None and Image.MAX_IMAGE_PIXELS <= 25_000_000
    # 5500 x 5500 = 30.25 MP > 25 MP cap (tiny PNG on disk because solid white)
    old_cap = Image.MAX_IMAGE_PIXELS
    try:
        Image.MAX_IMAGE_PIXELS = None
        img = Image.new("L", (5500, 5500), color=255)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        bomb_png = buf.getvalue()
    finally:
        Image.MAX_IMAGE_PIXELS = old_cap

    with pytest.raises(ValueError, match="resolution|pixel|large|dimensions"):
        validate_upload("huge.png", bomb_png)
    with pytest.raises(ValueError, match="resolution|pixel|large|dimensions"):
        doc_ext._normalize_image_bytes(bomb_png)


def test_encrypted_and_corrupt_pdfs_rejected_at_upload():
    """M-2: Reject corrupt, empty-page, and password-protected PDFs at upload time with clear messages."""
    import pymupdf

    # 1. Corrupt PDF rejected at upload
    with pytest.raises(ValueError, match="corrupted|unreadable"):
        validate_upload("corrupt.pdf", b"%PDF-1.4\ngarbage-not-a-real-pdf")

    # 2. Encrypted PDF rejected at upload AND in extractor
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Top secret encrypted text that should require password.")
    enc_bytes = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="secret123", owner_pw="owner123")
    doc.close()

    with pytest.raises(ValueError, match="password|Password"):
        validate_upload("locked.pdf", enc_bytes)
    with pytest.raises(ValueError, match="password|Password"):
        doc_ext.inspect_and_extract_pages(enc_bytes, "pdf", max_pages=100)


def test_oversized_image_dimension_normalization():
    # A small-bytes high-resolution PNG (e.g. 6000x6000) is accepted and downscaled to <=1800px
    # Still uses significant uncompressed RAM during Image.open -> risks OOM on 512 MB free tier if 12000x12000.
    img = Image.new("RGB", (2400, 2400), color=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    raw = buf.getvalue()
    norm_bytes, mime = doc_ext._normalize_image_bytes(raw)
    assert mime == "image/png"
    with Image.open(io.BytesIO(norm_bytes)) as out:
        assert max(out.size) == 1800


def test_parser_trailing_newline_does_not_add_extra_line(tmp_path: Path):
    """M-4: Trailing EOF newline must not inflate chunk end_line by +1."""
    from app.ingestion.parser import parse_file_to_chunks

    sample = tmp_path / "sample.py"
    sample.write_text("x = 1\ndef greet():\n    return 'hi'\n", encoding="utf-8")
    chunks = parse_file_to_chunks("sample.py", sample, "python")
    assert chunks
    assert max(c["end_line"] for c in chunks) == 3

    md = tmp_path / "README.md"
    md.write_text("# Title\n\nBody line\n", encoding="utf-8")
    md_chunks = parse_file_to_chunks("README.md", md, "markdown")
    assert md_chunks
    assert max(c["end_line"] for c in md_chunks) == 3
