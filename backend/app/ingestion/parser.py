"""Multi-language Tree-sitter code splitter with line-window fallback and notebook support.

Key guarantees:
- Chooses the right Tree-sitter grammar by language (JS, JSX, TS, TSX, Python, Java,
  C, C++, Go, Rust, C#, Ruby, PHP, Kotlin).
- Falls back cleanly to line-based windowing with overlap whenever a language has no
  installed grammar, parsing fails, or a file has no top-level declarations.
- Splits very large functions/methods/classes so embeddings stay focused and accurate.
- Extracts ONLY cells (never outputs) from .ipynb notebooks with accurate 1-based lines.
- Attaches `language` and deterministic `content_hash` to every chunk so unchanged
  files/chunks are never re-embedded on re-index.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from tree_sitter import Language, Node, Parser

from app.ingestion.file_rules import detect_language


def _safe_load(loader: Callable[[], Language]) -> Language | None:
    try:
        return loader()
    except Exception:
        return None


def _build_language_registry() -> dict[str, Callable[[], Language]]:
    """Register every Tree-sitter grammar available in the current environment."""
    registry: dict[str, Callable[[], Language]] = {}

    def register(names: tuple[str, ...], importer: Callable[[], Language]) -> None:
        try:
            # Validate import lazily once at startup.
            importer()
        except Exception:
            return
        for name in names:
            registry[name] = importer

    def _js() -> Language:
        import tree_sitter_javascript as m
        return Language(m.language())

    def _ts() -> Language:
        import tree_sitter_typescript as m
        return Language(m.language_typescript())

    def _tsx() -> Language:
        import tree_sitter_typescript as m
        return Language(m.language_tsx())

    def _py() -> Language:
        import tree_sitter_python as m
        return Language(m.language())

    def _java() -> Language:
        import tree_sitter_java as m
        return Language(m.language())

    def _cpp() -> Language:
        import tree_sitter_cpp as m
        return Language(m.language())

    def _c() -> Language:
        import tree_sitter_c as m
        return Language(m.language())

    def _go() -> Language:
        import tree_sitter_go as m
        return Language(m.language())

    def _rust() -> Language:
        import tree_sitter_rust as m
        return Language(m.language())

    def _csharp() -> Language:
        import tree_sitter_c_sharp as m
        return Language(m.language())

    def _ruby() -> Language:
        import tree_sitter_ruby as m
        return Language(m.language())

    def _php() -> Language:
        import tree_sitter_php as m
        return Language(m.language_php())

    def _kotlin() -> Language:
        import tree_sitter_kotlin as m
        return Language(m.language())

    register(("javascript", "jsx"), _js)
    register(("typescript",), _ts)
    register(("tsx",), _tsx)
    register(("python",), _py)
    register(("java",), _java)
    register(("cpp",), _cpp)
    register(("c",), _c)
    register(("go",), _go)
    register(("rust",), _rust)
    register(("csharp",), _csharp)
    register(("ruby",), _ruby)
    register(("php",), _php)
    register(("kotlin",), _kotlin)

    return registry


LANGUAGE_LOADERS: dict[str, Callable[[], Language]] = _build_language_registry()
_PARSER_CACHE: dict[str, Parser] = {}

MAX_CLASS_LINES = 150
MAX_FUNCTION_LINES = 150
FALLBACK_WINDOW_LINES = 100
FALLBACK_OVERLAP_LINES = 15

# Keep legacy export so anything importing LANGUAGE_CONFIG keeps working.
LANGUAGE_CONFIG = LANGUAGE_LOADERS


def _get_parser(language: str) -> Parser | None:
    loader = LANGUAGE_LOADERS.get(language)
    if loader is None:
        return None
    if language not in _PARSER_CACHE:
        lang = _safe_load(loader)
        if lang is None:
            return None
        _PARSER_CACHE[language] = Parser(lang)
    return _PARSER_CACHE[language]


def compute_chunk_hash(
    file_path: str,
    language: str,
    symbol_name: str,
    chunk_type: str,
    start_line: int,
    end_line: int,
    content: str,
) -> str:
    """Deterministic SHA-256 fingerprint of a chunk (used to skip re-embedding unchanged files)."""
    hasher = hashlib.sha256()
    payload = f"{language}\0{file_path}\0{symbol_name}\0{chunk_type}\0{start_line}-{end_line}\0{content}"
    hasher.update(payload.encode("utf-8", errors="replace"))
    return hasher.hexdigest()


def _node_text(node: Node | None, source_bytes: bytes) -> str:
    if node is None:
        return ""
    return source_bytes[node.start_byte : node.end_byte].decode("utf-8", errors="replace").strip()


def _make_chunk(
    *,
    file_path: str,
    language: str,
    symbol_name: str,
    chunk_type: str,
    start_line: int,
    end_line: int,
    lines: list[str],
    content_override: str | None = None,
) -> dict | None:
    if start_line < 1 or end_line < start_line or start_line > len(lines):
        return None
    end_line = min(end_line, len(lines))
    content = content_override if content_override is not None else "\n".join(lines[start_line - 1 : end_line])
    if not content.strip():
        return None

    return {
        "file_path": file_path,
        "language": language,
        "symbol_name": symbol_name,
        "chunk_type": chunk_type,
        "start_line": start_line,
        "end_line": end_line,
        "content": content,
        "content_hash": compute_chunk_hash(
            file_path, language, symbol_name, chunk_type, start_line, end_line, content
        ),
    }


def _split_if_oversized(
    *,
    file_path: str,
    language: str,
    symbol_name: str,
    chunk_type: str,
    start_line: int,
    end_line: int,
    lines: list[str],
    max_lines: int = MAX_FUNCTION_LINES,
) -> list[dict]:
    """Emit one chunk if within limit; otherwise split into overlapping line windows."""
    if (end_line - start_line + 1) <= max_lines:
        chunk = _make_chunk(
            file_path=file_path,
            language=language,
            symbol_name=symbol_name,
            chunk_type=chunk_type,
            start_line=start_line,
            end_line=end_line,
            lines=lines,
        )
        return [chunk] if chunk else []

    return _fallback_windows(
        file_path,
        language,
        lines,
        start_line=start_line,
        end_line=end_line,
        prefix=symbol_name,
        chunk_type=chunk_type,
    )


def _fallback_windows(
    file_path: str,
    language: str,
    lines: list[str],
    *,
    start_line: int = 1,
    end_line: int | None = None,
    prefix: str = "module",
    chunk_type: str = "module",
) -> list[dict]:
    """Line-window fallback with overlap for non-AST files, huge blocks, or parse failures."""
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
            language=language,
            symbol_name=symbol,
            chunk_type=chunk_type,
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


# ---------------------------------------------------------------------------
# JavaScript / JSX / TypeScript / TSX extractor (preserves Phase 2 behavior)
# ---------------------------------------------------------------------------

def _has_function_arg(call_node: Node) -> bool:
    args = call_node.child_by_field_name("arguments")
    if args is None:
        return False
    return any(
        arg.type in {"arrow_function", "function_expression"}
        for arg in args.named_children
    )


def _extract_js_variable_function(
    decl_node: Node,
    outer_node: Node,
    source_bytes: bytes,
    file_path: str,
    language: str,
    lines: list[str],
) -> list[dict]:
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

        symbol = _node_text(name_node, source_bytes) or "anonymous"
        target = outer_node if single_decl else child
        chunks.extend(
            _split_if_oversized(
                file_path=file_path,
                language=language,
                symbol_name=symbol,
                chunk_type="function",
                start_line=target.start_point[0] + 1,
                end_line=target.end_point[0] + 1,
                lines=lines,
            )
        )
    return chunks


def _extract_js_class(
    class_node: Node,
    outer_node: Node,
    source_bytes: bytes,
    file_path: str,
    language: str,
    lines: list[str],
) -> list[dict]:
    name_node = class_node.child_by_field_name("name")
    class_name = _node_text(name_node, source_bytes) or "AnonymousClass"
    start_line = outer_node.start_point[0] + 1
    end_line = outer_node.end_point[0] + 1

    if (end_line - start_line + 1) <= MAX_CLASS_LINES:
        chunk = _make_chunk(
            file_path=file_path,
            language=language,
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
            method_name = _node_text(member.child_by_field_name("name"), source_bytes) or "method"
            method_chunks.extend(
                _split_if_oversized(
                    file_path=file_path,
                    language=language,
                    symbol_name=f"{class_name}.{method_name}",
                    chunk_type="method",
                    start_line=member.start_point[0] + 1,
                    end_line=member.end_point[0] + 1,
                    lines=lines,
                )
            )

    if method_chunks:
        return method_chunks

    return _fallback_windows(
        file_path, language, lines, start_line=start_line, end_line=end_line, prefix=class_name
    )


def _extract_js_like(
    root: Node, source_bytes: bytes, file_path: str, language: str, lines: list[str]
) -> list[dict]:
    chunks: list[dict] = []

    for node in root.children:
        outer = node
        inner = node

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
                chunks.extend(
                    _split_if_oversized(
                        file_path=file_path,
                        language=language,
                        symbol_name="default",
                        chunk_type="class" if value.type == "class" else "function",
                        start_line=outer.start_point[0] + 1,
                        end_line=outer.end_point[0] + 1,
                        lines=lines,
                    )
                )
                continue
            else:
                continue

        if inner.type in {"function_declaration", "generator_function_declaration"}:
            symbol = _node_text(inner.child_by_field_name("name"), source_bytes) or "default"
            chunks.extend(
                _split_if_oversized(
                    file_path=file_path,
                    language=language,
                    symbol_name=symbol,
                    chunk_type="function",
                    start_line=outer.start_point[0] + 1,
                    end_line=outer.end_point[0] + 1,
                    lines=lines,
                )
            )

        elif inner.type in {"class_declaration", "abstract_class_declaration"}:
            chunks.extend(_extract_js_class(inner, outer, source_bytes, file_path, language, lines))

        elif inner.type in {"interface_declaration", "type_alias_declaration", "enum_declaration"}:
            symbol = _node_text(inner.child_by_field_name("name"), source_bytes) or inner.type
            ctype = "interface" if inner.type == "interface_declaration" else "type"
            chunks.extend(
                _split_if_oversized(
                    file_path=file_path,
                    language=language,
                    symbol_name=symbol,
                    chunk_type=ctype,
                    start_line=outer.start_point[0] + 1,
                    end_line=outer.end_point[0] + 1,
                    lines=lines,
                )
            )

        elif inner.type in {"lexical_declaration", "variable_declaration"}:
            chunks.extend(
                _extract_js_variable_function(inner, outer, source_bytes, file_path, language, lines)
            )

        elif inner.type == "expression_statement":
            expr = inner.named_children[0] if inner.named_children else None
            if expr is not None and expr.type == "assignment_expression":
                left = expr.child_by_field_name("left")
                right = expr.child_by_field_name("right")
                if left is not None and right is not None:
                    is_fn = right.type in {"function_expression", "arrow_function"}
                    is_wrapped = right.type == "call_expression" and _has_function_arg(right)
                    if is_fn or is_wrapped:
                        symbol = _node_text(left, source_bytes) or "anonymous"
                        chunks.extend(
                            _split_if_oversized(
                                file_path=file_path,
                                language=language,
                                symbol_name=symbol,
                                chunk_type="function",
                                start_line=outer.start_point[0] + 1,
                                end_line=outer.end_point[0] + 1,
                                lines=lines,
                            )
                        )
            elif expr is not None and expr.type == "call_expression" and _has_function_arg(expr):
                fn_node = expr.child_by_field_name("function")
                if fn_node is not None:
                    fn_text = _node_text(fn_node, source_bytes)
                    if fn_text.split(".")[-1] in {"pre", "post"}:
                        chunks.extend(
                            _split_if_oversized(
                                file_path=file_path,
                                language=language,
                                symbol_name=fn_text,
                                chunk_type="hook",
                                start_line=outer.start_point[0] + 1,
                                end_line=outer.end_point[0] + 1,
                                lines=lines,
                            )
                        )

    return chunks


# ---------------------------------------------------------------------------
# Generic declarative Tree-sitter extractor for Python, Java, C/C++, Go,
# Rust, C#, Ruby, PHP, Kotlin
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class GrammarRules:
    function_nodes: frozenset[str] = frozenset()
    class_nodes: frozenset[str] = frozenset()
    method_nodes: frozenset[str] = frozenset()
    container_nodes: frozenset[str] = frozenset()  # namespace / module / impl blocks to recurse into
    decorator_nodes: frozenset[str] = frozenset()  # decorated_definition / template_declaration wrappers


LANG_RULES: dict[str, GrammarRules] = {
    "python": GrammarRules(
        function_nodes=frozenset({"function_definition"}),
        class_nodes=frozenset({"class_definition"}),
        method_nodes=frozenset({"function_definition"}),
        decorator_nodes=frozenset({"decorated_definition"}),
    ),
    "java": GrammarRules(
        class_nodes=frozenset(
            {"class_declaration", "interface_declaration", "enum_declaration", "record_declaration"}
        ),
        method_nodes=frozenset({"method_declaration", "constructor_declaration"}),
    ),
    "cpp": GrammarRules(
        function_nodes=frozenset({"function_definition"}),
        class_nodes=frozenset({"class_specifier", "struct_specifier"}),
        method_nodes=frozenset({"function_definition"}),
        container_nodes=frozenset({"namespace_definition", "linkage_specification"}),
        decorator_nodes=frozenset({"template_declaration"}),
    ),
    "c": GrammarRules(
        function_nodes=frozenset({"function_definition"}),
        class_nodes=frozenset({"struct_specifier"}),
    ),
    "go": GrammarRules(
        function_nodes=frozenset({"function_declaration", "method_declaration"}),
        class_nodes=frozenset({"type_declaration"}),
    ),
    "rust": GrammarRules(
        function_nodes=frozenset({"function_item"}),
        class_nodes=frozenset({"struct_item", "enum_item", "trait_item"}),
        method_nodes=frozenset({"function_item"}),
        container_nodes=frozenset({"impl_item", "mod_item"}),
    ),
    "csharp": GrammarRules(
        class_nodes=frozenset(
            {"class_declaration", "interface_declaration", "struct_declaration", "record_declaration"}
        ),
        method_nodes=frozenset({"method_declaration", "constructor_declaration"}),
        container_nodes=frozenset({"namespace_declaration", "file_scoped_namespace_declaration"}),
    ),
    "ruby": GrammarRules(
        function_nodes=frozenset({"method", "singleton_method"}),
        class_nodes=frozenset({"class", "module"}),
        method_nodes=frozenset({"method", "singleton_method"}),
    ),
    "php": GrammarRules(
        function_nodes=frozenset({"function_definition"}),
        class_nodes=frozenset({"class_declaration", "interface_declaration", "trait_declaration"}),
        method_nodes=frozenset({"method_declaration"}),
        container_nodes=frozenset({"namespace_definition"}),
    ),
    "kotlin": GrammarRules(
        function_nodes=frozenset({"function_declaration"}),
        class_nodes=frozenset({"class_declaration", "object_declaration"}),
        method_nodes=frozenset({"function_declaration"}),
    ),
}


def _find_symbol_name(node: Node, source_bytes: bytes, language: str) -> str:
    """Best-effort identifier extraction across diverse Tree-sitter grammars."""
    # Direct `name` field works for Python, Java, Go, Rust, C#, Ruby, PHP, Kotlin.
    name_node = node.child_by_field_name("name")
    if name_node is not None:
        text = _node_text(name_node, source_bytes)
        if text:
            return text

    # C/C++ function_definition stores name inside nested `declarator` chain.
    declarator = node.child_by_field_name("declarator")
    depth = 0
    while declarator is not None and depth < 6:
        if declarator.type in {
            "identifier",
            "field_identifier",
            "qualified_identifier",
            "destructor_name",
            "operator_name",
        }:
            return _node_text(declarator, source_bytes)
        # Prefer direct inner declarator field if available.
        next_decl = declarator.child_by_field_name("declarator")
        if next_decl is None:
            for ch in declarator.named_children:
                if ch.type in {
                    "identifier",
                    "field_identifier",
                    "qualified_identifier",
                    "destructor_name",
                    "operator_name",
                    "function_declarator",
                }:
                    next_decl = ch
                    break
        declarator = next_decl
        depth += 1

    # Rust impl_item uses `type` field.
    type_node = node.child_by_field_name("type")
    if type_node is not None:
        text = _node_text(type_node, source_bytes)
        if text:
            return text

    # Go type_declaration wraps type_spec.
    if language == "go" and node.type == "type_declaration":
        for ch in node.named_children:
            if ch.type == "type_spec":
                ts_name = _node_text(ch.child_by_field_name("name"), source_bytes)
                if ts_name:
                    return ts_name

    # Kotlin & fallback: scan first identifier-like child.
    for ch in node.named_children:
        if ch.type in {"type_identifier", "simple_identifier", "identifier", "namespace_identifier"}:
            return _node_text(ch, source_bytes)

    return node.type


def _find_body_node(node: Node) -> Node | None:
    body = node.child_by_field_name("body")
    if body is not None:
        return body
    for ch in node.named_children:
        if ch.type in {
            "body_statement",
            "class_body",
            "declaration_list",
            "field_declaration_list",
            "compound_statement",
            "block",
        }:
            return ch
    return None


def _extract_generic_node(
    node: Node,
    outer_node: Node,
    source_bytes: bytes,
    file_path: str,
    language: str,
    lines: list[str],
    rules: GrammarRules,
    prefix: str = "",
) -> list[dict]:
    # Unwrap decorators / C++ templates so decorators stay attached to the chunk lines.
    if node.type in rules.decorator_nodes:
        inner = node.child_by_field_name("definition")
        if inner is None:
            for ch in node.named_children:
                if ch.type in (
                    rules.function_nodes
                    | rules.class_nodes
                    | rules.method_nodes
                    | rules.container_nodes
                ):
                    inner = ch
                    break
        if inner is not None:
            return _extract_generic_node(
                inner, outer_node, source_bytes, file_path, language, lines, rules, prefix=prefix
            )
        return []

    # Recurse into namespaces / Rust impl blocks / modules.
    if node.type in rules.container_nodes:
        container_name = _find_symbol_name(node, source_bytes, language)
        new_prefix = f"{prefix}.{container_name}" if prefix and container_name else (container_name or prefix)
        body = _find_body_node(node)
        if body is None:
            return []
        collected: list[dict] = []
        for child in body.named_children:
            collected.extend(
                _extract_generic_node(
                    child, child, source_bytes, file_path, language, lines, rules, prefix=new_prefix
                )
            )
        return collected

    if node.type in rules.class_nodes:
        # C/C++ forward declarations (`struct Foo;`) have no body — skip them.
        if language in {"c", "cpp"} and _find_body_node(node) is None:
            return []

        raw_name = _find_symbol_name(node, source_bytes, language)
        class_name = f"{prefix}.{raw_name}" if prefix else raw_name
        start_line = outer_node.start_point[0] + 1
        end_line = outer_node.end_point[0] + 1

        if (end_line - start_line + 1) <= MAX_CLASS_LINES:
            chunk = _make_chunk(
                file_path=file_path,
                language=language,
                symbol_name=class_name,
                chunk_type="class",
                start_line=start_line,
                end_line=end_line,
                lines=lines,
            )
            return [chunk] if chunk else []

        body = _find_body_node(node)
        if body is None:
            return _fallback_windows(
                file_path, language, lines, start_line=start_line, end_line=end_line, prefix=class_name
            )

        method_chunks: list[dict] = []
        for member in body.named_children:
            target_member = member
            if member.type in rules.decorator_nodes:
                inner_m = member.child_by_field_name("definition")
                if inner_m is None:
                    for ch in member.named_children:
                        if ch.type in (rules.method_nodes | rules.class_nodes):
                            inner_m = ch
                            break
                if inner_m is not None:
                    target_member = inner_m

            if target_member.type in rules.method_nodes:
                m_name = _find_symbol_name(target_member, source_bytes, language)
                method_chunks.extend(
                    _split_if_oversized(
                        file_path=file_path,
                        language=language,
                        symbol_name=f"{class_name}.{m_name}",
                        chunk_type="method",
                        start_line=member.start_point[0] + 1,
                        end_line=member.end_point[0] + 1,
                        lines=lines,
                    )
                )
            elif target_member.type in rules.class_nodes:
                method_chunks.extend(
                    _extract_generic_node(
                        target_member,
                        member,
                        source_bytes,
                        file_path,
                        language,
                        lines,
                        rules,
                        prefix=class_name,
                    )
                )

        if method_chunks:
            return method_chunks

        return _fallback_windows(
            file_path, language, lines, start_line=start_line, end_line=end_line, prefix=class_name
        )

    if node.type in (rules.function_nodes | rules.method_nodes):
        raw_name = _find_symbol_name(node, source_bytes, language)
        symbol = f"{prefix}.{raw_name}" if prefix else raw_name
        ctype = "method" if prefix else "function"
        return _split_if_oversized(
            file_path=file_path,
            language=language,
            symbol_name=symbol,
            chunk_type=ctype,
            start_line=outer_node.start_point[0] + 1,
            end_line=outer_node.end_point[0] + 1,
            lines=lines,
        )

    return []


# ---------------------------------------------------------------------------
# Jupyter Notebook (.ipynb) extractor — cells ONLY, never outputs
# ---------------------------------------------------------------------------

def _locate_cell_line_spans(raw_lines: list[str]) -> list[tuple[int, int]]:
    """Find approximate real 1-based [start, end] line ranges for each cell's `source` array."""
    spans: list[tuple[int, int]] = []
    i = 0
    total = len(raw_lines)
    while i < total:
        if re.search(r'"source"\s*:\s*\[', raw_lines[i]):
            start = i + 1  # 1-based
            j = i
            depth = 0
            while j < total:
                line = raw_lines[j]
                depth += line.count("[") - line.count("]")
                if depth <= 0:
                    spans.append((start, j + 1))
                    i = j
                    break
                j += 1
        elif re.search(r'"source"\s*:\s*"', raw_lines[i]):
            spans.append((i + 1, i + 1))
        i += 1
    return spans


def _parse_notebook(file_path: str, normalized_text: str, lines: list[str]) -> list[dict]:
    """Extract only markdown/code cell sources from .ipynb JSON (never outputs or images)."""
    try:
        nb = json.loads(normalized_text)
    except (json.JSONDecodeError, ValueError):
        return []

    cells = nb.get("cells")
    if not isinstance(cells, list):
        return []

    spans = _locate_cell_line_spans(lines)
    chunks: list[dict] = []

    for idx, cell in enumerate(cells):
        if not isinstance(cell, dict):
            continue
        cell_type = str(cell.get("cell_type", "")).lower()
        if cell_type not in {"code", "markdown"}:
            continue

        raw_source = cell.get("source", "")
        if isinstance(raw_source, list):
            source_text = "".join(str(part) for part in raw_source)
        else:
            source_text = str(raw_source)

        source_text = source_text.replace("\r\n", "\n").replace("\r", "\n").strip("\n")
        if not source_text.strip():
            continue

        if idx < len(spans):
            start_line, end_line = spans[idx]
        else:
            start_line = min(idx + 1, len(lines))
            end_line = start_line

        chunk = _make_chunk(
            file_path=file_path,
            language="jupyter",
            symbol_name=f"cell_{idx + 1}_{cell_type}",
            chunk_type=f"notebook_{cell_type}",
            start_line=start_line,
            end_line=end_line,
            lines=lines,
            content_override=source_text[:6000],
        )
        if chunk:
            chunks.append(chunk)

    return chunks


def _add_uncovered(chunks, file_path, language, lines):
    covered = set()
    for c in chunks:
        covered.update(range(c["start_line"], c["end_line"] + 1))
    start = None
    for n in range(1, len(lines) + 2):
        free = n <= len(lines) and n not in covered
        if free and start is None:
            start = n
        elif not free and start is not None:
            if any(line.strip() for line in lines[start - 1 : n - 1]):
                chunks.extend(
                    _fallback_windows(
                        file_path,
                        language,
                        lines,
                        start_line=start,
                        end_line=n - 1,
                        prefix=Path(file_path).name,
                    )
                )
            start = None
    return chunks


# ---------------------------------------------------------------------------
# Public entrypoint
# ---------------------------------------------------------------------------

def parse_file_to_chunks(
    file_path: str,
    abs_path: Path,
    language: str | None = None,
) -> list[dict]:
    """Parse any allowed source/config/notebook file into chunks with exact 1-based line numbers."""
    try:
        raw_bytes = abs_path.read_bytes()
    except OSError:
        return []

    text = raw_bytes.decode("utf-8", errors="replace")
    if not text.strip():
        return []

    resolved_lang = language or detect_language(abs_path.name) or "text"

    # Normalize CRLF -> LF and drop a single trailing EOF empty element so line counts match GitHub #L links.
    normalized_text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized_text.split("\n")
    if len(lines) > 1 and lines[-1] == "":
        lines.pop()

    if resolved_lang == "jupyter":
        return _parse_notebook(file_path, normalized_text, lines)

    source_bytes = normalized_text.encode("utf-8")
    parser = _get_parser(resolved_lang)
    chunks: list[dict] = []

    if parser is not None:
        try:
            tree = parser.parse(source_bytes)
            root = tree.root_node

            if resolved_lang in {"javascript", "jsx", "typescript", "tsx"}:
                chunks = _extract_js_like(root, source_bytes, file_path, resolved_lang, lines)
            elif resolved_lang in LANG_RULES:
                rules = LANG_RULES[resolved_lang]
                for node in root.named_children:
                    chunks.extend(
                        _extract_generic_node(
                            node, node, source_bytes, file_path, resolved_lang, lines, rules
                        )
                    )
        except Exception:
            # Never skip a file because of a parser glitch — fall back to line windows below.
            chunks = []

    if not chunks:
        prefix = Path(file_path).name or "module"
        chunks = _fallback_windows(
            file_path,
            resolved_lang,
            lines,
            prefix=prefix,
            chunk_type="document" if resolved_lang in {"markdown", "rst", "text"} else "module",
        )

    chunks = _add_uncovered(chunks, file_path, resolved_lang, lines)
    return chunks
