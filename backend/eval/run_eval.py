"""Phase 6 retrieval evaluation script (reused in Phase 7 for fair comparisons).

Usage (from e:\\RepoFetch\\backend):
    python -m eval.run_eval --repo-id 1 --questions eval/questions.json --mode vector --top-k 5 --out eval/results_vector.json

Metrics reported:
- Hit@1: fraction of questions where the expected file is ranked #1.
- Hit@3: fraction of questions where the expected file appears in the top 3.
- Hit@K: fraction of questions where the expected file appears in the top K.
- MRR (Mean Reciprocal Rank): average of 1 / rank (1.0 = always #1, 0.0 = never found).
"""

import argparse
import json
import sys
import time
from pathlib import Path

from app.reranker import rerank_chunks
from app.search import hybrid_search, vector_search


def _normalize_path(path: str) -> str:
    return path.strip().replace("\\", "/").lstrip("./")


def _get_expected_files(item: dict) -> list[str]:
    if "expected_files" in item and isinstance(item["expected_files"], list):
        return [_normalize_path(p) for p in item["expected_files"] if str(p).strip()]
    single = str(item.get("expected_file", "")).strip()
    return [_normalize_path(single)] if single else []


def _retrieve(repo_id: int, query: str, mode: str, top_k: int) -> list[dict]:
    """Dispatch retrieval mode across vector, hybrid (RRF), and hybrid_rerank."""
    if mode == "vector":
        return vector_search(repo_id, query, top_k=top_k)
    if mode == "hybrid":
        return hybrid_search(repo_id, query, top_k=top_k, candidate_k=20)
    if mode == "hybrid_rerank":
        candidates = hybrid_search(repo_id, query, top_k=15, candidate_k=25)
        return rerank_chunks(query, candidates, top_k=top_k)
    raise ValueError(f"Unsupported mode '{mode}'. Choose: vector, hybrid, hybrid_rerank.")


def evaluate(
    *,
    repo_id: int,
    questions_path: Path,
    mode: str = "vector",
    top_k: int = 5,
    delay: float = 0.7,
    out_path: Path | None = None,
) -> dict:
    raw_items = json.loads(questions_path.read_text(encoding="utf-8"))
    if not isinstance(raw_items, list):
        raise ValueError("Questions file must be a JSON array.")

    valid_items = []
    skipped = 0
    unanswerable_items = []
    for idx, item in enumerate(raw_items, start=1):
        q = str(item.get("question", "")).strip()
        expected = _get_expected_files(item)
        if not q or not expected:
            skipped += 1
            continue
        if len(expected) == 1 and expected[0].upper() == "NONE":
            unanswerable_items.append({"id": item.get("id", idx), "question": q})
            continue
        valid_items.append(
            {
                "id": item.get("id", idx),
                "question": q,
                "expected_files": expected,
                "expected_answer": item.get("expected_answer", ""),
            }
        )

    if not valid_items:
        raise ValueError(
            "No complete questions found. Fill in both 'question' and 'expected_file' in your JSON file."
        )

    print(
        f"Evaluating {len(valid_items)} answerable questions "
        f"(skipped {skipped} blank, {len(unanswerable_items)} NONE/unanswerable) "
        f"| repo_id={repo_id} | mode={mode} | top_k={top_k}"
    )

    hits_at_1 = 0
    hits_at_3 = 0
    hits_at_k = 0
    reciprocal_ranks: list[float] = []
    per_question: list[dict] = []

    for pos, item in enumerate(valid_items, start=1):
        results = _retrieve(repo_id, item["question"], mode, top_k)
        retrieved_files = [_normalize_path(r["file_path"]) for r in results]
        expected_set = set(item["expected_files"])

        first_rank = None
        for rank, fpath in enumerate(retrieved_files, start=1):
            if fpath in expected_set:
                first_rank = rank
                break

        hit_1 = first_rank == 1
        hit_3 = first_rank is not None and first_rank <= 3
        hit_k = first_rank is not None and first_rank <= top_k
        rr = (1.0 / first_rank) if first_rank is not None else 0.0

        hits_at_1 += int(hit_1)
        hits_at_3 += int(hit_3)
        hits_at_k += int(hit_k)
        reciprocal_ranks.append(rr)

        status = f"RANK {first_rank}" if first_rank is not None else "MISS"
        print(f"  [{pos:>2}/{len(valid_items)}] {status:<7} | Q{item['id']}: {item['question'][:65]}")

        per_question.append(
            {
                "id": item["id"],
                "question": item["question"],
                "expected_files": item["expected_files"],
                "first_hit_rank": first_rank,
                "reciprocal_rank": round(rr, 4),
                "top_files": [
                    {
                        "rank": i,
                        "file_path": r["file_path"],
                        "symbol_name": r["symbol_name"],
                        "start_line": r["start_line"],
                        "end_line": r["end_line"],
                        "score": r["score"],
                    }
                    for i, r in enumerate(results, start=1)
                ],
            }
        )

        # Polite delay keeps query embeddings well under Gemini free-tier RPM limits.
        if pos < len(valid_items) and delay > 0:
            time.sleep(delay)

    total = len(valid_items)
    summary = {
        "repo_id": repo_id,
        "mode": mode,
        "top_k": top_k,
        "total_questions": total,
        "skipped_blank": skipped,
        "hit_at_1": round(hits_at_1 / total, 4),
        "hit_at_3": round(hits_at_3 / total, 4),
        "hit_at_k": round(hits_at_k / total, 4),
        "mrr": round(sum(reciprocal_ranks) / total, 4),
    }

    report = {"summary": summary, "results": per_question}

    print("\n--- Summary ---")
    print(f"Hit@1 : {summary['hit_at_1'] * 100:.1f}% ({hits_at_1}/{total})")
    print(f"Hit@3 : {summary['hit_at_3'] * 100:.1f}% ({hits_at_3}/{total})")
    print(f"Hit@{top_k} : {summary['hit_at_k'] * 100:.1f}% ({hits_at_k}/{total})")
    print(f"MRR   : {summary['mrr']:.4f}")

    if out_path is not None:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"Saved detailed results to {out_path}")

    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate RepoFetch file retrieval accuracy.")
    parser.add_argument("--repo-id", type=int, required=True, help="Ingested repository ID")
    parser.add_argument("--questions", type=Path, required=True, help="Path to questions JSON file")
    parser.add_argument("--mode", type=str, default="vector", help="Retrieval mode (default: vector)")
    parser.add_argument("--top-k", type=int, default=5, help="Number of chunks to retrieve per question")
    parser.add_argument("--delay", type=float, default=0.7, help="Seconds to wait between queries")
    parser.add_argument("--out", type=Path, default=None, help="Optional path to save JSON report")
    args = parser.parse_args()

    try:
        evaluate(
            repo_id=args.repo_id,
            questions_path=args.questions,
            mode=args.mode,
            top_k=args.top_k,
            delay=args.delay,
            out_path=args.out,
        )
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
