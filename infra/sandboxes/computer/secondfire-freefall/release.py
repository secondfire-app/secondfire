"""Put one official Freefall release beside the engine of this image and try it. It switches nothing.

The source is checked against its reviewed SHA-256 before anything in it is read, and copied unchanged.
Nothing gets installed: a release runs on the wheels of the image, or not until the image is rebuilt.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stage import download, locked_dependencies

SOURCE = "https://codeload.github.com/walidboulanouar/freefall/tar.gz/"
CLIENTS = ("bridge.py", "continuous.py", "pilot_work.py")
TRIAL = ("test_bridge.SessionTest", "test_continuous.SessionTest", "test_continuous.PilotTest")


def trial(engine, candidate, tests, work):
    """The offline session tests of our clients, with the engine of the candidate."""
    for name in CLIENTS:
        shutil.copyfile(engine / name, work / name)
    for name in ("test_bridge.py", "test_continuous.py"):
        shutil.copyfile(tests / name, work / name)
    shutil.copyfile(candidate / "VERSION", work / "VERSION")
    shutil.copytree(candidate / "vendor", work / "vendor")
    subprocess.run(
        [sys.executable, "-I", "-B", "-S", "-c",
         "import sys,unittest;sys.path.insert(0,'.');unittest.main(module=None)", *TRIAL],
        cwd=work, env={"HOME": str(work), "USERPROFILE": str(work), "PATH": os.defpath},
        stdout=sys.stderr, check=True, timeout=600,
    )


def prepare(engine, releases, version, revision, digest, tests=None, fetch=download):
    """The name of the release, once it is complete and passed. Nothing of one that did not is kept."""
    name = f"{version}-{digest[:12]}"
    ready = releases / name
    if ready.is_dir():
        return name
    releases.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=releases, prefix=".trial-") as temp:
        root = Path(temp)
        archive = root / "freefall.tar.gz"
        fetch(SOURCE + revision, digest, archive)
        with tarfile.open(archive, "r:gz") as bundle:
            bundle.extractall(root / "source", filter="data")
        source = root / "source" / f"freefall-{revision}"
        platform = "win32" if sys.platform == "win32" else "linux"
        wanted = "\n".join(locked_dependencies(source, platform, version)) + "\n"
        if wanted != (engine / "runtime-lock.txt").read_text():
            raise ValueError("This release needs other libraries. It comes with the next full install.")
        candidate = root / "candidate"
        shutil.copytree(engine / "vendor", candidate / "vendor", ignore=shutil.ignore_patterns("freefall"))
        shutil.copytree(source / "src" / "freefall", candidate / "vendor" / "freefall")
        shutil.copyfile(source / "LICENSE", candidate / "Freefall-LICENSE.txt")
        (candidate / "VERSION").write_text(version, encoding="ascii")
        (root / "work").mkdir()
        trial(engine, candidate, tests or Path(__file__).resolve().parent, root / "work")
        candidate.rename(ready)
    return name


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", type=Path)
    parser.add_argument("releases", type=Path)
    parser.add_argument("version")
    parser.add_argument("revision")
    parser.add_argument("digest")
    args = parser.parse_args()
    print(prepare(args.engine.resolve(), args.releases.resolve(), args.version, args.revision, args.digest))
