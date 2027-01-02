"""Offline checks with invented keys and apps. scripts/checks/secondfire-ios-build.test.mjs runs them."""

import datetime
import hashlib
import importlib.util
import json
import os
import plistlib
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("rehearse", Path(__file__).with_name("ios-rehearse.py"))
rehearse = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rehearse)
tool, SCRIPT = rehearse.tool, rehearse.SCRIPT
WORK = tempfile.TemporaryDirectory()
unittest.addModuleCleanup(WORK.cleanup)
KEYS = rehearse.material(Path(WORK.name))
UPLOAD = {"APP_STORE_CONNECT_ISSUER_ID": "00000000-0000-4000-8000-000000000000", "APP_STORE_CONNECT_KEY_ID": "INVENTED01",
          "APP_STORE_CONNECT_KEY": "-----BEGIN PRIVATE KEY-----\ninvented-upload-key\n-----END PRIVATE KEY-----"}
# Plays Apple's tools, by the name it is called with. It proves the order of the steps and what reaches them.
FAKE = """#!/usr/bin/env python3
import json, os, plistlib, re, shutil, sys, zipfile
from pathlib import Path
name, args, state = Path(sys.argv[0]).name, sys.argv[1:], Path(os.environ["INVENTED_STATE"])
leaked = any("invented-upload-key" in value or "PRIVATE KEY" in value for value in os.environ.values())
open(state / "trace", "a").write(f"{name} {' '.join(args)}{' LEAKED' if leaked else ''}\\n")
listed = state / "keychains"
if name == "security":
    if args[0] == "-i":
        Path(re.search('create-keychain .* "(.+)"', sys.stdin.read())[1]).touch()
    elif args[0] == "delete-keychain":
        Path(args[1]).unlink(missing_ok=True)
    elif "-s" in args:
        listed.write_text("\\n".join(args[args.index("-s") + 1:]))
    elif listed.exists():
        print(listed.read_text())
elif name == "codesign":
    target = Path(args[-1])
    rights = state / f"{target.name}.rights"
    if "--sign" in args:
        (target / "_CodeSignature").mkdir(exist_ok=True)
        if "--entitlements" in args:
            shutil.copy(args[args.index("--entitlements") + 1], rights)
    elif "--entitlements" in args:
        sys.stdout.buffer.write(rights.read_bytes() if rights.exists() else b"")
    elif "--verify" not in args and "--verbose=2" not in args:
        shutil.copy(os.environ["INVENTED_SIGNER"], args[1].partition("=")[2] + "0")
    if "--verbose=2" in args:
        info = plistlib.loads((target / "Info.plist").read_bytes())
        identifier = os.environ.get("INVENTED_IDENTIFIER", info["CFBundleIdentifier"])
        print(f"Executable={(target / info['CFBundleExecutable']).resolve()}\\nIdentifier={identifier}", file=sys.stderr)
elif name == "gh":
    if "POST" in args:
        (state / "approved").write_text(sys.stdin.read())
    else:
        print(json.dumps(json.loads((state / "answers").read_text())[args[1].split("/", 3)[3]]))
elif name == "ditto":
    source, target = map(Path, args[-2:])
    with zipfile.ZipFile(target, "w") as archive:
        for path in source.rglob("*"):
            archive.write(path, path.relative_to(source.parent))
elif name == "xcrun":
    if "--upload-package" in args:
        shutil.copy(args[2], state / "sent")
    print(os.environ.get("INVENTED_ANSWER", "VERIFY SUCCEEDED") if "--validate-app" in args else "UPLOAD SUCCEEDED")
"""


class Notice(unittest.TestCase):
    def test_it_names_the_exact_build(self):
        with tempfile.TemporaryDirectory() as name:
            summary = Path(name) / "summary.md"
            env = {**os.environ, "GITHUB_SHA": "a" * 40, "GITHUB_RUN_ID": "99", "GITHUB_STEP_SUMMARY": str(summary)}

            def write(**values):
                options = [part for key, value in values.items() for part in (f"--{key}", value)]
                return subprocess.run([sys.executable, SCRIPT, "notice", *options], env=env, capture_output=True).returncode

            values = {"version": "1.2.3", "build": "7.1", "sha256": "b" * 64}
            self.assertEqual(write(**{**values, "sha256": ""}), 1)
            env["GITHUB_REF"] = "refs/tags/secondfire/linea-attiva"
            self.assertEqual(write(**values), 1)
            self.assertFalse(summary.exists())
            env["GITHUB_REF"] = "refs/heads/secondfire/linea-attiva"
            self.assertEqual(write(**values), 0)
            for value in ("a" * 40, "99", env["GITHUB_REF"], tool.BUNDLE_ID, *values.values()):
                self.assertIn(f"`{value}`", summary.read_text())


def program(kind, platform=2, cpu=0x0100000C):
    """The header of a program (2) or a library (6), with the command that names its platform."""
    return struct.pack("<8I", 0xFEEDFACF, cpu, 0, kind, 1, 24, 0, 0) + struct.pack("<6I", 0x32, 24, platform, 0, 0, 0)


FRAMEWORK = {"CFBundleExecutable": "Invented", "CFBundleIdentifier": "app.example.library", "CFBundlePackageType": "FMWK"}


class App(unittest.TestCase):
    INFO = {
        "CFBundleIdentifier": tool.BUNDLE_ID,
        "CFBundleDisplayName": "Secondfire",
        "CFBundleName": "Secondfire",
        "CFBundleShortVersionString": "1.2.3",
        "CFBundleVersion": "7.1",
        "CFBundleExecutable": "Secondfire",
        "CFBundlePackageType": "APPL",
        "DTPlatformName": "iphoneos",
        "DTXcodeBuild": tool.XCODE_BUILD,
        "TFInternalTestingOnly": True,
        "UIBackgroundModes": ["audio"],
    }

    def problems(self, info=None, updates=False, add=None, version="1.2.3", build="7.1", files=None):
        with tempfile.TemporaryDirectory() as name:
            app = Path(name)
            (app / "Info.plist").write_bytes(plistlib.dumps({**self.INFO, **(info or {})}))
            (app / "Expo.plist").write_bytes(plistlib.dumps({"EXUpdatesEnabled": updates}))
            for file in ("main.jsbundle", "PrivacyInfo.xcprivacy"):
                (app / file).write_text("x")
            content = {"Secondfire": program(2), "Frameworks/Invented.framework/Invented": program(6),
                       "Frameworks/Invented.framework/Info.plist": plistlib.dumps(FRAMEWORK), **(files or {})}
            for file, data in content.items():
                (app / file).parent.mkdir(parents=True, exist_ok=True)
                (app / file).write_bytes(data)
                (app / file).chmod(0o755)
            if add:
                (app / add).mkdir(parents=True)
            return tool.app_problems(app, version, build)

    def test_the_app_matches_the_release(self):
        self.assertEqual(self.problems(), [])
        for change in (
            {"info": {"CFBundleIdentifier": "com.example.other"}},
            {"info": {"CFBundleDisplayName": "Other"}},
            {"info": {"CFBundleName": "Other"}},
            {"info": {"DTPlatformName": "iphonesimulator"}},
            {"info": {"DTXcodeBuild": "27A9275"}},
            {"info": {"UIBackgroundModes": ["audio", "voip"]}},
            {"info": {"ITSAppUsesNonExemptEncryption": False}},
            {"info": {"CFBundleExecutable": "Missing"}},
            {"info": {"CFBundlePackageType": "FMWK"}},
            {"info": {"TFInternalTestingOnly": False}},
            {"info": {"TFInternalTestingOnly": 1}},
            {"files": {"Secondfire": b"x" * 64}},
            {"files": {"Secondfire": program(2, platform=7)}},
            {"files": {"Secondfire": program(2, cpu=0x01000007)}},
            {"files": {"assets/tool": program(2)}},
            {"files": {"assets/tool.sh": b"#!/bin/sh"}},
            {"files": {"Frameworks/loose.dylib": b"x"}},
            {"files": {"Frameworks/Invented.framework/Versions/A/file": b"x"}},
            {"files": {"Frameworks/Invented.framework/Info.plist": plistlib.dumps({**FRAMEWORK, "CFBundleIdentifier": tool.BUNDLE_ID})}},
            {"files": {"Contents/Info.plist": plistlib.dumps({"CFBundleIdentifier": "com.example.other"})}},
            {"files": {"INFO-macOS.plist": plistlib.dumps({"CFBundleIdentifier": "com.example.other"})}},
            {"files": {"Frameworks/Invented.framework/Info-macos.plist": plistlib.dumps(FRAMEWORK)}},
            {"updates": True},
            {"version": "1.2.4"},
            {"build": "7.2"},
            {"add": "PlugIns/Widgets.appex"},
            {"add": "Watch/Watch.app"},
        ):
            self.assertEqual(len(self.problems(**change)), 1, change)


class Job:
    """The signing job, step by step, on an invented package."""

    def __init__(self, test, entries=()):
        folder = tempfile.TemporaryDirectory()
        test.addCleanup(folder.cleanup)
        self.state, self.output = Path(folder.name), ""
        self.temp, tools = self.state / "temp", self.state / "bin"
        self.temp.mkdir()
        tools.mkdir()
        for name in ("security", "codesign", "ditto", "xcrun", "xattr", "gh"):
            (tools / name).write_text(FAKE)
            (tools / name).chmod(0o755)
        self.package, self.ipa = self.state / "package.zip", self.temp / "Secondfire.ipa"
        files = {"Info.plist": plistlib.dumps(App.INFO), "Expo.plist": plistlib.dumps({"EXUpdatesEnabled": False}),
                 "main.jsbundle": b"x", "PrivacyInfo.xcprivacy": b"x", "Secondfire": program(2),
                 "Frameworks/Invented.framework/Invented": program(6), "Frameworks/Invented.framework/Info.plist": plistlib.dumps(FRAMEWORK)}
        with zipfile.ZipFile(self.package, "w") as archive:
            for name, mode, data in [*((f"Secondfire.app/{name}", stat.S_IFREG | 0o755, data) for name, data in files.items()), *entries]:
                entry = zipfile.ZipInfo(name)
                entry.external_attr = mode << 16
                archive.writestr(entry, data)
        self.env = {
            **{key: value for key, value in os.environ.items() if not key.startswith(("GITHUB_", "RUNNER_"))},
            "PATH": f"{tools}:{os.environ['PATH']}", "INVENTED_STATE": str(self.state), "INVENTED_SIGNER": f"{WORK.name}/certificate.cer",
            "RUNNER_TEMP": str(self.temp), "GITHUB_OUTPUT": str(self.state / "output"),
            "PACKAGE_SHA256": hashlib.sha256(self.package.read_bytes()).hexdigest(),
        }

    def step(self, *arguments, **secrets):
        result = subprocess.run([sys.executable, "-I", SCRIPT, *map(str, arguments)], capture_output=True, text=True, env={**self.env, **secrets})
        self.output += result.stdout + result.stderr
        return result.returncode == 0

    def signs(self, **changes):
        return self.step("sign", "--package", self.package, "--ipa", self.ipa, "--version", "1.2.3", "--build", "7.1", **{**KEYS, **changes})

    def sends(self, **changes):
        self.env["IPA_SHA256"] = (self.state / "output").read_text().strip().partition("=")[2]
        return self.step("upload", "--ipa", self.ipa, **{**UPLOAD, **changes})

    def trace(self):
        return (self.state / "trace").read_text() if (self.state / "trace").exists() else ""


class Signing(unittest.TestCase):
    def test_the_checked_package_is_signed_sent_and_cleaned_up(self):
        job = Job(self)
        self.assertTrue(job.signs() and job.sends(), job.output)
        self.assertEqual((job.state / "sent").read_bytes(), job.ipa.read_bytes())
        self.assertNotRegex(job.output, "Invented|INVENTED01|PRIVATE")
        self.assertNotIn("LEAKED", job.trace())
        self.assertEqual([path.name for path in job.temp.iterdir()], ["Secondfire.ipa"])
        self.assertTrue(job.step("clean"), job.output)
        self.assertEqual(list(job.temp.iterdir()), [])

    def test_another_or_unsafe_package_stops_before_the_keys(self):
        changed = Job(self)
        changed.package.write_bytes(changed.package.read_bytes() + b"x")
        unsafe = [Job(self, [entry]) for entry in (
            ("Secondfire.app/link", stat.S_IFLNK | 0o777, b"/etc"), ("../outside", stat.S_IFREG | 0o644, b"x"),
            ("Secondfire.app/MAIN.jsbundle", stat.S_IFREG | 0o644, b"x"), ("Other.app/file", stat.S_IFREG | 0o644, b"x"))]
        signed = Job(self, [("Secondfire.app/embedded.mobileprovision", stat.S_IFREG | 0o644, b"x")])
        # A second app in the layout of a Mac, which Apple's tools would sign instead of the checked one.
        double = Job(self, [("Secondfire.app/Contents/Info.plist", stat.S_IFREG | 0o644, plistlib.dumps({**App.INFO, "CFBundleIdentifier": "com.example.other"})),
                            ("Secondfire.app/Contents/MacOS/Secondfire", stat.S_IFREG | 0o755, program(2))])
        # The same, with only a second description beside the checked one.
        described = Job(self, [("Secondfire.app/Info-macos.plist", stat.S_IFREG | 0o644, plistlib.dumps({**App.INFO, "CFBundleIdentifier": "com.example.other"}))])
        for jobs, expected in (([changed], "SHA-256"), (unsafe, "unsafe name"), ([signed], "must not sign"), ([double], "layout of a Mac app"), ([described], "second description")):
            for job in jobs:
                # An unreadable key would be the first complaint if the keys were opened first.
                self.assertFalse(job.signs(IOS_CERTIFICATE="not a certificate"))
                self.assertIn(expected, job.output)
                self.assertEqual(job.trace(), "")

    def test_a_signature_for_another_identifier_is_refused(self):
        job = Job(self)
        job.env["INVENTED_IDENTIFIER"] = "com.example.other"
        self.assertFalse(job.signs())
        self.assertIn("names another identifier", job.output)
        self.assertIn(f"--identifier {tool.BUNDLE_ID} ", job.trace())
        self.assertFalse(job.ipa.exists())

    def test_missing_or_malformed_keys(self):
        for change, expected in (({"IOS_PROFILE": ""}, "IOS_PROFILE is missing"), ({"IOS_CERTIFICATE": "?"}, "IOS_CERTIFICATE is not a file")):
            job = Job(self)
            self.assertFalse(job.signs(**change))
            self.assertIn(expected, job.output)
            self.assertEqual(job.trace(), "")
        self.assertTrue(job.signs(), job.output)
        for change, expected in (({"APP_STORE_CONNECT_KEY": ""}, "is missing"), ({"APP_STORE_CONNECT_KEY_ID": "../x"}, "malformed")):
            self.assertFalse(job.sends(**change))
            self.assertIn(expected, job.output)
        self.assertNotIn("xcrun", job.trace())

    def test_a_changed_app_or_an_unclear_check_is_not_sent(self):
        job = Job(self)
        self.assertTrue(job.signs(), job.output)
        job.env["INVENTED_ANSWER"] = ""
        self.assertFalse(job.sends())
        self.assertIn("Nothing was sent", job.output)
        job.ipa.write_bytes(job.ipa.read_bytes() + b"x")
        self.assertFalse(job.sends())
        self.assertFalse((job.state / "sent").exists())

    def test_keys_that_do_not_belong_together(self):
        now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
        for change, expected in (
            ({"name": "Apple Development"}, "not Apple Distribution"),
            ({"rights": {"application-identifier": "INVENTED01.com.example.other"}}, "not for app.secondfire.ios"),
            ({"rights": {"aps-environment": "development"}}, "lacks Push"),
            ({"rights": {"get-task-allow": True}}, "get-task-allow"),
            ({"ProvisionedDevices": ["x"]}, "not an App Store Connect profile"),
            ({"DeveloperCertificates": []}, "another certificate"),
            ({"TeamIdentifier": ["OTHER"]}, "different teams"),
            ({"ExpirationDate": now}, "has expired"),
        ):
            with self.subTest(expected), tempfile.TemporaryDirectory() as name:
                for file in ("key.pem", "authority.key", "authority.pem"):
                    shutil.copy(Path(WORK.name) / file, name)
                job = Job(self)
                self.assertFalse(job.signs(**rehearse.material(Path(name), **change)))
                self.assertIn(expected, job.output)
                self.assertNotIn("codesign", job.trace())
        job = Job(self)
        with tempfile.TemporaryDirectory() as name:
            other = rehearse.material(Path(name))["IOS_CERTIFICATE_KEY"]
        self.assertFalse(job.signs(IOS_CERTIFICATE_KEY=other))
        self.assertIn("does not belong to the certificate", job.output)


class Guard(unittest.TestCase):
    def test_only_a_protected_first_manual_run_of_the_branch(self):
        context = {"GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1", "GITHUB_REPOSITORY": tool.REPOSITORY, "GITHUB_REF": f"refs/heads/{tool.BRANCH}", "GITHUB_ACTOR_ID": "42"}
        reviewer = {"type": "User", "reviewer": {"id": 42}}
        environment = {"protection_rules": [{"type": "branch_policy"}, {"type": "required_reviewers", "reviewers": [reviewer]}], "can_admins_bypass": False,
                       "deployment_branch_policy": {"protected_branches": False, "custom_branch_policies": True}}
        branches = [{"name": tool.BRANCH, "type": "branch"}]
        problems = lambda run=None, env=None, names=branches: tool.guard_problems({**context, **(run or {})}, {**environment, **(env or {})}, {"branch_policies": names})
        self.assertEqual(problems(), [])
        for change in (
            {"run": {"GITHUB_EVENT_NAME": "push"}}, {"run": {"GITHUB_RUN_ATTEMPT": "2"}}, {"run": {"RUNNER_DEBUG": "1"}},
            {"run": {"GITHUB_REF": "refs/heads/main"}}, {"run": {"GITHUB_REF": f"refs/tags/{tool.BRANCH}"}},
            # GitHub creates an environment like this when a job names one that does not exist.
            {"env": {"protection_rules": []}}, {"env": {"deployment_branch_policy": None}},
            {"env": {"can_admins_bypass": True}}, {"env": {"can_admins_bypass": None}}, {"run": {"GITHUB_ACTOR_ID": "43"}},
            {"env": {"protection_rules": [{"type": "required_reviewers", "reviewers": [reviewer, {"type": "Team", "reviewer": {"id": 7}}]}]}},
            {"names": []}, {"names": [*branches, {"name": "*", "type": "branch"}]}, {"names": [{"name": tool.BRANCH, "type": "tag"}]},
        ):
            self.assertEqual(len(problems(**change)), 1, change)


class Approval(unittest.TestCase):
    def test_only_the_reviewed_signing_job_is_approved(self):
        commit, reviewed = "a" * 40, "b" * 40
        script = "apps/secondfire/ios-testflight.py"

        def approves(run=None, jobs=(tool.SIGNING_JOB,), environments=(tool.ENVIRONMENT,), changed=None):
            job = Job(self)
            files = (tool.WORKFLOW, ".github/actions/secondfire-ios-build/action.yml", script)
            (job.state / "answers").write_text(json.dumps({
                "actions/runs/9": {"path": tool.WORKFLOW, "event": "workflow_dispatch", "head_branch": tool.BRANCH, "head_sha": commit,
                                   "run_attempt": 1, "status": "waiting", **(run or {})},
                "actions/runs/9/jobs": {"jobs": [{"name": "Build without keys", "status": "completed"}, *({"name": name, "status": "waiting"} for name in jobs)]},
                "actions/runs/9/pending_deployments": [{"environment": {"name": name, "id": 5}} for name in environments],
                **{f"contents/{file}?ref={sha}": {"sha": "other" if file == changed and sha == commit else file} for file in files for sha in (commit, reviewed)},
            }))
            done = job.step("approve", "--run", "9", "--commit", commit, "--reviewed", reviewed)
            self.assertEqual(done, (job.state / "approved").exists(), job.output)
            return done and json.loads((job.state / "approved").read_text())["environment_ids"] == [5]

        self.assertTrue(approves())
        for change in (
            {"run": {"path": ".github/workflows/other.yml"}}, {"run": {"head_sha": reviewed}}, {"run": {"event": "push"}}, {"run": {"run_attempt": 2}},
            {"jobs": (tool.SIGNING_JOB, "Other")}, {"jobs": ("Other",)}, {"environments": (tool.ENVIRONMENT, "other")}, {"changed": script},
        ):
            self.assertFalse(approves(**change), change)


class Answers(unittest.TestCase):
    def test_apples_words_become_safe_sentences(self):
        for what, code, output, expected in (
            ("VERIFY", 0, "VERIFY SUCCEEDED with no errors", None), ("UPLOAD", 0, "UPLOAD SUCCEEDED", None),
            ("UPLOAD", 0, "ERROR: Unable to authenticate Invented Person", "did not accept the API key"),
            ("UPLOAD", 1, "", "not one this log knows"), ("UPLOAD", 0, "", "without a clear answer"),
        ):
            answer = "\n".join(tool.altool_problems(what, code, output))
            self.assertIn(expected, answer) if expected else self.assertEqual(answer, "")
            self.assertNotIn("Invented", answer)


if __name__ == "__main__":
    unittest.main()
