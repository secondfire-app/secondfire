"""Build the isolated, redistributable Freefall runtime without installing on the build host."""
import argparse
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parents[2] / "infra" / "sandboxes" / "computer" / "secondfire-freefall"
sys.path.insert(0, str(ENGINE))

from stage import PLATFORMS, download, stage

# Same CPython release as the official Freefall 0.3.2 Mac package.
PYTHON = "3.13.18"
RELEASE = "20261124"
# License paths from PYTHON.json in the six matching full distributions. The
# stripped archives omit the licenses directory. Pin its source to the same release.
NOTICE_REVISION = "48d61fcd7d85d7013b95576f62f779008c316a63"
NOTICE_DIGEST = "ca344c08ea7717d1b81fc915f4545098e0c60483137dbc47ce3c3588389e53dc"
CHECKSUMS = {
    "darwin-arm64": "296f0903cccda15a5c9d3d8393cd2204718aeffd9b095a00f812d75c7b1c0967",
    "darwin-x64": "bb16e167ec9e38368118ce3e43ba2c7852fea2cdba16e1852555a8997747f78a",
    "linux-x64": "b56ceb4fc1d8f0c49b7bd4dc91cd176bad7b86a88b9fc509bae6b10b3ee36692",
    "linux-arm64": "300d388cef58ff23f101e1a41512dc51db9adae136b138c61af9ae1b1d9703a7",
    "win32-arm64": "cacad3e38a40d320a9c0ef604efba46b3126239eeaa7cd4ad8765af9382d7e21",
    "win32-x64": "a455077dd29dd8637b3ab6d745fc0a210d3504a0dd6bd31195ce1e11a81ec9ae",
}

# Build tool only. Use its single executable in a temporary directory.
WHEELS = {
    "darwin-arm64": ("macosx_11_0_arm64", "5da0401c0898b5fe767968f5a72f27525276b119d69e0c7c25b721f63ecef650"),
    "darwin-x64": ("macosx_10_12_x86_64", "13e1f008a379b71f07a2f8caf62c0baac9d9039f4238e2e9192f7ddcfc0a1913"),
    "linux-arm64": ("manylinux_2_17_aarch64.manylinux2014_aarch64.musllinux_1_1_aarch64",
                    "b466eb0f74645883df52446d54474905e8515d75fdf0b313bf099dedc3237896"),
    "linux-x64": ("manylinux_2_17_x86_64.manylinux2014_x86_64",
                  "a63d18a0aa38ee9f21a5406afbbaeb41303bcd954be9d6b7c1b95ac275e53958"),
    "win32-x64": ("win_amd64", "dcbc531a96762569bbfe9639b4f45f00aabff51f427540711f63e7c23f225fdf"),
    "win32-arm64": ("win_arm64", "76b48a93e5c9e38cf3b41dcb02f9170935dcb9cd2f99aa0dd44caaa2d8dc2b9d"),
}


def host():
    arch = {"aarch64": "arm64", "arm64": "arm64", "x86_64": "x64", "amd64": "x64"}
    return f"{sys.platform}-{arch[platform.machine().lower()]}"


def build_tool(work):
    tag, digest = WHEELS[host()]
    name = f"uv-0.12.19-py3-none-{tag}.whl"
    archive = work / name
    download(f"https://files.pythonhosted.org/packages/py3/u/uv/{name}", digest, archive)
    tool = work / ("uv.exe" if sys.platform == "win32" else "uv")
    with zipfile.ZipFile(archive) as wheel:
        tool.write_bytes(wheel.read(f"uv-0.12.19.data/scripts/{tool.name}"))
    tool.chmod(0o755)
    return tool


def runtime_file(entry, directory):
    # Filter before extraction. Unix terminfo aliases can form cycles on macOS volumes
    # that ignore case. Do not ship package installers, headers or a second graphical toolkit.
    name = entry.name
    if re.match(r"python/(share|include|Scripts|libs|tcl)(/|$)", name):
        return None
    if name.startswith("python/bin/") and name != "python/bin/python3.13":
        return None
    if re.match(r"python/(lib|DLLs)/(lib)?(tk|tcl|itcl|thread|pkgconfig|_tkinter)", name):
        return None
    if re.match(r"python/lib/python3.13/lib-dynload/_(dbm|tkinter)\.", name):
        return None
    if re.match(r"python/(lib/python3.13|Lib)/(site-packages|ensurepip|test|idlelib|tkinter|turtledemo|config-[^/]+)(/|$)", name):
        return None
    return tarfile.data_filter(entry, directory)


def runtime(work, root, target):
    _, triplet = PLATFORMS[target]
    name = f"cpython-{PYTHON}+{RELEASE}-{triplet}-install_only_stripped.tar.gz"
    url = f"https://github.com/astral-sh/python-build-standalone/releases/download/{RELEASE}/{name}"
    archive = work / name
    download(url, CHECKSUMS[target], archive)
    with tarfile.open(archive, "r:gz") as bundle:
        bundle.extractall(root, filter=runtime_file)
    python = root / "python"
    windows = target.startswith("win32")
    lib = python / ("Lib" if windows else "lib/python3.13")
    exe = python / ("python.exe" if windows else "bin/python3.13")
    if not exe.is_file() or not (lib / "encodings" / "__init__.py").is_file():
        raise ValueError("Missing embedded interpreter")
    return exe


def runtime_notices(work, root, target):
    archive = work / "notices.tar.gz"
    url = f"https://codeload.github.com/astral-sh/python-build-standalone/tar.gz/{NOTICE_REVISION}"
    download(url, NOTICE_DIGEST, archive)
    names = ["cpython", "bzip2", "libffi", "liblzma", "libuuid", "openssl-3", "sqlite", "zlib", "expat"]
    if not target.startswith("win32"):
        names.extend(["libedit", "mpdecimal", "ncurses", "zlib-ng"])
    if target.startswith("linux"):
        names.extend(["libXau", "libxcb"])  # Pillow
    installed = root / "python" / ("LICENSE.txt" if target.startswith("win32") else "lib/python3.13/LICENSE.txt")
    with tarfile.open(archive, "r:gz") as bundle, (root / "THIRD-PARTY-NOTICES.txt").open(
        "a", encoding="utf-8",
    ) as file:
        file.write(f"\nCPython {PYTHON} ({target})\n"
                   f"https://github.com/astral-sh/python-build-standalone/releases/tag/{RELEASE}\n"
                   f"{installed.read_text(encoding='utf-8')}\n")
        for name in names:
            path = f"python-build-standalone-{NOTICE_REVISION}/LICENSE.{name}.txt"
            with bundle.extractfile(path) as source:
                text = source.read().decode("utf-8")
            if not text.strip():
                raise ValueError(f"Empty license for {name}")
            file.write(f"\n{name}\n{text}\n")


def prepare(root, target, worker=False):
    with tempfile.TemporaryDirectory() as work:
        temp = Path(work)
        stage(root, target, str(build_tool(temp)))
        exe = runtime(temp, root, target)
        runtime_notices(temp, root, target)
        for file in (("continuous.py", "pilot_work.py", "bridge.py") if worker else ("target.js", "bridge.py")):
            shutil.copyfile(ENGINE / file, root / file)
        if worker:
            # What a later official release is prepared and tried with.
            (root / "trial").mkdir()
            for file in ("stage.py", "release.py", "tests/test_bridge.py", "tests/test_continuous.py"):
                shutil.copyfile(ENGINE / file, root / "trial" / Path(file).name)
        if not worker:
            for file in ("record.html", "panel.js"):
                shutil.copyfile(HERE / file, root / file)
        if target == host():
            subprocess.run([exe, "-I", "-B", "-S", "-c",
                            'import sys; sys.path.insert(0,"."); import bridge, freefall.server; bridge.check_version()'],
                           cwd=root, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path)
    parser.add_argument("target", choices=CHECKSUMS)
    parser.add_argument("--worker", action="store_true")
    args = parser.parse_args()
    prepare(args.destination.resolve(), args.target, args.worker)
