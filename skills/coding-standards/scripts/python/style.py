"""Mechanical PEP 8 and house-style findings for Python source text."""

import ast
import io
import re
import tokenize

import rules

NOQA = re.compile(r"#\s*noqa\b", re.IGNORECASE)
DUNDER_ASSIGN = re.compile(r"^__[a-z0-9_]+__$")
STRING_TYPES = {
    tokenize.STRING,
    getattr(tokenize, "FSTRING_START", -1),
    getattr(tokenize, "FSTRING_MIDDLE", -1),
    getattr(tokenize, "FSTRING_END", -1),
}


def collect_findings(
    tree, text, line_length=79, comment_line_length=72
):
    """Return style findings sorted by line, rule and message."""
    lines = text.split("\n")
    tokens = list(
        tokenize.generate_tokens(io.StringIO(text).readline)
    )
    noqa_lines = set()
    comment_lines = set()
    indent_tokens = []
    string_body_lines = set()
    for token in tokens:
        if token.type == tokenize.COMMENT:
            if NOQA.search(token.string):
                noqa_lines.add(token.start[0])
            before = lines[token.start[0] - 1][: token.start[1]]
            if before.strip() == "":
                comment_lines.add(token.start[0])
        elif token.type == tokenize.INDENT:
            indent_tokens.append(token)
        elif (
            token.type in STRING_TYPES
            and token.start[0] < token.end[0]
        ):
            string_body_lines.update(
                range(token.start[0] + 1, token.end[0] + 1)
            )

    findings = []

    def add(rule, line, message):
        """Append one finding."""
        findings.append(
            {"line": int(line), "rule": rule, "message": message}
        )

    docstrings = docstring_lines(tree)
    add_line_findings(
        lines,
        docstrings,
        comment_lines,
        line_length,
        comment_line_length,
        add,
    )
    add_indentation_findings(
        lines, indent_tokens, string_body_lines, add
    )
    add_import_findings(tree, add)
    rules.add_any_findings(tree, add)
    rules.add_programming_findings(tree, add)
    rules.add_naming_findings(tree, add)

    result = []
    seen = set()
    ordered = sorted(
        findings,
        key=lambda item: (
            item["line"],
            item["rule"],
            item["message"],
        ),
    )
    for finding in ordered:
        if finding["line"] in noqa_lines:
            continue
        key = (finding["line"], finding["rule"], finding["message"])
        if key in seen:
            continue
        seen.add(key)
        result.append(finding)
    return result


def syntax_finding(error, prefix="parse error"):
    """Build a python-syntax finding from a parser error."""
    if isinstance(error, tokenize.TokenError):
        line = error.args[1][0] if len(error.args) > 1 else 1
        column = error.args[1][1] + 1 if len(error.args) > 1 else 1
        message = error.args[0]
    else:
        line = getattr(error, "lineno", None) or 1
        column = getattr(error, "offset", None) or 1
        message = getattr(error, "msg", None) or str(error)
    return {
        "line": int(line),
        "rule": "python-syntax",
        "message": f"{prefix} at line {line}, column "
        f"{column}: {message}",
    }


def is_docstring_expression(statement):
    """Whether a statement is a string expression."""
    return (
        isinstance(statement, ast.Expr)
        and isinstance(statement.value, ast.Constant)
        and isinstance(statement.value.value, str)
    )


def docstring_lines(tree):
    """Return line numbers for module, class and function docstrings."""
    numbers = set()
    nodes = [tree]
    nodes.extend(
        node
        for node in ast.walk(tree)
        if isinstance(
            node,
            (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef),
        )
    )
    for node in nodes:
        body = getattr(node, "body", None)
        if not body:
            continue
        first = body[0]
        if is_docstring_expression(first):
            end = first.end_lineno or first.lineno
            numbers.update(range(first.lineno, end + 1))
    return numbers


def add_line_findings(
    lines,
    docstrings,
    comments,
    line_length,
    comment_line_length,
    add,
):
    """Check line length and trailing whitespace."""
    for number, line in enumerate(lines, 1):
        if line.rstrip(" \t") != line:
            add(
                "python-trailing-whitespace",
                number,
                "trailing whitespace at end of line",
            )
        length = len(line)
        if number in docstrings or number in comments:
            if length > comment_line_length:
                message = (
                    f"line has {length} characters, above the "
                    f"{comment_line_length}-character limit for "
                    "comments and docstrings"
                )
                add("python-line-length", number, message)
        elif length > line_length:
            message = (
                f"line has {length} characters, above the "
                f"{line_length}-character limit"
            )
            add("python-line-length", number, message)


def add_indentation_findings(
    lines, indent_tokens, string_body_lines, add
):
    """Check tabs and indentation levels."""
    for number, line in enumerate(lines, 1):
        if number in string_body_lines:
            continue
        leading = line[: len(line) - len(line.lstrip(" \t"))]
        if "\t" in leading:
            add(
                "python-indentation",
                number,
                "tab in indentation; use 4 spaces per level",
            )
    for token in indent_tokens:
        if "\t" in token.string:
            continue
        width = len(token.string)
        if width % 4 != 0:
            add(
                "python-indentation",
                token.start[0],
                f"indentation uses {width} spaces; "
                "use 4 spaces per level",
            )


def add_import_findings(tree, add):
    """Check wildcard, repeated modules and late imports."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Import) and len(node.names) > 1:
            add(
                "python-imports",
                node.lineno,
                "multiple modules on one import statement; "
                "use one import per line",
            )
        if isinstance(node, ast.ImportFrom) and any(
            alias.name == "*" for alias in node.names
        ):
            add(
                "python-imports",
                node.lineno,
                "wildcard import; import the names explicitly",
            )

    seen_code = False
    for index, statement in enumerate(tree.body):
        if index == 0 and is_docstring_expression(statement):
            continue
        if (
            isinstance(statement, ast.ImportFrom)
            and statement.module == "__future__"
        ):
            continue
        if is_dunder_assignment(statement):
            continue
        if isinstance(statement, (ast.Import, ast.ImportFrom)):
            if seen_code:
                add(
                    "python-imports",
                    statement.lineno,
                    "import after module code; move imports to "
                    "the top of the file",
                )
            continue
        seen_code = True


def is_dunder_assignment(statement):
    """Whether a module assignment names a dunder like __all__."""
    if isinstance(statement, ast.Assign):
        targets = statement.targets
    elif isinstance(statement, ast.AnnAssign):
        targets = [statement.target]
    else:
        return False
    return any(
        isinstance(target, ast.Name)
        and DUNDER_ASSIGN.match(target.id)
        for target in targets
    )
