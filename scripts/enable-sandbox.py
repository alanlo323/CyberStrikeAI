"""Enable the task-container backend in a live config.yaml.

Run from the repository root against a mounted config file:

    python scripts/enable-sandbox.py D:/csai-docker-data/config/config.yaml \
        --host-root /run/desktop/mnt/host/d/csai-docker-data/workspace \
        --image cyberstrike-ai:kali

It edits only the operations.sandbox block and agent.workspace_root_dir, keeps
comments on untouched lines, and prints the resulting block for verification.
"""

import argparse
import re
import sys
from pathlib import Path


def replace_block(text, section_key, values):
    """Replace scalar values inside a two-space-indented YAML block."""
    lines = text.splitlines(keepends=True)
    start = None
    for index, line in enumerate(lines):
        if re.match(rf"^  {section_key}:\s*$", line):
            start = index
            break
    if start is None:
        raise SystemExit(f"could not find '  {section_key}:' in the config")

    end = len(lines)
    for index in range(start + 1, len(lines)):
        line = lines[index]
        if line.strip() and not line.startswith("   "):
            end = index
            break

    seen = set()
    for index in range(start + 1, end):
        match = re.match(r"^(\s+)([a-z_]+):", lines[index])
        if not match:
            continue
        key = match.group(2)
        if key in values:
            indent = match.group(1)
            lines[index] = f"{indent}{key}: {values[key]}\n"
            seen.add(key)

    missing = [key for key in values if key not in seen]
    if missing:
        insert_at = end
        block = "".join(f"    {key}: {values[key]}\n" for key in missing)
        lines.insert(insert_at, block)
    return "".join(lines)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("config", type=Path)
    parser.add_argument("--host-root", required=True)
    parser.add_argument("--image", default="cyberstrike-ai:kali")
    parser.add_argument("--workspace", default="/app/workspace")
    args = parser.parse_args()

    text = args.config.read_text(encoding="utf-8")
    text = replace_block(text, "sandbox", {
        "enabled": "true",
        "image": args.image,
        "host_workspace_root": args.host_root,
    })
    # The workspace must live on the volume that is also visible to the daemon.
    text = re.sub(r"^  workspace_root_dir:.*$", f"  workspace_root_dir: {args.workspace}", text, count=1, flags=re.M)

    args.config.write_text(text, encoding="utf-8")

    match = re.search(r"^  sandbox:\n(?:    .*\n)+", text, flags=re.M)
    print(match.group(0) if match else "sandbox block not found")
    for line in text.splitlines():
        if "workspace_root_dir" in line:
            print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
