"""AST checks for Any, programming recommendations and naming."""

import ast
import re

SNAKE = re.compile(r"^[a-z][a-z0-9_]*$")
CAPWORDS = re.compile(r"^[A-Z][A-Za-z0-9]*$")


def add_any_findings(tree, add):
    """Report Any from typing, including aliases and attributes."""
    any_names = set()
    typing_modules = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module in {
            "typing",
            "typing_extensions",
        }:
            for alias in node.names:
                if alias.name == "Any":
                    any_names.add(alias.asname or "Any")
        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name in {"typing", "typing_extensions"}:
                    typing_modules.add(alias.asname or alias.name)

    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Name)
            and isinstance(node.ctx, ast.Load)
            and node.id in any_names
        ):
            add(
                "no-any",
                node.lineno,
                "uses Any type; use object and narrow it",
            )
        elif (
            isinstance(node, ast.Attribute)
            and node.attr == "Any"
            and isinstance(node.value, ast.Name)
            and node.value.id in typing_modules
        ):
            add(
                "no-any",
                node.lineno,
                "uses Any type; use object and narrow it",
            )


def is_none(node):
    """Whether an expression is the None literal."""
    return isinstance(node, ast.Constant) and node.value is None


def is_boolean(node):
    """Whether an expression is the True or False literal."""
    return isinstance(node, ast.Constant) and isinstance(node.value, bool)


def is_type_call(node):
    """Whether an expression calls type() with one argument."""
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "type"
        and len(node.args) == 1
        and not node.keywords
    )


def add_programming_findings(tree, add):
    """Check exceptions, comparisons and lambda assignments."""
    for node in ast.walk(tree):
        if isinstance(node, ast.ExceptHandler) and node.type is None:
            add(
                "python-exceptions",
                node.lineno,
                "bare except; catch a specific exception or Exception",
            )
        if isinstance(node, ast.Assign) and isinstance(
            node.value, ast.Lambda
        ):
            if any(
                isinstance(target, ast.Name)
                for target in node.targets
            ):
                add(
                    "python-lambda-assignment",
                    node.lineno,
                    "use def instead of assigning a lambda",
                )
        if (
            isinstance(node, ast.AnnAssign)
            and isinstance(node.value, ast.Lambda)
            and isinstance(node.target, ast.Name)
        ):
            add(
                "python-lambda-assignment",
                node.lineno,
                "use def instead of assigning a lambda",
            )
        if isinstance(node, ast.UnaryOp) and isinstance(
            node.op, ast.Not
        ):
            check_negated_is(node, add)
        if isinstance(node, ast.Compare):
            check_compare(node, add)


def check_negated_is(node, add):
    """Report not x is None and its is-not variant."""
    compare = node.operand
    if not isinstance(compare, ast.Compare):
        return
    if len(compare.ops) != 1:
        return
    if not isinstance(compare.ops[0], (ast.Is, ast.IsNot)):
        return
    if is_none(compare.left) or is_none(compare.comparators[0]):
        add(
            "python-singletons",
            node.lineno,
            "write is None or is not None directly instead of "
            "negating the comparison",
        )


def check_compare(node, add):
    """Report singleton, boolean and direct type comparisons."""
    left = node.left
    for operator, right in zip(node.ops, node.comparators):
        if isinstance(operator, (ast.Eq, ast.NotEq)) and (
            is_none(left) or is_none(right)
        ):
            add(
                "python-singletons",
                node.lineno,
                "compare None with is or is not, not equality",
            )
        if isinstance(
            operator, (ast.Eq, ast.NotEq, ast.Is, ast.IsNot)
        ) and (is_boolean(left) or is_boolean(right)):
            add(
                "python-boolean-comparison",
                node.lineno,
                "do not compare booleans with ==, !=, is or is not",
            )
        if isinstance(
            operator, (ast.Eq, ast.NotEq, ast.Is, ast.IsNot)
        ) and (is_type_call(left) or is_type_call(right)):
            add(
                "python-type-check",
                node.lineno,
                "use isinstance() instead of comparing type()",
            )
        left = right


def add_naming_findings(tree, add):
    """Check Python naming and method receiver conventions."""
    parents = {}
    for parent in ast.walk(tree):
        for child in ast.iter_child_nodes(parent):
            parents[child] = parent

    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            check_function_name(node, add)
            check_function_parameters(node, parents, add)
        elif isinstance(node, ast.ClassDef):
            check_class_name(node, add)


def is_dunder(name):
    """Whether a name is a Python dunder."""
    return name.startswith("__") and name.endswith("__")


def check_snake(name, kind, line, add):
    """Report snake_case violations and ambiguous short names."""
    if name in {"l", "O", "I"}:
        add(
            "python-naming",
            line,
            f'{kind} "{name}" is ambiguous; use a descriptive name',
        )
        return
    if is_dunder(name):
        return
    core = name.lstrip("_")
    if core and not SNAKE.match(core):
        add(
            "python-naming",
            line,
            f'{kind} "{name}" should use snake_case',
        )


def check_function_name(node, add):
    """Check a function or method name."""
    check_snake(node.name, "function", node.lineno, add)


def check_class_name(node, add):
    """Check a class name."""
    core = node.name.lstrip("_")
    if core and not CAPWORDS.match(core):
        add(
            "python-naming",
            node.lineno,
            f'class "{node.name}" should use CapWords',
        )


def decorator_names(node):
    """Return the final identifier of each decorator."""
    names = []
    for decorator in node.decorator_list:
        target = (
            decorator.func
            if isinstance(decorator, ast.Call)
            else decorator
        )
        if isinstance(target, ast.Name):
            names.append(target.id)
        elif isinstance(target, ast.Attribute):
            names.append(target.attr)
    return names


def positional_arguments(arguments):
    """Return positional arguments in order."""
    return [*arguments.posonlyargs, *arguments.args]


def all_argument_names(arguments):
    """Return every declared argument name."""
    names = [
        argument.arg
        for argument in [
            *arguments.posonlyargs,
            *arguments.args,
            *arguments.kwonlyargs,
        ]
    ]
    if arguments.vararg is not None:
        names.append(arguments.vararg.arg)
    if arguments.kwarg is not None:
        names.append(arguments.kwarg.arg)
    return names


def check_function_parameters(node, parents, add):
    """Check argument names and self or cls receiver."""
    for name in all_argument_names(node.args):
        check_snake(name, "argument", node.lineno, add)

    if not isinstance(parents.get(node), ast.ClassDef):
        return
    if is_dunder(node.name):
        return
    decorators = set(decorator_names(node))
    if "staticmethod" in decorators:
        return
    positional = positional_arguments(node.args)
    expected = "cls" if "classmethod" in decorators else "self"
    if not positional:
        add(
            "python-naming",
            node.lineno,
            f'method "{node.name}" has no {expected} argument',
        )
    elif positional[0].arg != expected:
        add(
            "python-naming",
            node.lineno,
            f'method "{node.name}" first argument is '
            f'"{positional[0].arg}"; use "{expected}"',
        )
