"""Check the upstream release and run boundary tests in a temporary source tree."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib
import urllib.request
from pathlib import Path

from stage import DIGEST, REVISION, VERSION

HERE = Path(__file__).resolve().parent
PROJECT = "walidboulanouar/freefall"


def github(path):
    with urllib.request.urlopen(f"https://api.github.com/repos/{PROJECT}/{path}", timeout=30) as reply:
        return json.load(reply)


def check(reviewed_digest):
    tag = github("releases/latest")["tag_name"]
    if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag):
        raise SystemExit("Unrecognized release tag")
    newer = tuple(map(int, tag[1:].split("."))) > tuple(map(int, VERSION.split(".")))
    print("FREEFALL_UPDATE_AVAILABLE=" + ("yes" if newer else "no"), flush=True)
    revision = github(f"commits/{tag}")["sha"]
    if not re.fullmatch("[a-f0-9]{40}", revision):
        raise SystemExit("Unrecognized revision")
    current = (tag, revision) == ("v" + VERSION, REVISION)
    print(f"Pinned v{VERSION}, latest {tag} at {revision}", flush=True)
    if not current and not newer:
        raise SystemExit("Pinned release moved or latest release is older. Review release identity.")
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        archive = root / "release.tar.gz"
        with urllib.request.urlopen(f"https://codeload.github.com/{PROJECT}/tar.gz/{revision}", timeout=90) as response:
            with archive.open("wb") as file:
                shutil.copyfileobj(response, file)
        with archive.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        if digest != (DIGEST if current else reviewed_digest):
            raise SystemExit(f"Review the archive before testing. SHA-256 {digest}")
        with tarfile.open(archive, "r:gz") as bundle:
            bundle.extractall(root, filter="data")
        source = root / f"freefall-{revision}"
        project = tomllib.loads((source / "pyproject.toml").read_text())["project"]
        if (project["name"], "v" + project["version"]) != ("freefall", tag):
            raise SystemExit("Release identity mismatch")
        # Prefer the candidate over site-packages, with only the already available wheels.
        work = root / "tests"
        work.mkdir()
        (work / "VERSION").write_text(tag[1:], encoding="ascii")
        shutil.copytree(source / "src/freefall", work / "vendor/freefall")
        for path in ("continuous.py", "pilot_work.py", "bridge.py", "tests/test_bridge.py", "tests/test_continuous.py"):
            shutil.copyfile(HERE / path, work / Path(path).name)
        subprocess.run([sys.executable, "-I", "-B", "-c",
                        "import sys,unittest;sys.path.insert(0,'.');unittest.main(module=None)",
                        "test_bridge.SessionTest", "test_continuous.SessionTest", "test_continuous.PilotTest"], cwd=work,
                       env={"HOME": temp, "USERPROFILE": temp}, check=True)
    if not current:
        raise SystemExit("Hooks passed. Update the reviewed pin and rebuild before enabling.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--reviewed-sha256")
    check(parser.parse_args().reviewed_sha256)
