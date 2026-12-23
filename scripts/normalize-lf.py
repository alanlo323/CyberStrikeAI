"""Convert CRLF to LF for the scripts a Linux container executes.

Run from the repository root: python scripts/normalize-lf.py
"""

import sys
from pathlib import Path

TARGETS = [
    "run.sh",
    "upgrade.sh",
    "docker/entrypoint.sh",
    "docker/healthcheck.sh",
    "scripts/build-pi-runtime.sh",
    "scripts/check-pi-only.sh",
    "scripts/extract-release-notes.sh",
    "scripts/test-plugin-auth.sh",
]

changed = 0
for name in TARGETS:
    path = Path(name)
    data = path.read_bytes()
    normalized = data.replace(b"\r\n", b"\n")
    if normalized != data:
        path.write_bytes(normalized)
        changed += 1
        print(f"normalized {name}")
print(f"{changed} file(s) changed")
sys.exit(0)
