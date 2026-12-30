"""Offline checks for the iPhone release script. scripts/checks/secondfire-ios-signing.test.mjs runs them
with secrets made by the setup page from invented keys."""

import datetime
import importlib.util
import os
import plistlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).with_name("ios-testflight.py")
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("testflight", SCRIPT)
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)

RUN = {
    "GITHUB_EVENT_NAME": "workflow_dispatch",
    "GITHUB_REPOSITORY": tool.REPOSITORY,
    "GITHUB_REF": f"refs/heads/{tool.BRANCH}",
    "GITHUB_RUN_ATTEMPT": "1",
    "RULESET_ID": "11",
    "REVIEWER_ID": "22",
}
RULES = [{"ruleset_id": 11, **rule} for rule in tool.RULESET["rules"]]
ENVIRONMENT = {
    "can_admins_bypass": False,
    "protection_rules": [{"type": "branch_policy"}, {"type": "required_reviewers", "reviewers": [{"type": "User", "reviewer": {"id": 22}}]}],
    "deployment_branch_policy": {"protected_branches": False, "custom_branch_policies": True},
}
BRANCHES = [{"name": tool.BRANCH, "type": "branch"}]


class Gate(unittest.TestCase):
    def test_only_the_protected_branch_by_hand(self):
        self.assertEqual(tool.gate_problems(RUN, ENVIRONMENT, BRANCHES, RULES), [])
        for change in (
            {"GITHUB_EVENT_NAME": "pull_request"},
            {"GITHUB_EVENT_NAME": "push"},
            {"GITHUB_REPOSITORY": "someone/secondfire"},
            {"GITHUB_REF": "refs/heads/main"},
            {"GITHUB_REF": f"refs/heads/{tool.BRANCH}-2"},
            {"GITHUB_REF": f"refs/tags/{tool.BRANCH}"},
            {"GITHUB_RUN_ATTEMPT": "2"},
            {"RUNNER_DEBUG": "1"},
            {"RULESET_ID": ""},
            {"REVIEWER_ID": ""},
        ):
            self.assertEqual(len(tool.gate_problems({**RUN, **change}, ENVIRONMENT, BRANCHES, RULES)), 1, change)

    def test_only_the_rule_of_the_file(self):
        count = len(RULES)
        self.assertEqual(len(tool.gate_problems(RUN, ENVIRONMENT, BRANCHES, None)), count)
        self.assertEqual(len(tool.gate_problems(RUN, ENVIRONMENT, BRANCHES, [{**rule, "ruleset_id": 12} for rule in RULES])), count)
        for index, rule in enumerate(RULES):
            without = RULES[:index] + RULES[index + 1:]
            self.assertEqual(len(tool.gate_problems(RUN, ENVIRONMENT, BRANCHES, without)), 1, rule["type"])
        for kind, change in (
            ("pull_request", {"allowed_merge_methods": ["squash", "merge"]}),
            ("required_status_checks", {"required_status_checks": [{"context": "Code rules", "integration_id": 15368}]}),
        ):
            rules = [{**rule, "parameters": {**rule["parameters"], **change}} if rule["type"] == kind else rule for rule in RULES]
            self.assertEqual(len(tool.gate_problems(RUN, ENVIRONMENT, BRANCHES, rules)), 1, kind)
        reordered = [{**rule, "parameters": {**rule["parameters"], "added_by_github": True, **{
            key: value[::-1] for key, value in rule["parameters"].items() if isinstance(value, list)}}}
            if "parameters" in rule else rule for rule in RULES]
        self.assertEqual(tool.gate_problems(RUN, ENVIRONMENT, BRANCHES, reordered), [])

    def test_only_a_strict_environment(self):
        self.assertIn("does not exist", tool.gate_problems(RUN, None, None, RULES)[0])
        for change in (
            {"can_admins_bypass": True},
            {"protection_rules": [{"type": "branch_policy"}]},
            *({"protection_rules": [{"type": "required_reviewers", "reviewers": reviewers}]} for reviewers in (
                [{"type": "User", "reviewer": {"id": 23}}],
                [{"type": "Team", "reviewer": {"id": 22}}],
                [{"type": "User", "reviewer": {"id": 22}}, {"type": "User", "reviewer": {"id": 23}}],
            )),
            {"deployment_branch_policy": None},
            {"deployment_branch_policy": {"protected_branches": True, "custom_branch_policies": False}},
        ):
            self.assertEqual(len(tool.gate_problems(RUN, {**ENVIRONMENT, **change}, BRANCHES, RULES)), 1, change)
        for branches in ([], [*BRANCHES, {"name": "*", "type": "branch"}], [{"name": tool.BRANCH, "type": "tag"}]):
            self.assertEqual(len(tool.gate_problems(RUN, ENVIRONMENT, branches, RULES)), 1, branches)


class Command(unittest.TestCase):
    """Runs the script with an invented `gh` in front of the real one."""

    REFUSAL = "gh: Resource not accessible by personal access token (HTTP 403)"

    def run_script(self, *arguments, gh="exit 1", **env):
        with tempfile.TemporaryDirectory() as name:
            fake = Path(name) / "gh"
            fake.write_text(f"#!/bin/sh\n{gh}\n")
            fake.chmod(0o755)
            result = subprocess.run([sys.executable, SCRIPT, *arguments], capture_output=True, text=True,
                                    env={**os.environ, "GITHUB_ACTIONS": "", "PATH": f"{name}:{os.environ['PATH']}", **env})
            return result.returncode, result.stdout + result.stderr

    def access(self, write=f"echo '{REFUSAL}' >&2; exit 1", scopes="", waiting=tool.ENVIRONMENT):
        return self.run_script("access", "--run", "5", gh=f"""case "$*" in
            *rate_limit*) printf 'HTTP/2.0 200 OK\\r\\n{scopes}\\r\\n';;
            *-X*) {write};;
            *pending_deployments*) echo '[{{"environment": {{"id": 7, "name": "{waiting}"}}}}]';;
            *rules/branches*) echo '[{{"ruleset_id": 11}}]';;
        esac""")

    def test_the_automation_has_no_power_over_the_keys(self):
        code, output = self.access()
        self.assertEqual((code, output.count("Refused: ")), (0, 6), output)
        for change in (
            {"write": "echo '{}'"},
            {"write": "echo 'gh: Not Found (HTTP 404)' >&2; exit 1"},
            {"write": "echo 'gh: API rate limit exceeded (HTTP 403)' >&2; exit 1"},
            {"write": f"case \"$*\" in *rulesets*) echo '{{}}';; *) echo '{self.REFUSAL}' >&2; exit 1;; esac"},
            {"scopes": "X-OAuth-Scopes: repo"},
            {"waiting": "another"},
        ):
            code, output = self.access(**change)
            self.assertEqual(code, 1, change)
            self.assertNotIn("cannot approve", output)

    def test_the_notice_names_the_exact_build(self):
        with tempfile.TemporaryDirectory() as name:
            summary = Path(name) / "summary.md"
            values = {"version": "1.2.3", "build": "7.1", "artifact": "99", "sha256": "b" * 64}
            options = lambda chosen: [part for key, value in chosen.items() for part in (f"--{key}", value)]
            env = {"GITHUB_SHA": "a" * 40, "GITHUB_STEP_SUMMARY": str(summary)}
            self.assertEqual(self.run_script("notice", *options({**values, "sha256": ""}), **env)[0], 1)
            self.assertFalse(summary.exists())
            self.assertEqual(self.run_script("notice", *options(values), **env)[0], 0)
            for value in ("a" * 40, tool.BUNDLE_ID, *values.values()):
                self.assertIn(f"`{value}`", summary.read_text())

    def test_an_unexpected_error_is_not_quoted(self):
        code, output = self.run_script("gate", gh="echo 'Invented Person'")
        self.assertEqual((code, output.strip()), (1, "Stopped by an unexpected JSONDecodeError."))


class App(unittest.TestCase):
    INFO = {
        "CFBundleIdentifier": tool.BUNDLE_ID,
        "CFBundleShortVersionString": "1.2.3",
        "CFBundleVersion": "7.1",
        "CFBundleExecutable": "Secondfire",
        "DTPlatformName": "iphoneos",
        "DTXcodeBuild": tool.XCODE_BUILD,
        "UIBackgroundModes": ["audio"],
    }

    def problems(self, info=None, updates=False, add=None, version="1.2.3", build="7.1"):
        with tempfile.TemporaryDirectory() as name:
            app = Path(name)
            (app / "Info.plist").write_bytes(plistlib.dumps({**self.INFO, **(info or {})}))
            (app / "Expo.plist").write_bytes(plistlib.dumps({"EXUpdatesEnabled": updates}))
            for file in ("main.jsbundle", "PrivacyInfo.xcprivacy", "Secondfire"):
                (app / file).write_text("x")
            if add:
                (app / add).mkdir(parents=True)
            return tool.app_problems(app, version, build)

    def test_the_app_matches_the_release(self):
        self.assertEqual(self.problems(), [])
        for change in (
            {"info": {"CFBundleIdentifier": "com.example.other"}},
            {"info": {"DTPlatformName": "iphonesimulator"}},
            {"info": {"DTXcodeBuild": "27A9275"}},
            {"info": {"UIBackgroundModes": ["audio", "voip"]}},
            {"info": {"ITSAppUsesNonExemptEncryption": False}},
            {"info": {"CFBundleExecutable": "Missing"}},
            {"updates": True},
            {"version": "1.2.4"},
            {"build": "7.2"},
            {"add": "PlugIns/Widgets.appex"},
            {"add": "Watch/Watch.app"},
        ):
            self.assertEqual(len(self.problems(**change)), 1, change)


class Signing(unittest.TestCase):
    def identity(self):
        with tempfile.TemporaryDirectory() as name:
            return tool.read_identity(Path(name))

    def test_the_secret_from_the_setup_page(self):
        cert, cert_der, profile_der = self.identity()
        self.assertTrue(cert["name"].startswith("Apple Distribution: "))
        self.assertGreater(len(profile_der), len(cert_der))

    def test_a_missing_or_foreign_secret(self):
        for value in ("", "not a secret", os.environ[tool.UPLOAD_SECRET]):
            with mock.patch.dict(os.environ, {tool.SIGNING_SECRET: value}), self.assertRaises(tool.Stop) as refusal:
                self.identity()
            self.assertIn(tool.SIGNING_SECRET, str(refusal.exception))

    def test_the_command_stops_with_a_clear_message(self):
        with tempfile.TemporaryDirectory() as temp:
            result = subprocess.run(
                [sys.executable, SCRIPT, "sign", "--app", "x", "--ipa", "y", "--version", "1.2.3", "--build", "1"],
                env={**os.environ, "RUNNER_TEMP": temp, tool.SIGNING_SECRET: ""}, capture_output=True, text=True)
            self.assertEqual((result.returncode, os.listdir(temp)), (1, []))
            self.assertIn("Nothing was signed or sent", result.stderr)

    def test_profile_rules(self):
        now = datetime.datetime(2030, 1, 1)
        later = now + datetime.timedelta(days=300)
        cert = {"name": "Apple Distribution: X (T)", "team": "T", "end": later}
        rights = tool.entitlements("T")
        profile = {"TeamIdentifier": ["T"], "Entitlements": rights, "DeveloperCertificates": [b"c"], "ExpirationDate": later}
        self.assertEqual(tool.profile_problems(profile, cert, b"c", now), [])
        without = lambda key: {**profile, "Entitlements": {k: v for k, v in rights.items() if k != key}}
        for changed_profile, changed_cert in (
            (without("aps-environment"), cert),
            (without("beta-reports-active"), cert),
            ({**profile, "Entitlements": {**rights, "get-task-allow": True}}, cert),
            ({**profile, "Entitlements": {**rights, "application-identifier": "T.other"}}, cert),
            ({**profile, "ProvisionedDevices": ["device"]}, cert),
            ({**profile, "DeveloperCertificates": [b"other"]}, cert),
            ({**profile, "ExpirationDate": now}, cert),
            (profile, {**cert, "end": now}),
            (profile, {**cert, "team": "U"}),
            (profile, {**cert, "name": "Apple Development: X (T)"}),
        ):
            self.assertEqual(len(tool.profile_problems(changed_profile, changed_cert, b"c", now)), 1)


class Upload(unittest.TestCase):
    def test_the_answer_of_apples_tool(self):
        for answer in ("UPLOAD SUCCEEDED with no errors", "UPLOAD 'a b.ipa' SUCCEEDED with no errors", "Upload succeeded."):
            self.assertEqual(tool.altool_problems("UPLOAD", 0, answer), [])
        self.assertEqual(tool.altool_problems("VERIFY", 0, "another wording"), [])
        self.assertTrue(tool.altool_problems("VERIFY", 0, "VERIFY FAILED"))
        for code, output in ((1, "UPLOAD SUCCEEDED"), (0, "ERROR: refused\nUPLOAD SUCCEEDED"), (0, "UPLOAD FAILED"), (0, "")):
            self.assertTrue(tool.altool_problems("UPLOAD", code, output), (code, output))

    def test_apples_words_become_fixed_sentences(self):
        account = "ERROR: Invented Person, person@example.com (ZZZZZ99999)"
        for words, expected in (
            ("Unable to authenticate", "API key"),
            ("status 403", "role"),
            ("bundle version 7.1 has already been used (ITMS-90062)", "ITMS-90062"),
            ("something new", "not one this log knows"),
        ):
            text = "\n".join(tool.altool_problems("UPLOAD", 1, f"{account}: {words}"))
            self.assertIn(expected, text)
            self.assertNotRegex(text, "Invented|example|ZZZZZ")

    def test_a_failed_command_is_not_quoted(self):
        with self.assertRaises(tool.Stop) as refusal:
            tool.run("Signing", "sh", "-c", "echo 'Invented Person: errSecInternalComponent' >&2; exit 3")
        self.assertEqual(str(refusal.exception), "Signing failed (exit 3). errSecInternalComponent")


if __name__ == "__main__":
    unittest.main()
