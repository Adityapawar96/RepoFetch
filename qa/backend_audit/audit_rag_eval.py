"""Phase 3: Offline RAG quality & citation-bounds audit (zero Gemini/Neon API calls)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
EVAL_DIR = BACKEND_DIR / "eval"
REPOS_DIR = REPO_ROOT / "repos"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.documents.chunker import (  # noqa: E402
    build_multilingual_or_tsquery,
    chunk_document_page,
    normalize_search_text,
)
from app.documents.rag import is_summary_request  # noqa: E402


def summarize_saved_evals() -> list[dict]:
    summaries = []
    for p in sorted(EVAL_DIR.glob("results_*.json")):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        s = data.get("summary", {})
        summaries.append(
            {
                "file": p.name,
                "repo_id": s.get("repo_id"),
                "mode": s.get("mode"),
                "questions": s.get("total_questions"),
                "hit_at_1": s.get("hit_at_1"),
                "hit_at_3": s.get("hit_at_3"),
                "hit_at_k": s.get("hit_at_k"),
                "mrr": s.get("mrr"),
            }
        )
    return summaries


def check_local_repo_citation_line_bounds() -> dict:
    """Verify saved eval top_files line numbers actually exist inside local cloned repos if present."""
    checked = 0
    out_of_bounds = []
    missing_repos = []
    mapping = {
        "results_proshop_after_vector.json": REPOS_DIR / "bradtraversy__proshop-v2",
        "results_proshop_after_hybrid.json": REPOS_DIR / "bradtraversy__proshop-v2",
        "results_proshop_rerank.json": REPOS_DIR / "bradtraversy__proshop-v2",
    }
    for fname, repo_dir in mapping.items():
        path = EVAL_DIR / fname
        if not path.exists():
            continue
        if not repo_dir.exists():
            missing_repos.append(str(repo_dir.name))
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        for q in data.get("results", []):
            for tf in q.get("top_files", []):
                fp = repo_dir / tf["file_path"]
                if not fp.is_file():
                    continue
                total_lines = len(fp.read_text(encoding="utf-8", errors="replace").splitlines())
                checked += 1
                if tf["start_line"] < 1 or tf["end_line"] < tf["start_line"] or tf["end_line"] > total_lines:
                    out_of_bounds.append(
                        {"eval": fname, "file": tf["file_path"], "start": tf["start_line"], "end": tf["end_line"], "file_lines": total_lines}
                    )
    return {"checked_citations": checked, "out_of_bounds": out_of_bounds, "missing_local_repos": sorted(set(missing_repos))}


def test_multilingual_document_pipeline_offline() -> dict:
    samples = {
        "english": {
            "text": "# Annual Report\n\nTotal revenue reached 42 crore in FY26.\n\n| Region | Growth |\n| --- | --- |\n| West | 18% |\n| South | 22% |",
            "query": "What was the total revenue in FY26?",
            "expect_token": "revenue",
        },
        "hindi": {
            "text": "# वार्षिक रिपोर्ट\n\nकुल राजस्व 42 करोड़ रुपये रहा। अंतिम तिथि 31 मार्च है।",
            "query": "इस रिपोर्ट में कुल राजस्व कितना है?",
            "expect_token": "राजस्व",
        },
        "marathi": {
            "text": "# अर्जाची माहिती\n\nअर्जाची अंतिम तारीख 15 मे आहे. शुल्क 500 रुपये आहे.",
            "query": "अर्जाची अंतिम तारीख कोणती आहे?",
            "expect_token": "तारीख",
        },
    }
    results = {}
    for lang, item in samples.items():
        chunks, ending_section = chunk_document_page(
            doc_id=1,
            filename=f"{lang}.pdf",
            page_number=1,
            page_text=item["text"],
        )
        tsq = build_multilingual_or_tsquery(item["query"])
        all_search_text = " ".join(c["search_text"] for c in chunks)
        norm_ok = item["expect_token"].lower() in all_search_text and item["expect_token"].lower() in tsq
        results[lang] = {
            "chunk_count": len(chunks),
            "ending_section": ending_section,
            "chunk_types": [c["chunk_type"] for c in chunks],
            "tsquery": tsq,
            "token_overlap_match": norm_ok,
        }
    results["summary_detection"] = {
        "en": is_summary_request("Summarize this document"),
        "hi": is_summary_request("इस दस्तावेज़ का सारांश बताएं"),
        "mr": is_summary_request("संपूर्ण कागदपत्राचे मुख्य मुद्दे सांगा"),
        "negative": is_summary_request("What is the fee on page 2?"),
    }
    return results


def main() -> None:
    report = {
        "saved_evals": summarize_saved_evals(),
        "drishti_unanswerable_count": sum(
            1
            for q in json.loads((EVAL_DIR / "drishti_questions.json").read_text(encoding="utf-8"))
            if str(q.get("expected_file", "")).upper() == "NONE"
        ),
        "proshop_unanswerable_count": sum(
            1
            for q in json.loads((EVAL_DIR / "proshop_questions.json").read_text(encoding="utf-8"))
            if str(q.get("expected_file", "")).upper() == "NONE"
        ),
        "citation_line_bounds": check_local_repo_citation_line_bounds(),
        "multilingual_offline": test_multilingual_document_pipeline_offline(),
    }
    out = REPO_ROOT / "qa" / "results" / "rag-audit.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
