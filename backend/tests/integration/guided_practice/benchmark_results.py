"""What the hand-run guided benchmarks share: the model, where results go, and how they add up."""

import hashlib
import json
import math
import os
import tempfile
from collections.abc import Iterable, Sequence
from dataclasses import asdict
from pathlib import Path
from typing import Generic, TypeVar

PROVIDER = os.environ.get("OPEN_LANGUAGE_BENCH_PROVIDER", "claude")
MODEL = os.environ.get("OPEN_LANGUAGE_BENCH_MODEL", "sonnet")
OUTPUT_FOLDER = Path(os.environ.get("OPEN_LANGUAGE_BENCH_OUT") or tempfile.gettempdir())
"""Never in the repository: a run leaves only what someone chooses to write down."""
_DIGEST_LETTERS = 12

_Row = TypeVar("_Row")


def digest_of(sources: Iterable[Path]) -> str:
    code = b"".join(source.read_bytes() for source in sources)
    return hashlib.sha256(code).hexdigest()[:_DIGEST_LETTERS]


def version_of(modules: Iterable) -> str:
    """The model and a digest of all that decides a result, so that no two versions mix."""
    return f"{PROVIDER} {MODEL} {digest_of(Path(module.__file__) for module in modules)}"


def percentile_90(numbers: Sequence[float]) -> float:
    return sorted(numbers)[math.ceil(0.9 * len(numbers)) - 1]


class ResultsFile(Generic[_Row]):
    """Keeps the groups of one version, because each group may be a run of its own."""

    def __init__(self, path: Path, version: str, row_type: type[_Row]) -> None:
        self._path = path
        self._version = version
        self._row_type = row_type

    def add(self, group: int, rows: list[_Row]) -> list[_Row]:
        """Save a group in place of its earlier run; all that this version has so far."""
        saved = json.loads(self._path.read_text("utf-8")) if self._path.exists() else {}
        groups = saved.setdefault(self._version, {})
        groups[str(group)] = [asdict(row) for row in rows]
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._path.write_text(json.dumps(saved, ensure_ascii=False, indent=2), "utf-8")
        return [
            self._row_type(**row) for number in sorted(groups, key=int) for row in groups[number]
        ]
