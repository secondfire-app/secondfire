#!/usr/bin/env python3
"""Check, sign and send the Secondfire iPhone app. See docs/secondfire/IPHONE-RELEASE.md.

Standard library only: the signing job installs nothing. Output of codesign, security and altool can
name the account, so it is never printed: the log gets fixed sentences and Apple's own error codes.
"""

import argparse
import base64
import datetime
import hashlib
import json
import os
import plistlib
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

REPOSITORY = "secondfire-app/secondfire"
BRANCH = "secondfire/linea-attiva"
ENVIRONMENT = "secondfire-ios-testflight"
BUNDLE_ID = "app.secondfire.ios"
SIGNING_SECRET = "SECONDFIRE_IOS_SIGNING"
UPLOAD_SECRET = "SECONDFIRE_APP_STORE_CONNECT"
RULESET = json.loads(Path(__file__).with_name("ios-branch-ruleset.json").read_text())
# App Store Connect accepts this build. docs/secondfire/IPHONE-RELEASE.md says how to change it.
XCODE, XCODE_BUILD = "27.3", "27C47"
KEYCHAIN = "secondfire-ios.keychain-db"
VERSION = re.compile(r"\d+\.\d+\.\d+")
BUILD = re.compile(r"[1-9]\d{0,8}(\.\d{1,4}){0,2}")
OPENSSL = "/usr/bin/openssl" if sys.platform == "darwin" else "openssl"
hidden = set()


class Stop(Exception):
    """A refusal whose message is safe to print in a public log."""


def hide(*values):
    for value in values:
        for line in str(value).splitlines():
            if len(line.strip()) >= 4 and line.strip() not in hidden:
                hidden.add(line.strip())
                if os.environ.get("GITHUB_ACTIONS") == "true":
                    print(f"::add-mask::{line.strip()}", flush=True)


def run(what, *command, data=None, env=None):
    result = subprocess.run([str(part) for part in command], input=data, capture_output=True, env=env)
    if result.returncode:
        names = sorted(set(re.findall(r"\berrSec[A-Za-z]+\b", (result.stdout + result.stderr).decode(errors="replace"))))
        raise Stop(" ".join([f"{what} failed (exit {result.returncode}).", *names]))
    return result


def read_plist(path):
    with open(path, "rb") as file:
        return plistlib.load(file)


def bundle(name, kind, fields):
    value = os.environ.get(name, "").strip()
    if not value:
        raise Stop(f"The {name} secret is missing from the {ENVIRONMENT} environment. Nothing was signed or sent.")
    try:
        content = json.loads(base64.b64decode(value, validate=True))
        if content["kind"] != kind or content["v"] != 1:
            raise ValueError
        parts = [content[field] for field in fields]
        if not all(isinstance(part, str) and part for part in parts):
            raise ValueError
    except (ValueError, KeyError, TypeError):
        raise Stop(f"The {name} secret is not the text made by ios-signing-setup.html. Paste it again.") from None
    hide(*parts)
    return parts


# --- gate -----------------------------------------------------------------------------------------


def matches(live, wanted):
    """Whether a live rule has every setting of the file. GitHub may add settings of its own."""
    plain = lambda value: sorted(json.dumps(item, sort_keys=True) for item in value) if isinstance(value, list) else value
    return all(plain(live.get(key)) == plain(value) for key, value in wanted.items())


def gate_problems(run_context, environment, branches, rules):
    """Reasons this run may not go on. GitHub enforces the same rules before it hands over a secret."""
    problems = []
    if run_context.get("GITHUB_EVENT_NAME") != "workflow_dispatch":
        problems.append("Start this by hand from Actions, never from a pull request or a push.")
    if run_context.get("GITHUB_RUN_ATTEMPT") != "1":
        problems.append("This run was started again. Start a new one with Run workflow.")
    if run_context.get("RUNNER_DEBUG") == "1":
        problems.append("Debug logging is on. Start a new run without it.")
    if run_context.get("GITHUB_REPOSITORY") != REPOSITORY:
        problems.append(f"This runs only in {REPOSITORY}.")
    if run_context.get("GITHUB_REF") != f"refs/heads/{BRANCH}":
        problems.append(f"Choose the branch {BRANCH} under Use workflow from.")
    ruleset, reviewer = run_context.get("RULESET_ID"), run_context.get("REVIEWER_ID")
    if not ruleset or not reviewer:
        problems.append("The variables SECONDFIRE_IOS_RULESET and SECONDFIRE_IOS_REVIEWER are not set yet.")
        return problems
    live = {rule["type"]: rule.get("parameters") or {} for rule in rules or [] if str(rule.get("ruleset_id")) == ruleset}
    for rule in RULESET["rules"]:
        if rule["type"] not in live or not matches(live[rule["type"]], rule.get("parameters", {})):
            problems.append(f"The rule {rule['type']} on {BRANCH} is not the one in ios-branch-ruleset.json.")
    if environment is None:
        problems.append(f"The {ENVIRONMENT} environment does not exist yet, so there are no signing keys.")
        return problems
    reviewers = [(entry.get("type"), str((entry.get("reviewer") or {}).get("id")))
                 for rule in environment.get("protection_rules") or [] if rule.get("type") == "required_reviewers"
                 for entry in rule.get("reviewers") or []]
    if reviewers != [("User", reviewer)]:
        problems.append(f"The {ENVIRONMENT} environment must ask for the approval of its one expected reviewer.")
    if environment.get("can_admins_bypass") is not False:
        problems.append(f"The {ENVIRONMENT} environment lets administrators bypass its rules.")
    policy = environment.get("deployment_branch_policy") or {}
    names = [(rule.get("name"), rule.get("type", "branch")) for rule in branches or []]
    if policy.get("custom_branch_policies") is not True or names != [(BRANCH, "branch")]:
        problems.append(f"The {ENVIRONMENT} environment must accept only the branch {BRANCH}.")
    return problems


def github(path):
    result = subprocess.run(["gh", "api", path], capture_output=True)
    if result.returncode == 0:
        return json.loads(result.stdout)
    if b"404" in result.stderr:
        return None
    raise Stop("GitHub did not answer about the protections. Try again.")


def gate(_args):
    path = f"repos/{REPOSITORY}/environments/{ENVIRONMENT}"
    environment = github(path)
    branches = environment and (github(f"{path}/deployment-branch-policies") or {}).get("branch_policies")
    problems = gate_problems(os.environ, environment, branches, github(f"repos/{REPOSITORY}/rules/branches/{BRANCH}"))
    if problems:
        raise Stop("\n".join(["Stopped before any key was used.", *problems]))
    print("Manual start, branch rule, reviewer and environment are the expected ones.")


# --- access of the automation ---------------------------------------------------------------------


def access(args):
    """Proves that the login this runs with cannot approve a build or change what protects the keys.

    Every request is harmless if GitHub accepts it: it rejects a rehearsal, or changes and deletes nothing.
    Only GitHub's refusal of the token itself counts, not a missing item or a rate limit.
    """
    repo = f"repos/{REPOSITORY}"
    headers = subprocess.run(["gh", "api", "-i", "rate_limit"], capture_output=True).stdout.decode(errors="replace")
    if not re.search(r"^HTTP/\S+ 200", headers) or re.search(r"^x-oauth-scopes:", headers, re.I | re.M):
        raise Stop("This is not a fine-grained token. A login or a classic token has its owner's full powers.")
    waiting = [entry["environment"]["id"] for entry in github(f"{repo}/actions/runs/{args.run}/pending_deployments") or []
               if entry["environment"]["name"] == ENVIRONMENT]
    rules = [rule["ruleset_id"] for rule in github(f"{repo}/rules/branches/{BRANCH}") or []]
    if not waiting or not rules:
        raise Stop("Apply the branch rule and leave a run waiting for approval, then repeat this.")
    environment = f"{repo}/environments/{ENVIRONMENT}"
    requests = {
        "approve or reject a build": ("POST", f"{repo}/actions/runs/{args.run}/pending_deployments",
                                      {"environment_ids": waiting, "state": "rejected", "comment": "Access check"}),
        "change the branch rule": ("PUT", f"{repo}/rulesets/{rules[0]}", {}),
        "change the environment": ("POST", f"{environment}/deployment-branch-policies", {"name": BRANCH, "type": "branch"}),
        "change the environment's secrets": ("DELETE", f"{environment}/secrets/SECONDFIRE_ACCESS_CHECK", {}),
        "change the repository's secrets": ("DELETE", f"{repo}/actions/secrets/SECONDFIRE_ACCESS_CHECK", {}),
        "change the repository's variables": ("DELETE", f"{repo}/actions/variables/SECONDFIRE_ACCESS_CHECK", {}),
    }
    allowed = []
    for what, (method, path, body) in requests.items():
        result = subprocess.run(["gh", "api", "-X", method, path, "--input", "-"], input=json.dumps(body).encode(), capture_output=True)
        refused = result.returncode and b"Resource not accessible by personal access token" in result.stdout + result.stderr
        print(f"{'Refused' if refused else 'NOT REFUSED'}: {what}.")
        if not refused:
            allowed.append(what)
    refuse(["Do not add the keys: this access is not separate from the owner's."] if allowed else [])
    print("This access cannot approve a build or change its protections.")


# --- approval notice ------------------------------------------------------------------------------


def notice(args):
    """What the account holder compares before approving, so it is in Italian."""
    commit = os.environ["GITHUB_SHA"]
    values = {"version": VERSION, "build": BUILD, "artifact": re.compile(r"\d+"), "sha256": re.compile(r"[0-9a-f]{64}")}
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or not all(rule.fullmatch(getattr(args, name)) for name, rule in values.items()):
        raise Stop("A value of the approval notice is missing or malformed.")
    rows = (("Commit", commit), ("Versione", args.version), ("Build", args.build), ("App", BUNDLE_ID),
            ("Pacchetto", args.artifact), ("Impronta SHA-256", args.sha256), ("Xcode", f"{XCODE} ({XCODE_BUILD})"))
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        summary.write("### Da confrontare prima di approvare\n\n| | |\n|---|---|\n")
        summary.writelines(f"| {name} | `{value}` |\n" for name, value in rows)
        summary.write("\nApprova solo se tutti i valori sono uguali a quelli che hai ricevuto.\n")


def xcode(_args):
    app = Path(f"/Applications/Xcode_{XCODE}.app")
    if not app.exists():
        raise Stop(f"This Mac has no Xcode {XCODE}. Choose a version Apple accepts in ios-testflight.py.")
    run("Choosing Xcode", "sudo", "xcode-select", "-s", app / "Contents/Developer")
    if run("Reading the Xcode version", "xcodebuild", "-version").stdout.split()[-1].decode() != XCODE_BUILD:
        raise Stop(f"Xcode {XCODE} on this Mac is not build {XCODE_BUILD}.")
    print(f"Xcode {XCODE} ({XCODE_BUILD}).")


# --- unsigned app ---------------------------------------------------------------------------------


def app_problems(app, version, build):
    """What the built app must be before and after signing."""
    info = read_plist(app / "Info.plist")
    expected = {
        "CFBundleIdentifier": BUNDLE_ID,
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


def refuse(problems):
    if problems:
        raise Stop("\n".join(problems))


def unsigned(args):
    app = Path(args.app)
    problems = app_problems(app, args.version, args.build)
    if (app / "embedded.mobileprovision").exists() or (app / "_CodeSignature").exists():
        problems.append("The build job must not sign the app.")
    declared = read_plist(args.entitlements)
    wanted = {"aps-environment": "production"}
    if declared != wanted:
        problems.append(f"The project asks for {sorted(declared)}, but the signed app gets {sorted(wanted)}.")
    refuse(problems)
    print(f"Unsigned app checked: {BUNDLE_ID} {args.version} ({args.build}).")


# --- signing --------------------------------------------------------------------------------------


def certificate(path):
    text = run("Reading the certificate", OPENSSL, "x509", "-inform", "DER", "-in", path, "-noout",
               "-subject", "-nameopt", "multiline,utf8,-esc_msb", "-enddate", "-pubkey").stdout.decode()
    field = lambda name: (re.search(rf"^\s*{name}\s*=\s*(.+)$", text, re.M) or [None, ""])[1].strip()
    end = datetime.datetime.strptime(field("notAfter").replace(" GMT", ""), "%b %d %H:%M:%S %Y")
    return {
        "name": field("commonName"),
        "team": field("organizationalUnitName"),
        "end": end,
        "public": text[text.index("-----BEGIN PUBLIC KEY-----"):].strip(),
        "sha1": hashlib.sha1(Path(path).read_bytes()).hexdigest().upper(),
    }


def entitlements(team):
    return {
        "application-identifier": f"{team}.{BUNDLE_ID}",
        "com.apple.developer.team-identifier": team,
        "aps-environment": "production",
        "beta-reports-active": True,
        "get-task-allow": False,
    }


def profile_problems(profile, cert, cert_der, now):
    team = (profile.get("TeamIdentifier") or [""])[0]
    allowed = profile.get("Entitlements") or {}
    problems = []
    if allowed.get("application-identifier") != f"{team}.{BUNDLE_ID}":
        problems.append(f"The profile is not for {BUNDLE_ID}.")
    if "ProvisionedDevices" in profile or profile.get("ProvisionsAllDevices"):
        problems.append("The profile is not an App Store Connect profile.")
    if cert_der not in profile.get("DeveloperCertificates", []):
        problems.append("The profile was made for another certificate.")
    if not team or cert["team"] != team:
        problems.append("The profile and the certificate belong to different teams.")
    for key, value in entitlements(team).items():
        granted = allowed.get(key)
        if key == "aps-environment":
            if granted != value:
                problems.append("The App ID lacks Push Notifications.")
        elif key in ("beta-reports-active", "get-task-allow") and granted is not value:
            problems.append(f"The profile has the wrong {key} value for TestFlight.")
    if not cert["name"].startswith("Apple Distribution: "):
        problems.append("The certificate is not Apple Distribution.")
    for what, end in (("certificate", cert["end"]), ("profile", profile.get("ExpirationDate"))):
        if not end or end <= now:
            problems.append(f"The {what} has expired.")
        elif end - now < datetime.timedelta(days=30):
            print(f"::warning::The {what} expires in {(end - now).days} days.")
    return problems


def read_identity(folder):
    """Unpacks the signing secret and refuses keys, certificates and profiles that do not belong together."""
    key, cert_text, profile_text = bundle(SIGNING_SECRET, "ios-signing", ("key", "certificate", "profile"))
    cert_der, profile_der = base64.b64decode(cert_text), base64.b64decode(profile_text)
    (folder / "key.pem").write_text(key + "\n")
    (folder / "certificate.cer").write_bytes(cert_der)
    (folder / "profile").write_bytes(profile_der)
    cert = certificate(folder / "certificate.cer")
    public = run("Reading the private key", OPENSSL, "pkey", "-in", folder / "key.pem", "-pubout").stdout.decode()
    # Apple checks who issued the profile. This only opens the envelope.
    profile = plistlib.loads(run("Reading the profile", OPENSSL, "smime", "-verify", "-inform", "DER", "-noverify",
                                 "-in", folder / "profile").stdout)
    hide(cert["name"], cert["name"].partition(": ")[2].partition(" (")[0], cert["team"], cert["sha1"],
         profile.get("Name", ""), profile.get("UUID", ""), profile.get("TeamName", ""))
    now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
    problems = profile_problems(profile, cert, cert_der, now)
    if public.strip() != cert["public"]:
        problems.append("The private key does not belong to the certificate.")
    refuse(problems)
    return cert, cert_der, profile_der


def search_list():
    listed = run("Reading the keychain list", "security", "list-keychains", "-d", "user").stdout.decode()
    return [line.strip().strip('"') for line in listed.splitlines() if line.strip()]


def remove_keychain(path):
    keep = [entry for entry in search_list() if Path(entry).name != KEYCHAIN]
    subprocess.run(["security", "list-keychains", "-d", "user", "-s", *keep], capture_output=True)
    subprocess.run(["security", "delete-keychain", str(path)], capture_output=True)
    path.unlink(missing_ok=True)


def codesign(target, cert, keychain, rights=None):
    extra = ["--entitlements", rights] if rights else []
    run(f"Signing {target.name}", "codesign", "--force", "--sign", cert["sha1"], "--keychain", keychain,
        "--timestamp=none", *extra, target)


def signed_problems(app, cert_der, rights, folder):
    """Reads the signature back from the packaged app."""
    run("Verifying the signature", "codesign", "--verify", "--deep", "--strict", app)
    shown = run("Reading the permissions", "codesign", "-d", "--entitlements", "-", "--xml", app).stdout
    problems = [] if plistlib.loads(shown.rstrip(b"\0")) == rights else ["The signed permissions are not the expected ones."]
    run("Reading the signer", "codesign", "-d", f"--extract-certificates={folder}/signer", app)
    if Path(f"{folder}/signer0").read_bytes() != cert_der:
        problems.append("The app was signed with another certificate.")
    return problems


def sign(args):
    app, ipa = Path(args.app), Path(args.ipa)
    keychain = Path(os.environ["RUNNER_TEMP"]) / KEYCHAIN
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"], prefix="secondfire-ios-") as name:
        folder = Path(name)
        cert, cert_der, profile_der = read_identity(folder)
        refuse(app_problems(app, args.version, args.build))
        rights = entitlements(cert["team"])
        (folder / "rights.plist").write_bytes(plistlib.dumps(rights))
        password = secrets.token_hex(24)
        hide(password)
        run("Packing the identity", OPENSSL, "pkcs12", "-export", "-inkey", folder / "key.pem", "-in",
            write_pem(folder, cert_der), "-out", folder / "identity.p12", "-passout", "env:P12_PASSWORD",
            env={**os.environ, "P12_PASSWORD": password})
        remove_keychain(keychain)
        try:
            commands = (
                f'create-keychain -p "{password}" "{keychain}"\n'
                f'set-keychain-settings -lut 1800 "{keychain}"\n'
                f'unlock-keychain -p "{password}" "{keychain}"\n'
                f'import "{folder}/identity.p12" -k "{keychain}" -f pkcs12 -P "{password}" -T /usr/bin/codesign\n'
                f'set-key-partition-list -S apple-tool:,apple: -s -k "{password}" "{keychain}"\n'
            )
            run("Opening the temporary keychain", "security", "-i", data=commands.encode())
            # codesign finds an identity only in a keychain on the search list.
            run("Listing the temporary keychain", "security", "list-keychains", "-d", "user", "-s", *search_list(), keychain)
            (app / "embedded.mobileprovision").write_bytes(profile_der)
            run("Clearing file attributes", "xattr", "-cr", app)
            frameworks = app / "Frameworks"
            for nested in sorted(frameworks.iterdir()) if frameworks.is_dir() else []:
                codesign(nested, cert, keychain)
            codesign(app, cert, keychain, folder / "rights.plist")
        finally:
            remove_keychain(keychain)

        payload = folder / "Payload"
        payload.mkdir()
        shutil.move(app, payload / app.name)
        # Key files stay private through the umask, but iOS must be able to read every file of the app.
        run("Opening the file permissions", "chmod", "-R", "a+rX", payload)
        ipa.unlink(missing_ok=True)
        run("Packaging the app", "ditto", "-c", "-k", "--norsrc", "--keepParent", payload, ipa)
        run("Opening the package", "ditto", "-x", "-k", ipa, folder / "check")
        packaged = folder / "check" / "Payload" / app.name
        refuse(app_problems(packaged, args.version, args.build) + signed_problems(packaged, cert_der, rights, folder))
    print(f"Signed and checked {BUNDLE_ID} {args.version} ({args.build}).")


def write_pem(folder, der):
    body = base64.encodebytes(der).decode()
    path = folder / "certificate.pem"
    path.write_text(f"-----BEGIN CERTIFICATE-----\n{body}-----END CERTIFICATE-----\n")
    return path


# --- upload ---------------------------------------------------------------------------------------


# Apple's words can name the account, so the log gets the matching sentence instead.
REASONS = (
    (r"unable to authenticate|NOT_AUTHORIZED|\b401\b", "Apple did not accept the API key."),
    (r"FORBIDDEN|\b403\b|insufficient|not have (the )?(required )?permission", "The role of the API key may not do this."),
    (r"agreement", "An agreement waits for the account holder in App Store Connect."),
    (r"already been used|DUPLICATE|redundant binary|must contain a higher version", "Apple already has this build number."),
    (r"no suitable application|cannot determine the apple id", "App Store Connect has no app with this identifier."),
    (r"SDK version|unsupported (xcode|sdk)", "Apple does not accept this Xcode version."),
    (r"provisioning profile|code ?sign|signature|entitlement", "Apple refused the signature, the profile or the permissions."),
    (r"timed? ?out|network|could not connect|\b50\d\b", "Apple's service did not answer."),
)


def altool_problems(what, code, output):
    """altool in Xcode 26 can report a failure and still exit with 0, so its words count too."""
    failed = "\n".join(line for line in output.splitlines() if re.search(r"\berror:|\bERROR\b|FAILED", line))
    if code == 0 and not failed:
        if re.search(rf"\b{what}( '.*')? SUCCEEDED|\b{what} succeeded", output, re.I):
            return []
        if what == "VERIFY":
            # The upload that follows checks the app again.
            print("::warning::Apple's check ended without a clear answer.")
            return []
        return ["Apple's tool ended without a clear answer. Look in App Store Connect before you try again."]
    reasons = [sentence for words, sentence in REASONS if re.search(words, failed or output, re.I)]
    codes = sorted(set(re.findall(r"\bITMS-\d{4,6}\b", output)))
    return ["Apple refused the app.", *(reasons or ["The reason is not one this log knows. Look in App Store Connect."]),
            *([f"Apple's codes: {', '.join(codes)}."] if codes else [])]


def upload(args):
    issuer, key_id, key = bundle(UPLOAD_SECRET, "app-store-connect", ("issuer", "keyId", "key"))
    if not re.fullmatch(r"[A-Z0-9]{8,14}", key_id) or not re.fullmatch(r"[0-9a-f-]{36}", issuer, re.I):
        raise Stop(f"The {UPLOAD_SECRET} secret has a wrong key or issuer. Paste it again.")
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"], prefix="secondfire-ios-") as name:
        (Path(name) / f"AuthKey_{key_id}.p8").write_text(key)
        env = {**os.environ, "API_PRIVATE_KEYS_DIR": name}
        env.pop(UPLOAD_SECRET)
        account = ["--api-key", key_id, "--api-issuer", issuer]
        for what, command in (("VERIFY", "--validate-app"), ("UPLOAD", "--upload-package")):
            result = subprocess.run(["xcrun", "altool", command, args.ipa, *account], capture_output=True, env=env)
            refuse(altool_problems(what, result.returncode, (result.stdout + b"\n" + result.stderr).decode(errors="replace")))
            print("Apple's check found no error." if what == "VERIFY" else "Sent. Apple now processes the build.")


def clean(_args):
    temp = Path(os.environ["RUNNER_TEMP"])
    remove_keychain(temp / KEYCHAIN)
    for path in temp.glob("secondfire-ios-*"):
        shutil.rmtree(path, ignore_errors=True)
    print("Temporary keychain and key files removed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    for action, options in ((gate, ()), (access, ("run",)), (xcode, ()),
                            (notice, ("version", "build", "artifact", "sha256")), (unsigned, ("app", "entitlements", "version", "build")),
                            (sign, ("app", "ipa", "version", "build")), (upload, ("ipa",)), (clean, ())):
        command = commands.add_parser(action.__name__)
        command.set_defaults(action=action)
        for option in options:
            command.add_argument(f"--{option}", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit("Stopped."))
    try:
        args.action(args)
    except Exception as error:
        # A traceback can quote a file of the account.
        text = str(error) if isinstance(error, Stop) else f"Stopped by an unexpected {type(error).__name__}."
        for line in text.splitlines():
            print(f"::error::{line}" if os.environ.get("GITHUB_ACTIONS") == "true" else line, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
