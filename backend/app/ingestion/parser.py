"""Tree-sitter code splitter for JavaScript and JSX files.

Uses a LANGUAGE_CONFIG registry so other stacks (.ts, .tsx, .kt, .java, .cs, .py)
can be added later without changing the rest of the ingestion or RAG pipeline.
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import tree_sitter_javascript as tsjavascript
from tree_sitter import Language, Node, Parser


@dataclass(frozen=True)
class LanguageSpec:
    name: str
    get_language: Callable[[], Language]


def _load_js_language() -> Language:
    return Language(tsjavascript.language())


# Registry mapping file extensions to Tree-sitter grammars.
# To support another stack later (e.g. Android .kt/.java or .NET .cs), add an entry here.
LANGUAGE_CONFIG: dict[str, LanguageSpec] = {
    ".js": LanguageSpec(name="javascript", get_language=_load_js_language),
    ".jsx": LanguageSpec(name="jsx", get_language=_load_js_language),
}

_PARSER_CACHE: dict[str, Parser] = {}

MAX_CLASS_LINES = 150
FALLBACK_WINDOW_LINES = 100
FALLBACK_OVERLAP_LINES = 15


def _get_parser(extension: str) -> Parser | None:
    spec = LANGUAGE_CONFIG.get(extension.lower())
    if not spec:
        return None
    if spec.name not in _PARSER_CACHE:
        _PARSER_CACHE[spec.name] = Parser(spec.get_language())
    return _PARSER_CACHE[spec.name]


def _node_text(node: Node, source_bytes: bytes) -> str:
    return source_bytes[node.start_byte : node.end_byte].decode("utf-8", errors="replace")


def _make_chunk(
    *,
    file_path: str,
    symbol_name: str,
    chunk_type: str,
    start_line: int,
    end_line: int,
    lines: list[str],
) -> dict | None:
    if start_line < 1 or end_line < start_line or start_line > len(lines):
        return None
    end_line = min(end_line, len(lines))
    content = "\n".join(lines[start_line - 1 : end_line])
    if not content.strip():
        return None
    return {
        "file_path": file_path,
        "symbol_name": symbol_name,
        "chunk_type": chunk_type,
        "start_line": start_line,
        "end_line": end_line,
        "content": content,
    }


def _has_function_arg(call_node: Node) -> bool:
    """Return True if a call_expression directly wraps a function/arrow callback."""
    args = call_node.child_by_field_name("arguments")
    if args is None:
        return False
    return any(
        arg.type in {"arrow_function", "function_expression"}
        for arg in args.named_children
    )


def _extract_variable_function(
    decl_node: Node,
    outer_node: Node,
    source_bytes: bytes,
    file_path: str,
    lines: list[str],
) -> list[dict]:
    """Handle `const Foo = () => {}`, `const bar = function() {}`, and wrapped
    higher-order calls like `const protect = asyncHandler(async (req, res) => {})`
    or `const Card = React.memo(() => {})`.
    """
    chunks: list[dict] = []
    declarators = [c for c in decl_node.children if c.type == "variable_declarator"]
    single_decl = len(declarators) == 1

    for child in declarators:
        name_node = child.child_by_field_name("name")
        value_node = child.child_by_field_name("value")
        if name_node is None or value_node is None:
            continue

        is_direct_fn = value_node.type in {"arrow_function", "function_expression"}
        is_wrapped_fn = value_node.type == "call_expression" and _has_function_arg(value_node)
        if not (is_direct_fn or is_wrapped_fn):
            continue

        symbol = _node_text(name_node, source_bytes).strip() or "anonymous"
        target = outer_node if single_decl else child
        chunk = _make_chunk(
            file_path=file_path,
            symbol_name=symbol,
            chunk_type="function",
            start_line=target.start_point[0] + 1,
            end_line=target.end_point[0] + 1,
            lines=lines,
        )
        if chunk:
            chunks.append(chunk)
    return chunks


def _extract_class(
    class_node: Node,
    outer_node: Node,
    source_bytes: bytes,
    file_path: str,
    lines: list[str],
) -> list[dict]:
    """Save small classes intact; split large classes into individual method chunks."""
    name_node = class_node.child_by_field_name("name")
    class_name = _node_text(name_node, source_bytes).strip() if name_node else "AnonymousClass"

    start_line = outer_node.start_point[0] + 1
    end_line = outer_node.end_point[0] + 1

    if (end_line - start_line + 1) <= MAX_CLASS_LINES:
        chunk = _make_chunk(
            file_path=file_path,
            symbol_name=class_name,
            chunk_type="class",
            start_line=start_line,
            end_line=end_line,
            lines=lines,
        )
        return [chunk] if chunk else []

    body = class_node.child_by_field_name("body")
    if body is None:
        return []

    method_chunks: list[dict] = []
    for member in body.children:
        if member.type == "method_definition":
            method_name_node = member.child_by_field_name("name")
            method_name = (
                _node_text(method_name_node, source_bytes).strip()
                if method_name_node
                else "method"
            )
            chunk = _make_chunk(
                file_path=file_path,
                symbol_name=f"{class_name}.{method_name}",
                chunk_type="method",
                start_line=member.start_point[0] + 1,
                end_line=member.end_point[0] + 1,
                lines=lines,
            )
            if chunk:
                method_chunks.append(chunk)

    if method_chunks:
        return method_chunks

    # Fallback if a large class had no method_definition nodes (e.g. only arrow class fields).
    return _fallback_windows(file_path, lines, start_line=start_line, end_line=end_line, prefix=class_name)


def _fallback_windows(
    file_path: str,
    lines: list[str],
    *,
    start_line: int = 1,
    end_line: int | None = None,
    prefix: str = "module",
) -> list[dict]:
    """Line-window fallback for files with no top-level functions/classes (or huge blocks)."""
    total_end = len(lines) if end_line is None else min(end_line, len(lines))
    chunks: list[dict] = []
    step = FALLBACK_WINDOW_LINES - FALLBACK_OVERLAP_LINES
    part = 1
    current = start_line

    while current <= total_end:
        window_end = min(current + FALLBACK_WINDOW_LINES - 1, total_end)
        symbol = prefix if (current == start_line and window_end == total_end) else f"{prefix}_part{part}"
        chunk = _make_chunk(
            file_path=file_path,
            symbol_name=symbol,
            chunk_type="module",
            start_line=current,
            end_line=window_end,
            lines=lines,
        )
        if chunk:
            chunks.append(chunk)
        if window_end == total_end:
            break
        current += step
        part += 1

    return chunks


def parse_file_to_chunks(file_path: str, abs_path: Path) -> list[dict]:
    """Parse a single .js/.jsx file into function/class chunks with exact 1-based line numbers."""
    raw_bytes = abs_path.read_bytes()
    text = raw_bytes.decode("utf-8", errors="replace")
    if not text.strip():
        return []

    # Normalize CRLF -> LF for consistent line indexing across Windows/Linux repos.
    normalized_text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized_text.split("\n")
    source_bytes = normalized_text.encode("utf-8")

    parser = _get_parser(abs_path.suffix)
    if parser is None:
        return []

    tree = parser.parse(source_bytes)
    root = tree.root_node
    chunks: list[dict] = []

    for node in root.children:
        outer = node
        inner = node

        # Unwrap `export ...` / `export default ...` so the export keyword stays in the chunk.
        if node.type == "export_statement":
            decl = node.child_by_field_name("declaration")
            value = node.child_by_field_name("value")
            if decl is not None:
                inner = decl
            elif value is not None and value.type in {
                "arrow_function",
                "function_expression",
                "class",
            }:
                chunk = _make_chunk(
                    file_path=file_path,
                    symbol_name="default",
                    chunk_type="class" if value.type == "class" else "function",
                    start_line=outer.start_point[0] + 1,
                    end_line=outer.end_point[0] + 1,
                    lines=lines,
                )
                if chunk:
                    chunks.append(chunk)
                continue
            else:
                continue

        if inner.type in {"function_declaration", "generator_function_declaration"}:
            name_node = inner.child_by_field_name("name")
            symbol = _node_text(name_node, source_bytes).strip() if name_node else "default"
            chunk = _make_chunk(
                file_path=file_path,
                symbol_name=symbol,
                chunk_type="function",
                start_line=outer.start_point[0] + 1,
                end_line=outer.end_point[0] + 1,
                lines=lines,
            )
            if chunk:
                chunks.append(chunk)

        elif inner.type == "class_declaration":
            chunks.extend(_extract_class(inner, outer, source_bytes, file_path, lines))

        elif inner.type in {"lexical_declaration", "variable_declaration"}:
            chunks.extend(_extract_variable_function(inner, outer, source_bytes, file_path, lines))

        elif inner.type == "expression_statement":
            # CommonJS pattern: `res.send = function(...) {}`, `exports.foo = () => {}`,
            # `View.prototype.render = function(...) {}`, `module.exports = function() {}`.
            expr = inner.named_children[0] if inner.named_children else None
            if expr is not None and expr.type == "assignment_expression":
                left = expr.child_by_field_name("left")
                right = expr.child_by_field_name("right")
                if left is not None and right is not None:
                    is_fn = right.type in {"function_expression", "arrow_function"}
                    is_wrapped = right.type == "call_expression" and _has_function_arg(right)
                    if is_fn or is_wrapped:
                        symbol = _node_text(left, source_bytes).strip() or "anonymous"
                        chunk = _make_chunk(
                            file_path=file_path,
                            symbol_name=symbol,
                            chunk_type="function",
                            start_line=outer.start_point[0] + 1,
                            end_line=outer.end_point[0] + 1,
                            lines=lines,
                        )
                        if chunk:
                            chunks.append(chunk)
            elif expr is not None and expr.type == "call_expression" and _has_function_arg(expr):
                # Capture Mongoose/lifecycle hooks like `userSchema.pre('save', async function() {})`
                # without creating noisy chunks for tiny 1-line route/event calls.
                fn_node = expr.child_by_field_name("function")
                if fn_node is not None:
                    fn_text = _node_text(fn_node, source_bytes).strip()
                    last_attr = fn_text.split(".")[-1]
                    if last_attr in {"pre", "post"}:
                        chunk = _make_chunk(
                            file_path=file_path,
                            symbol_name=fn_text,
                            chunk_type="hook",
                            start_line=outer.start_point[0] + 1,
                            end_line=outer.end_point[0] + 1,
                            lines=lines,
                        )
                        if chunk:
                            chunks.append(chunk)

    # If a file had no top-level functions/classes (e.g. routes/constants/config), keep it searchable.
    if not chunks:
        chunks = _fallback_windows(file_path, lines)

    return chunks
