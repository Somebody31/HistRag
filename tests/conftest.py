"""Root pytest configuration (registers --eval-limit for all invocations)."""

from __future__ import annotations

import pytest


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--eval-limit",
        action="store",
        type=int,
        default=0,
        help="Optional stratified cap on LLM-judged cases per category (0 = run full suite).",
    )
    parser.addoption(
        "--fresh-eval",
        action="store_true",
        default=False,
        help="Ignore any saved per-case eval checkpoint in tests/evals/.cache/ and re-run all LLM calls.",
    )


@pytest.fixture(scope="session")
def eval_limit(request: pytest.FixtureRequest) -> int:
    val = int(request.config.getoption("--eval-limit"))
    if val < 0:
        raise pytest.UsageError("--eval-limit must be >= 0 (use 0 to run all cases).")
    return val


@pytest.fixture(scope="session")
def fresh_eval(request: pytest.FixtureRequest) -> bool:
    return bool(request.config.getoption("--fresh-eval"))
