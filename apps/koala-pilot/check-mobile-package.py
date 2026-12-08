#!/usr/bin/env python3
"""Check a Koala release bundle, APK, or built iOS app for upstream destinations."""

import argparse
import re
import sys
from pathlib import Path
from zipfile import ZipFile


AUTHOR_ADDRESSES = re.compile(
    r"rakazo\.com(?![\w-])|elie222|\brakazobot\b"
    r"|play\.google\.com/[^\s\"'<>]*com\.rakazo\.app"
    r"|apps\.apple\.com/[^\s\"'<>]*id6801531099"
    r"|07f7eb04-45e3-47fe-9374-99a2f991131e|(?<![\w.-])u\.expo\.dev(?![\w-])"
    r"|(?:[\w-]+\.)*ingest(?:\.[\w-]+)?\.sentry\.io(?![\w-])"
    r"|(?:app|us|eu|us-assets|eu-assets)(?:\.i)?\.posthog\.com",
    re.IGNORECASE | re.ASCII,
)


def scan_bytes(data, name):
    # APK resources and Hermes string tables can store strings as UTF-16 at either byte alignment.
    addresses = set()
    for codec, offset in (
        ("latin1", 0), ("utf-16-le", 0), ("utf-16-le", 1),
        ("utf-16-be", 0), ("utf-16-be", 1),
    ):
        sample = data[offset:].decode(codec, errors="replace")
        addresses.update(match.lower() for match in AUTHOR_ADDRESSES.findall(sample))
    for address in sorted(addresses):
        yield f"{name}: {address}"


def scan(path):
    if path == Path("-"):
        yield from scan_bytes(sys.stdin.buffer.read(), "Metro bundle")
    elif path.suffix == ".apk":
        with ZipFile(path) as apk:
            if "assets/index.android.bundle" not in apk.namelist():
                raise ValueError(f"{path}: missing Android JavaScript bundle")
            for entry in apk.infolist():
                if not entry.is_dir():
                    yield from scan_bytes(apk.read(entry), f"{path}!{entry.filename}")
    elif path.is_dir():
        if not (path / "main.jsbundle").is_file():
            raise ValueError(f"{path}: missing iOS JavaScript bundle")
        for entry in sorted(path.rglob("*")):
            if entry.is_file():
                yield from scan_bytes(entry.read_bytes(), str(entry))
    else:
        yield from scan_bytes(path.read_bytes(), str(path))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="+", type=Path)
    failed = False
    for path in parser.parse_args().paths:
        findings = list(scan(path))
        if findings:
            failed = True
            print("\n".join(findings))
        else:
            print(f"No original author addresses in {path}")
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
