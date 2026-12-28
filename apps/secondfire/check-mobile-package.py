#!/usr/bin/env python3
"""Check a Secondfire release bundle, APK, or built iOS app for old display names and upstream destinations."""

import argparse
import plistlib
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


# Technical names such as com.rakazo.app, rakazo.session, @secondfire/core,
# x-rakazo-space-id and rakazo:// are part of the installed app's contracts.
PREVIOUS_NAME = re.compile(
    r"(?<![\w./@:-])(?:Koala Team|rakazo|(?-i:Pixel))(?![\w/-]|\.[\w$]|:(?:[\w/{]|[\"']|\s*\{))",
    re.IGNORECASE | re.ASCII,
)
PLIST_LABEL = re.compile(r"CFBundle(?:DisplayName|Name)|.*UsageDescription|NSHumanReadableCopyright")
JS_LABEL = re.compile(
    r"""(?:title|children|label|accessibilityLabel|placeholder|message|text|alert|setTitle)["']?\s*[:=(]\s*$""",
    re.IGNORECASE,
)
VISIBLE_SCHEME = re.compile(
    r"""(?:title|children|label|accessibilityLabel|placeholder|message|text|alert|setTitle)["']?\s*[:=(]\s*["'`][^"'`]*\brakazo://""",
    re.IGNORECASE | re.ASCII,
)


# These two complete sentences are Lingui lookup ids. The credits error is also
# a wire value used by a switch. Check the translated values, not the ids.
LOOKUPS = (
    "Connect your own API key in Models or choose Rakazo credits in Billing.",
    "Self-hosting setup: install the CLI on the computer running Rakazo, run this command to sign in, then select Verify.",
)
LOOKUP_PATTERNS = tuple(
    re.compile(
        rf"""(?:\\?["']){re.escape(key)}(?:\\?["'])\s*:"""
        rf"""|\bid\s*:\s*["']{re.escape(key)}["']"""
        rf"""|\bHOSTED_MODEL_CREDITS_REQUIRED_ERROR\s*=\s*["']{re.escape(key)}["']"""
    )
    for key in LOOKUPS
)
HERMES_MAGIC = bytes.fromhex("c61fbc03c103191f")
BUNDLE_SUFFIXES = (".jsbundle", ".bundle", ".js", ".hbc")
JS_COMMENTS_AND_STRINGS = re.compile(
    r'"(?:\\.|[^"\\\n])*"'
    r"|'(?:\\.|[^'\\\n])*'"
    r"|`(?:\\.|[^`\\\n])*`"
    r"|(?<=[(,=:\[!&|?{};\n])[ \t]*/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n])+/"
    r"|/\*[\s\S]*?\*/"
    r"|//[^\n]*",
)


def strip_js_comments(text):
    def replace(match):
        token = match.group(0)
        if token.startswith("/*"):
            return "\n" if "\n" in token else " "
        if token.startswith("//"):
            return ""
        return token

    return JS_COMMENTS_AND_STRINGS.sub(replace, text)


def visible_in_script(text):
    text = strip_js_comments(text)
    for pattern in LOOKUP_PATTERNS:
        text = pattern.sub("", text)
    if VISIBLE_SCHEME.search(text):
        yield "rakazo"
    for match in PREVIOUS_NAME.finditer(text):
        start, end = match.span()
        # A bare token is also a stored enum, a slug, a registry name or an MCP id.
        quote = text[start - 1:start]
        if (match.group().lower() == "rakazo" and quote in ('"', "'", "`")
                and text[end:end + 1] == quote):
            before = text[max(0, start - 60):start - 1]
            if before.strip() and not JS_LABEL.search(before):
                continue
        yield match.group().lower()


def visible_labels(data, name):
    file = name.split("!")[-1]
    if file.endswith((".plist", ".strings")):
        try:
            values = plistlib.loads(data)
        except plistlib.InvalidFileException:
            # Localized .strings files can be plain text instead of binary property lists.
            pass
        else:
            if isinstance(values, dict):
                for key, value in values.items():
                    if file.endswith("Info.plist") and not PLIST_LABEL.fullmatch(key):
                        continue
                    if isinstance(value, str):
                        yield from (m.lower() for m in PREVIOUS_NAME.findall(value))
            return
    is_bundle = name == "Metro bundle" or file.endswith(BUNDLE_SUFFIXES)
    if is_bundle:
        # Metro checks the complete JS before Hermes packs its string table.
        if not data.startswith(HERMES_MAGIC):
            yield from visible_in_script(data.decode("utf-8", errors="replace"))
            return
    elif not file.endswith((".plist", ".strings", ".xml", ".arsc")):
        return
    for sample in text_samples(data):
        if is_bundle:
            for key in LOOKUPS:
                sample = sample.replace(key, "")
        for match in PREVIOUS_NAME.finditer(sample):
            yield match.group().lower()


def text_samples(data):
    for codec, offset in (
        ("latin1", 0), ("utf-16-le", 0), ("utf-16-le", 1),
        ("utf-16-be", 0), ("utf-16-be", 1),
    ):
        yield data[offset:].decode(codec, errors="replace")


def scan_bytes(data, name):
    # APK resources and Hermes string tables can store strings as UTF-16 at either byte alignment.
    addresses = set()
    for sample in text_samples(data):
        addresses.update(match.lower() for match in AUTHOR_ADDRESSES.findall(sample))
    for address in sorted(addresses):
        yield f"{name}: {address}"
    for label in sorted(set(visible_labels(data, name))):
        yield f"{name}: previous product name '{label}' in mobile copy"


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
            print(f"No previous product names or original author addresses in {path}")
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
