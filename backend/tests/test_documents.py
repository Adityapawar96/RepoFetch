"""Unit tests for the Documents package (validation, OCR heuristics, chunking, Devanagari FTS, summary detection)."""

import io
import unittest
import zipfile
from unittest.mock import MagicMock, patch

from docx import Document as DocxDocument

from app.documents.chunker import (
    build_multilingual_or_tsquery,
    chunk_document_page,
    normalize_search_text,
)
from app.documents.extractor import (
    assess_text_layer,
    inspect_and_extract_pages,
    is_daily_quota_error,
    ocr_image_with_gemini,
    render_single_pdf_page_png,
)
from app.documents.rag import is_summary_request
from app.documents.schema import save_extracted_pages_batch
from app.documents.validation import detect_real_file_type, validate_upload
from app.embeddings import _embed_with_retry


def _make_tiny_docx() -> bytes:
    d = DocxDocument()
    d.add_heading("Budget Plan", level=1)
    d.add_paragraph("Approved budget is Rs 4,50,000.")
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


class TestDocumentValidation(unittest.TestCase):
    def test_detects_real_signatures_not_extensions(self):
        import pymupdf
        from PIL import Image

        pdf_doc = pymupdf.open()
        pdf_doc.new_page()
        pdf_bytes = pdf_doc.tobytes()
        pdf_doc.close()

        png_buf = io.BytesIO()
        Image.new("RGB", (1, 1), (255, 255, 255)).save(png_buf, format="PNG")
        jpg_buf = io.BytesIO()
        Image.new("RGB", (1, 1), (255, 255, 255)).save(jpg_buf, format="JPEG")

        self.assertEqual(detect_real_file_type(pdf_bytes), ("pdf", "application/pdf"))
        self.assertEqual(detect_real_file_type(png_buf.getvalue()), ("png", "image/png"))
        self.assertEqual(detect_real_file_type(jpg_buf.getvalue()), ("jpg", "image/jpeg"))
        self.assertEqual(detect_real_file_type(_make_tiny_docx())[0], "docx")
        self.assertEqual(detect_real_file_type("नमस्कार जग\nPlain text".encode("utf-8"))[0], "txt")

    def test_rejects_disguised_binary_and_fake_zip(self):
        with self.assertRaises(ValueError):
            validate_upload("evil.pdf", b"MZ\x90\x00\x03\x00\x00\x00binary")
        fake_zip = io.BytesIO()
        with zipfile.ZipFile(fake_zip, "w") as zf:
            zf.writestr("random.txt", "not a docx")
        with self.assertRaises(ValueError):
            validate_upload("fake.docx", fake_zip.getvalue())

    def test_enforces_size_and_empty_limits(self):
        with self.assertRaises(ValueError):
            validate_upload("empty.txt", b"")
        with self.assertRaises(ValueError):
            validate_upload("big.txt", b"a" * 2048, max_bytes=1024)


class TestTextLayerAssessment(unittest.TestCase):
    def test_good_english_and_marathi_text_use_text_layer(self):
        ok_en, _ = assess_text_layer("This quarterly report summarizes total revenue across four regional offices in 2026.")
        self.assertTrue(ok_en)
        ok_mr, _ = assess_text_layer("हा वार्षिक अहवाल २०२६ मधील सर्व विभागांचा खर्च आणि उत्पन्न दाखवतो.")
        self.assertTrue(ok_mr)

    def test_short_or_garbled_pages_trigger_ocr(self):
        self.assertFalse(assess_text_layer("Page 1")[0])
        self.assertFalse(assess_text_layer("\ufffd" * 20 + "abcde" * 10)[0])
        self.assertFalse(assess_text_layer("(cid:12) (cid:45) (cid:99) hello world " * 4)[0])


class TestDocumentChunkerAndSearch(unittest.TestCase):
    def test_table_kept_whole_and_header_repeated_when_split(self):
        # Small table stays in 1 table chunk.
        small_md = "## Pricing\n\n| Item | Price |\n| --- | --- |\n| Widget | 100 |\n| Gadget | 250 |\n"
        chunks, sec = chunk_document_page(doc_id=1, filename="p.pdf", page_number=1, page_text=small_md)
        self.assertEqual(sec, "Pricing")
        table_chunks = [c for c in chunks if c["chunk_type"] == "table"]
        self.assertEqual(len(table_chunks), 1)
        self.assertIn("Widget", table_chunks[0]["content"])
        self.assertIn("Gadget", table_chunks[0]["content"])

        # Huge table splits across multiple chunks, repeating header row + separator in every chunk.
        rows = "\n".join(f"| Item {i:03d} | Rs {i * 100} | Description padding text to exceed table chunk limit cleanly |" for i in range(80))
        big_md = "## Inventory\n\n| Item | Cost | Notes |\n| --- | --- | --- |\n" + rows
        big_chunks, _ = chunk_document_page(doc_id=1, filename="big.pdf", page_number=2, page_text=big_md)
        split_tables = [c for c in big_chunks if c["chunk_type"] == "table"]
        self.assertGreater(len(split_tables), 1)
        for tc in split_tables:
            lines = tc["content"].splitlines()
            self.assertEqual(lines[0], "| Item | Cost | Notes |")
            self.assertEqual(lines[1], "| --- | --- | --- |")

    def test_devanagari_tokenization_preserves_hindi_and_marathi_words(self):
        norm = normalize_search_text("अहवाल २०२६: पाणीपुरवठा योजना आणि Budget 450")
        self.assertIn("अहवाल", norm)
        self.assertIn("पाणीपुरवठा", norm)
        self.assertIn("budget", norm)
        tsq = build_multilingual_or_tsquery("पाणीपुरवठा योजनेचा खर्च काय आहे?")
        self.assertIn("पाणीपुरवठा", tsq)
        self.assertNotIn("आहे", tsq)

    def test_summary_detection_english_and_marathi(self):
        self.assertTrue(is_summary_request("Summarise this document"))
        self.assertTrue(is_summary_request("Give me a quick overview of all pages"))
        self.assertTrue(is_summary_request("या दस्तऐवजाचा सारांश द्या"))
        self.assertFalse(is_summary_request("What is the invoice due date?"))


class TestEmbeddingRetry(unittest.TestCase):
    def test_daily_quota_fails_fast_without_sleeping(self):
        client = MagicMock()
        client.models.embed_content.side_effect = RuntimeError(
            "429 RESOURCE_EXHAUSTED: EmbedContentRequestsPerDayPerProjectPerModel-FreeTier. Retry in 17h35m."
        )
        with patch("app.embeddings.time.sleep") as sleep_mock:
            with self.assertRaises(RuntimeError):
                _embed_with_retry(client, ["hello"], task_type="RETRIEVAL_QUERY")
        self.assertEqual(client.models.embed_content.call_count, 1)
        sleep_mock.assert_not_called()

    def test_ocr_daily_quota_fails_fast_without_sleeping(self):
        self.assertTrue(is_daily_quota_error("429 PerDay quota exceeded"))
        self.assertTrue(is_daily_quota_error("Please retry in 14h20m"))
        self.assertFalse(is_daily_quota_error("429 retry in 12s"))

        fake_client = MagicMock()
        fake_client.models.generate_content.side_effect = RuntimeError(
            "429 RESOURCE_EXHAUSTED: Requests per day exceeded. Retry in 12h."
        )
        with (
            patch("app.documents.extractor.get_gemini_api_key", return_value="k"),
            patch("app.documents.extractor.genai.Client", return_value=fake_client),
            patch("app.documents.extractor.time.sleep") as sleep_mock,
        ):
            with self.assertRaises(RuntimeError):
                ocr_image_with_gemini(b"\x89PNG\r\n\x1a\nfake", "image/png")
        self.assertEqual(fake_client.models.generate_content.call_count, 1)
        sleep_mock.assert_not_called()


class TestZeroLossPdfSpeedups(unittest.TestCase):
    def test_lazy_png_and_zero_loss_ocr_gate(self):
        import pymupdf as fitz

        pdf = fitz.open()
        # Page 1: long clean text layer -> lazy PNG (image_bytes=None), no OCR.
        p1 = pdf.new_page()
        p1.insert_text((40, 60), "This is a clean textbook paragraph with plenty of readable English text for extraction.")
        # Page 2: short pure-text title slide (zero images, zero drawings) -> no OCR, lazy PNG.
        p2 = pdf.new_page()
        p2.insert_text((40, 60), "Chapter 1")
        # Page 3: completely blank -> no OCR, warning recorded.
        pdf.new_page()
        # Page 4: short text WITH vector drawing -> MUST still run OCR and render PNG upfront!
        p4 = pdf.new_page()
        p4.insert_text((40, 60), "Fig 1")
        p4.draw_rect(fitz.Rect(40, 90, 200, 180))
        raw = pdf.tobytes()
        pdf.close()

        pages = inspect_and_extract_pages(raw, "pdf", max_pages=10)
        self.assertEqual(len(pages), 4)

        self.assertFalse(pages[0].needs_ocr)
        self.assertIsNone(pages[0].image_bytes)
        self.assertTrue(pages[0].has_preview)

        self.assertFalse(pages[1].needs_ocr)
        self.assertEqual(pages[1].text, "Chapter 1")
        self.assertIsNone(pages[1].image_bytes)

        self.assertFalse(pages[2].needs_ocr)
        self.assertEqual(pages[2].text, "")
        self.assertTrue(any("Blank page" in w for w in pages[2].warnings))

        self.assertTrue(pages[3].needs_ocr)
        self.assertIsNotNone(pages[3].image_bytes)
        self.assertTrue(pages[3].image_bytes.startswith(b"\x89PNG\r\n\x1a\n"))

        # On-demand rendering produces valid PNG for lazy clean text page 1.
        lazy_png = render_single_pdf_page_png(raw, 1)
        self.assertTrue(lazy_png.startswith(b"\x89PNG\r\n\x1a\n"))

    def test_save_extracted_pages_batch_uses_single_connection(self):
        cur = MagicMock()
        conn = MagicMock()
        conn.cursor.return_value.__enter__.return_value = cur
        cm = MagicMock()
        cm.__enter__.return_value = conn

        with patch("app.documents.schema.get_user_connection", return_value=cm) as get_conn_mock:
            save_extracted_pages_batch(
                "user-1",
                42,
                [
                    {"page_number": 1, "extracted_text": "hello", "method": "text", "warnings": [], "ocr_done": True, "has_image": True},
                    {"page_number": 2, "extracted_text": "", "method": "ocr", "warnings": [], "ocr_done": False, "has_image": True},
                ],
                [(2, "image/png", b"\x89PNGdata")],
                page_count=2,
                ocr_total=1,
                warnings=[],
            )
        self.assertEqual(get_conn_mock.call_count, 1)
        self.assertEqual(cur.executemany.call_count, 2)
        self.assertEqual(cur.execute.call_count, 1)


if __name__ == "__main__":
    unittest.main()
