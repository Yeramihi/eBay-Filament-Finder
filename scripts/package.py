#!/usr/bin/env python3
"""Build a Chrome Web Store archive from runtime extension files only."""
import argparse
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEV_ONLY = re.compile(r"/\* DEV_ONLY_START \*/.*?/\* DEV_ONLY_END \*/", re.S)
DEV_MARKER = re.compile(r"/\* DEV_ONLY_(?:START|END) \*/")
FOLDERS = ("js", "html", "css", "images")


def package(destination: Path) -> Path:
    """Write a clean ZIP with manifest.json at its root and return its path."""
    destination = destination.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    manifest.pop("version_name", None)
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, indent=2) + "\n")
        for folder in FOLDERS:
            for path in sorted((ROOT / folder).rglob("*")):
                if not path.is_file() or path.name.startswith("."):
                    continue
                relative = path.relative_to(ROOT).as_posix()
                data = path.read_bytes()
                if path.suffix in {".js", ".html", ".css"}:
                    content = data.decode("utf-8")
                    content = DEV_ONLY.sub("", content)
                    if DEV_MARKER.search(content):
                        raise ValueError(f"Unmatched development-only marker in {relative}")
                    data = content.encode("utf-8")
                archive.writestr(relative, data)
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    print(package(args.destination))
