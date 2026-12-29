"""Preparing a later release, with an invented source and invented tests. No network."""
import hashlib
import io
import shutil
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

# After the engine folder, so that only release.py and stage.py come from the sources.
sys.path.append(str(Path(__file__).resolve().parents[1]))
import release

REVISION = "a" * 40
WHEELS = sorted(release.locked_dependencies.__globals__["SERVER_WHEELS"])
LOCK = [f"{name}==1 --hash=sha256:00" for name in WHEELS]


def archive(folder, passes=True):
    files = {
        "pyproject.toml": '[project]\nname="freefall"\nversion="9.0.0"\ndependencies=['
        + ",".join(f'"{name}==1"' for name in WHEELS) + "]\n",
        "scripts/brain-lock.txt": "\n".join(LOCK),
        "scripts/brain-lock-windows.txt": "\n".join(LOCK),
        "src/freefall/__init__.py": f"PASSES = {passes}\n",
        "LICENSE": "invented",
    }
    path = folder / "source.tar.gz"
    with tarfile.open(path, "w:gz") as bundle:
        for name, text in files.items():
            info = tarfile.TarInfo(f"freefall-{REVISION}/{name}")
            info.size = len(text.encode())
            bundle.addfile(info, io.BytesIO(text.encode()))
    return path


class PrepareTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.engine, self.releases, self.tests = root / "engine", root / "releases", root / "tests"
        (self.engine / "vendor" / "freefall").mkdir(parents=True)
        (self.engine / "vendor" / "wheel.py").write_text("")
        for name in release.CLIENTS:
            (self.engine / name).write_text("")
        self.lock("\n".join(LOCK) + "\n")
        self.tests.mkdir()
        check = ("import sys,unittest\nsys.path.insert(0,'vendor')\nimport freefall\n"
                 "class SessionTest(unittest.TestCase):\n"
                 "    def test_engine(self):\n        self.assertTrue(freefall.PASSES)\n")
        (self.tests / "test_bridge.py").write_text(check)
        (self.tests / "test_continuous.py").write_text(check + "class PilotTest(SessionTest):\n    pass\n")

    def tearDown(self):
        self.temp.cleanup()

    def lock(self, text):
        (self.engine / "runtime-lock.txt").write_text(text)

    def prepare(self, passes=True, digest=None):
        source = archive(Path(self.temp.name), passes)
        real = hashlib.sha256(source.read_bytes()).hexdigest()

        def fetch(_url, expected, path):
            if expected != real:
                raise ValueError("Bad checksum")
            shutil.copyfile(source, path)

        return release.prepare(self.engine, self.releases, "9.0.0", REVISION, digest or real,
                               tests=self.tests, fetch=fetch)

    def kept(self):
        return [path.name for path in self.releases.iterdir()]

    def test_a_release_that_passes_is_kept_with_the_wheels_of_the_image(self):
        name = self.prepare()
        self.assertEqual(self.kept(), [name])
        vendor = self.releases / name / "vendor"
        self.assertEqual((vendor / "freefall" / "__init__.py").read_text(), "PASSES = True\n")
        self.assertTrue((vendor / "wheel.py").exists())
        self.assertEqual((self.releases / name / "VERSION").read_text(), "9.0.0")

    def test_nothing_is_kept_of_an_altered_release_or_a_failed_trial(self):
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.prepare(digest="0" * 64)
        with self.assertRaises(release.subprocess.CalledProcessError):
            self.prepare(passes=False)
        self.lock("other==2\n")
        with self.assertRaisesRegex(ValueError, "other libraries"):
            self.prepare()
        self.assertEqual(self.kept(), [])


if __name__ == "__main__":
    unittest.main()
