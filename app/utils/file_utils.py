"""Atomic JSON file read/write helpers."""
import json
import os
from pathlib import Path


def read_json(path: Path, default=None):
    """Read JSON file; return default if missing or invalid."""
    if default is None:
        default = {}
    if not path.exists():
        return default.copy() if isinstance(default, dict) else default
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError) as e:
        print(f'Warning: failed to read {path}: {e}')
        return default.copy() if isinstance(default, dict) else default


def write_json_atomic(path: Path, data) -> None:
    """Write JSON atomically via temp file + rename."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, default=str)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
