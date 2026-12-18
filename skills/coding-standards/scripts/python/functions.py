"""Extract functions for the AGENTS.md index from Python source text."""

import ast
import re

DIRECTIVE = re.compile(
    r"^(?:noqa\b|type:\s*ignore\b|pylint:|"
    r"fmt:\s*(?:off|on)\b|pragma:|TODO\b|FIXME\b)",
    re.IGNORECASE,
)


def extract_functions(tree, lines):
    """Return qualified functions with ranges and parameters."""
    functions = []
    visit_body(tree.body, [], functions, lines)
    functions.sort(
        key=lambda item: (
            item["startLine"],
            item["endLine"],
            item["name"],
        )
    )
    return functions


def visit_body(body, scope, functions, lines):
    """Walk statements, keeping class and function scopes."""
    for node in body:
        visit_node(node, scope, functions, lines)


def visit_node(node, scope, functions, lines):
    """Extract one statement and recurse into nested bodies."""
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
        name = qualify(scope, node.name)
        functions.append(
            {
                "name": name,
                "startLine": start_line(node),
                "endLine": node.end_lineno or node.lineno,
                "parameters": format_parameters(node.args),
                "description": description_for(node, lines),
            }
        )
        visit_body(node.body, [*scope, node.name], functions, lines)
        return
    if isinstance(node, ast.ClassDef):
        visit_body(node.body, [*scope, node.name], functions, lines)
        return
    if isinstance(node, ast.Lambda):
        return
    for child in ast.iter_child_nodes(node):
        visit_node(child, scope, functions, lines)


def start_line(node):
    """Include decorators in the function range."""
    decorators = getattr(node, "decorator_list", [])
    lines = [item.lineno for item in decorators] or [node.lineno]
    return min(lines)


def qualify(scope, name):
    """Join a function name with its surrounding scopes."""
    return ".".join([*scope, name])


def format_parameters(arguments):
    """Format a parameter list as one normalized line."""
    parts = []
    positional = [*arguments.posonlyargs, *arguments.args]
    default_offset = len(positional) - len(arguments.defaults)
    for index, argument in enumerate(positional):
        part = ast.unparse(argument)
        if index >= default_offset:
            default = arguments.defaults[index - default_offset]
            part = with_default(
                part, argument.annotation, default
            )
        parts.append(part)
        if (
            arguments.posonlyargs
            and index == len(arguments.posonlyargs) - 1
        ):
            parts.append("/")

    if arguments.vararg is not None:
        parts.append(f"*{ast.unparse(arguments.vararg)}")
    elif arguments.kwonlyargs:
        parts.append("*")

    for argument, default in zip(
        arguments.kwonlyargs, arguments.kw_defaults
    ):
        part = ast.unparse(argument)
        if default is not None:
            part = with_default(
                part, argument.annotation, default
            )
        parts.append(part)

    if arguments.kwarg is not None:
        parts.append(f"**{ast.unparse(arguments.kwarg)}")
    return ", ".join(parts) or "none"


def with_default(part, annotation, default):
    """Apply PEP 8 spacing around a default value."""
    default_text = ast.unparse(default)
    if annotation is None:
        return f"{part}={default_text}"
    return f"{part} = {default_text}"


def description_for(node, lines):
    """Take the first sentence of docstring or leading comment."""
    docstring = ast.get_docstring(node, clean=True)
    if docstring:
        return first_sentence(docstring)
    comments = leading_comments(node, lines)
    if comments:
        return first_sentence("\n".join(comments))
    return None


def leading_comments(node, lines):
    """Collect the comment block directly above a declaration."""
    start = start_line(node)
    comments = []
    index = start - 2
    while index >= 0:
        raw = lines[index].strip()
        if not raw.startswith("#"):
            break
        body = raw[1:].strip()
        if body and not DIRECTIVE.match(body):
            comments.insert(0, body)
        index -= 1
    return comments


def first_sentence(value):
    """Normalize text and return its first sentence."""
    normalized = re.sub(r"\s+", " ", value).strip()
    if not normalized:
        return None
    match = re.match(r"^(.+?[.!?])(?:\s|$)", normalized)
    sentence = match.group(1) if match else normalized
    if not re.search(r"[.!?]$", sentence):
        sentence += "."
    return sentence
