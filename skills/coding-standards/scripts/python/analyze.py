#!/usr/bin/env python3
"""Parse Python files for the AGENTS index and the Python audit.

The helper receives file text as JSON and uses ast, tokenize and
the rest of the standard library. Target code is never imported
or executed.
"""

import ast
import json
import sys
import tokenize

import functions as index_functions
import style

MIN_VERSION = (3, 10)


def main():
    """Read stdin JSON and write one JSON response to stdout."""
    if sys.version_info < MIN_VERSION:
        found = f"{sys.version_info.major}.{sys.version_info.minor}"
        message = (
            "python helper requires Python 3.10 or newer "
            f"(found {found})"
        )
        print(message, file=sys.stderr)
        return 2

    try:
        payload = json.load(sys.stdin)
        files = payload["files"]
        line_length = int(payload.get("line_length", 79))
        comment_line_length = int(
            payload.get("comment_line_length", 72)
        )
    except (
        KeyError,
        TypeError,
        ValueError,
        json.JSONDecodeError,
    ) as error:
        print(f"invalid analyzer request: {error}", file=sys.stderr)
        return 2

    results = []
    for item in files:
        relative = str(item.get("relative", ""))
        text = str(item.get("text", ""))
        results.append(
            analyze_text(
                relative,
                text,
                line_length,
                comment_line_length,
            )
        )

    json.dump({"files": results}, sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0


def analyze_text(relative, text, line_length, comment_line_length):
    """Analyze one file without executing it."""
    text = normalize_text(text)
    try:
        tree = ast.parse(text, filename=relative)
    except (SyntaxError, ValueError) as error:
        return {
            "relative": relative,
            "functions": [],
            "findings": [style.syntax_finding(error)],
        }

    lines = text.split("\n")
    try:
        found_functions = index_functions.extract_functions(
            tree, lines
        )
        findings = style.collect_findings(
            tree,
            text,
            line_length,
            comment_line_length,
        )
    except (IndentationError, tokenize.TokenError) as error:
        return {
            "relative": relative,
            "functions": [],
            "findings": [
                style.syntax_finding(
                    error, prefix="tokenize error"
                )
            ],
        }

    return {
        "relative": relative,
        "functions": found_functions,
        "findings": findings,
    }


def normalize_text(text):
    """Strip a leading BOM and normalize line endings."""
    if text.startswith("\ufeff"):
        text = text[1:]
    return text.replace("\r\n", "\n").replace("\r", "\n")


if __name__ == "__main__":
    sys.exit(main())
