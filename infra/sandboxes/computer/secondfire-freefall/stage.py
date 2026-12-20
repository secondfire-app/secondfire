"""Stage the unchanged official engine and hash-locked runtime wheels at build time."""
import argparse
import hashlib
import importlib.metadata
import re
import shutil
import subprocess
import tarfile
import tempfile
import tomllib
import urllib.request
from pathlib import Path

REVISION = "8fc22dd0255aebf05d1aa777dd2920ebdcdd472a"  # v0.3.0
SOURCE = f"https://codeload.github.com/walidboulanouar/freefall/tar.gz/{REVISION}"
DIGEST = "5d19fe200c88838aa18325b6a6969c311d799bee8b71dfe540a7461db8e1339b"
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


# Only the WebSocket server in local Demo mode. No MCP, capture drivers, voice,
# pointer or self-updater. The installed official Python sources remain unchanged.
SERVER_WHEELS = {
    "anyio", "certifi", "h11", "httpcore", "httpx", "idna", "pillow",
    "python-socks", "typing-extensions", "websockets",
}


def locked_dependencies(source, platform):
    project = tomllib.loads((source / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    if (project["name"], project["version"]) != ("freefall", "0.3.0"):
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
    write_notices(destination)


def write_notices(destination):
    packages = list(importlib.metadata.distributions(path=[str(destination / "vendor")]))
    notices = ["Freefall 0.3.0", SOURCE, (destination / "Freefall-LICENSE.txt").read_text(encoding="utf-8")]
    for package in sorted(packages, key=lambda p: p.name.lower()):
        notices.append(f"\n{package.name} {package.version}")
        files = [f for f in package.files or [] if re.match(
            r"^[^/]+\.dist-info/(licenses/.*|(?:licen[cs]e|notice|copying|authors)[^/]*)$",
            str(f), re.I,
        )]
        if not files:
            raise ValueError(f"Missing dependency notice for {package.name}")
        for path in files:
            notices.append(path.read_text(encoding="utf-8"))
    (destination / "THIRD-PARTY-NOTICES.txt").write_text("\n".join(notices), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path)
    parser.add_argument("target", choices=PLATFORMS)
    parser.add_argument("--uv", default="uv")
    args = parser.parse_args()
    stage(args.destination, args.target, args.uv)
