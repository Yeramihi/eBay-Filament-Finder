#!/usr/bin/env python3
"""Create a publishable extension zip without development-only controls."""
import argparse
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEV = re.compile(r"/\* DEV_ONLY_START \*/.*?/\* DEV_ONLY_END \*/", re.S)

def package(destination):
    manifest = json.loads((ROOT / "manifest.json").read_text())
    manifest.pop("version_name", None)
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, indent=2) + "\n")
        for folder in ("js", "html", "css", "images"):
            for path in sorted((ROOT / folder).rglob("*")):
                if not path.is_file() or path.name.startswith("."):
                    continue
                data = path.read_bytes()
                if path.suffix in (".js", ".html", ".css"):
                    data = DEV.sub("", data.decode()).encode()
                archive.writestr(str(path.relative_to(ROOT)), data)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    package(args.destination)
