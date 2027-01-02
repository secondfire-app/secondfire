"""Stage the unchanged official engine and hash-locked runtime wheels at build time."""
import argparse
import hashlib
import importlib.metadata
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib
import urllib.request
from pathlib import Path

VERSION, REVISION, DIGEST = "0.6.0", "fa158a33c32015ba89e0bc81e23e38678ca09824", "eebccc817b000363d24db0769e7049b9ecb027b96ade3612b174bb299b4d1945"
SOURCE = f"https://codeload.github.com/walidboulanouar/freefall/tar.gz/{REVISION}"
PLATFORMS = {
    "linux-x64": ("linux", "x86_64-unknown-linux-gnu"),
    "linux-arm64": ("linux", "aarch64-unknown-linux-gnu"),
    "darwin-arm64": ("darwin", "aarch64-apple-darwin"),
    "darwin-x64": ("darwin", "x86_64-apple-darwin"),
    "win32-arm64": ("win32", "aarch64-pc-windows-msvc"),
    "win32-x64": ("win32", "x86_64-pc-windows-msvc"),
}


def download(url, digest, path):
    with urllib.request.urlopen(url, timeout=90) as response, path.open("wb") as file:
        shutil.copyfileobj(response, file)
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != digest:
            raise ValueError(f"Bad checksum for {path.name}")


# The WebSocket server, capture and compatible local model client. No MCP, capture drivers, voice,
# pointer or self-updater. The installed official Python sources remain unchanged.
SERVER_WHEELS = {
    "anyio", "certifi", "h11", "httpcore", "httpx", "idna", "pillow",
    "python-socks", "typing-extensions", "websockets",
}


def locked_dependencies(source, platform, version=VERSION):
    project = tomllib.loads((source / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    if (project["name"], project["version"]) != ("freefall", version):
        raise ValueError("Unexpected Freefall release")
    lock = "brain-lock-windows.txt" if platform == "win32" else "brain-lock.txt"
    entries = (source / "scripts" / lock).read_text(encoding="utf-8").replace("\\\n", "").splitlines()
    by_pin = {line.split()[0].lower(): line for line in entries if " --hash=sha256:" in line}
    pins = {spec.split("==")[0].lower(): spec.lower() for spec in project["dependencies"] if ";" not in spec}
    return [by_pin[pins[name]] for name in sorted(SERVER_WHEELS)]


def stage(destination, target, uv):
    platform, triplet = PLATFORMS[target]
    vendor = destination / "vendor"
    vendor.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / f"freefall-{REVISION}"
        archive = Path(work) / "freefall.tar.gz"
        download(SOURCE, DIGEST, archive)
        with tarfile.open(archive, "r:gz") as bundle:
            bundle.extractall(work, filter="data")
        requirements = Path(work) / "runtime.txt"
        requirements.write_text("\n".join(locked_dependencies(source, platform)) + "\n")
        # A later release may run on these wheels only when it locks the very same ones.
        shutil.copyfile(requirements, destination / "runtime-lock.txt")
        subprocess.run([
            uv, "--no-config", "--no-cache", "pip", "install", "--no-deps", "--only-binary=:all:",
            "--require-hashes", "--python-version", "3.13", "--python-platform", triplet,
            "--target", str(vendor), "-r", str(requirements),
        ], check=True)
        for folder in ("bin", "Scripts"):
            shutil.rmtree(vendor / folder, ignore_errors=True)
        shutil.copytree(source / "src" / "freefall", vendor / "freefall")
        shutil.copyfile(source / "LICENSE", destination / "Freefall-LICENSE.txt")
        shutil.copyfile(source / "protocol" / "freefall-protocol.v1.json", destination / "protocol.json")
    (destination / "VERSION").write_text(VERSION, encoding="ascii")
    write_notices(destination)


def write_notices(destination):
    packages = list(importlib.metadata.distributions(path=[str(destination / "vendor")]))
    found = {package.name.lower().replace("_", "-") for package in packages}
    if found != SERVER_WHEELS or len(found) != len(packages):
        raise ValueError("Unexpected Freefall distribution set")
    notices = [f"Freefall {VERSION}", SOURCE, (destination / "Freefall-LICENSE.txt").read_text(encoding="utf-8")]
    for package in sorted(packages, key=lambda p: p.name.lower()):
        notices.extend([f"\n{package.name} {package.version}",
                        f"https://pypi.org/project/{package.name}/{package.version}/"])
        files = [f for f in package.files or [] if re.match(
            r"^[^/]+\.dist-info/(licenses/.*|(?:licen[cs]e|notice|copying|authors)[^/]*)$",
            str(f), re.I,
        )]
        if not files:
            raise ValueError(f"Missing dependency notice for {package.name}")
        for path in files:
            text = path.read_text(encoding="utf-8")
            if not text.strip():
                raise ValueError(f"Empty dependency notice for {package.name}")
            notices.append(text)
    notices.append("This software is based in part on the work of the Independent JPEG Group.\n"
                   "Portions of this software are copyright © 1996–2002, 2006 The FreeType Project "
                   "(www.freetype.org). "
                   "All rights reserved.")
    (destination / "THIRD-PARTY-NOTICES.txt").write_text("\n".join(notices), encoding="utf-8")


def bot_notices(destination):
    # The system packages and their common license texts remain installed in the image.
    # Include the X11 libraries Pillow carries separately in its Linux wheels.
    packages = [f"python{sys.version_info.major}.{sys.version_info.minor}", "python3-gi", "python3-xlib",
                "at-spi2-core", "gir1.2-atspi-2.0", "xinput", "libxau6", "libxcb1"]
    with (destination / "THIRD-PARTY-NOTICES.txt").open("a", encoding="utf-8") as file:
        for package in packages:
            path = Path("/usr/share/doc") / package / "copyright"
            file.write(f"\n{package} ({path})\n{path.read_text(encoding='utf-8')}\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path)
    parser.add_argument("target", choices=PLATFORMS)
    parser.add_argument("--uv", default="uv")
    args = parser.parse_args()
    stage(args.destination, args.target, args.uv)
    bot_notices(args.destination)
