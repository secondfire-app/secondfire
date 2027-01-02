#!/usr/bin/env python3
"""Check the unsigned Secondfire iPhone app. See docs/secondfire/IPHONE-RELEASE.md.

Nothing here may use a key: signing lives in a separate repository.
"""

import argparse
import os
import plistlib
import re
import subprocess
import sys
from pathlib import Path

BUNDLE_ID = "app.secondfire.ios"
DISPLAY_NAME = "Secondfire"
# App Store Connect accepts this build. The signing repository checks it again with its own copy of these values.
# docs/secondfire/IPHONE-RELEASE.md says how to change it.
XCODE, XCODE_BUILD = "27.3", "27C47"
VERSION = re.compile(r"\d+\.\d+\.\d+")
BUILD = re.compile(r"[1-9]\d{0,8}(\.\d{1,4}){0,2}")


class Stop(Exception):
    """A refusal with a message for the log."""


def run(what, *command):
    result = subprocess.run([str(part) for part in command], capture_output=True)
    if result.returncode:
        raise Stop(f"{what} failed (exit {result.returncode}).")
    return result


def read_plist(path):
    with open(path, "rb") as file:
        return plistlib.load(file)


def notice(args):
    """What the reviewer checks and the signing repository asks for."""
    values = {"version": VERSION, "build": BUILD, "sha256": re.compile(r"[0-9a-f]{64}")}
    commit, number, ref = (os.environ[name] for name in ("GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_REF"))
    if (not re.fullmatch(r"[0-9a-f]{40}", commit) or not re.fullmatch(r"\d+", number)
            or not re.fullmatch(r"refs/heads/[\w./-]+", ref)
            or not all(rule.fullmatch(getattr(args, name)) for name, rule in values.items())):
        raise Stop("A value of the notice is missing or malformed.")
    rows = (("Run", number), ("Ref", ref), ("Commit", commit), ("SHA-256", args.sha256), ("Name", DISPLAY_NAME), ("App", BUNDLE_ID),
            ("Version", args.version), ("Build", args.build), ("Xcode", f"{XCODE} ({XCODE_BUILD})"))
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        summary.write("### Unsigned package to review\n\n| | |\n|---|---|\n")
        summary.writelines(f"| {name} | `{value}` |\n" for name, value in rows)


def xcode(_args):
    app = Path(f"/Applications/Xcode_{XCODE}.app")
    if not app.exists():
        raise Stop(f"This Mac has no Xcode {XCODE}. Choose a version Apple accepts in ios-testflight.py.")
    run("Choosing Xcode", "sudo", "xcode-select", "-s", app / "Contents/Developer")
    if run("Reading the Xcode version", "xcodebuild", "-version").stdout.split()[-1].decode() != XCODE_BUILD:
        raise Stop(f"Xcode {XCODE} on this Mac is not build {XCODE_BUILD}.")
    print(f"Xcode {XCODE} ({XCODE_BUILD}).")


def app_problems(app, version, build):
    """What the built app must be. The signing repository checks it again with its own code."""
    info = read_plist(app / "Info.plist")
    expected = {
        "CFBundleIdentifier": BUNDLE_ID,
        "CFBundleDisplayName": DISPLAY_NAME,
        "CFBundleName": DISPLAY_NAME,
        "CFBundleShortVersionString": version,
        "CFBundleVersion": build,
        "DTPlatformName": "iphoneos",
        "DTXcodeBuild": XCODE_BUILD,
        "UIBackgroundModes": ["audio"],
    }
    problems = [f"{key} is {info.get(key)!r}, not {value!r}." for key, value in expected.items() if info.get(key) != value]
    if not VERSION.fullmatch(version):
        problems.append("The version must be three numbers.")
    if not BUILD.fullmatch(build):
        problems.append("The build must be one to three numbers.")
    if "ITSAppUsesNonExemptEncryption" in info:
        problems.append("The build answers the encryption question. The account holder must answer it.")
    if read_plist(app / "Expo.plist").get("EXUpdatesEnabled") is not False:
        problems.append("Over-the-air updates are not off.")
    for name in ("main.jsbundle", "PrivacyInfo.xcprivacy", str(info.get("CFBundleExecutable"))):
        if not (app / name).is_file():
            problems.append(f"{name} is missing.")
    extra = [path.relative_to(app) for pattern in ("*.appex", "*.app", "*.xctest") for path in app.rglob(pattern)]
    if extra:
        problems.append(f"Each of these needs its own identifier and profile: {', '.join(map(str, extra))}.")
    return problems


def unsigned(args):
    app = Path(args.app)
    problems = app_problems(app, args.version, args.build)
    if (app / "embedded.mobileprovision").exists() or (app / "_CodeSignature").exists():
        problems.append("The build job must not sign the app.")
    declared = read_plist(args.entitlements)
    wanted = {"aps-environment": "production"}
    if declared != wanted:
        problems.append(f"The project asks for {sorted(declared)}, but the signed app gets {sorted(wanted)}.")
    if problems:
        raise Stop("\n".join(problems))
    print(f"Unsigned app checked: {BUNDLE_ID} {args.version} ({args.build}).")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    for action, options in ((xcode, ()), (notice, ("version", "build", "sha256")),
                            (unsigned, ("app", "entitlements", "version", "build"))):
        command = commands.add_parser(action.__name__)
        command.set_defaults(action=action)
        for option in options:
            command.add_argument(f"--{option}", required=True)
    args = parser.parse_args()
    try:
        args.action(args)
    except Stop as error:
        for line in str(error).splitlines():
            print(f"::error::{line}" if os.environ.get("GITHUB_ACTIONS") == "true" else line, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
