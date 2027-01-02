#!/usr/bin/env python3
"""Check, sign and send the Secondfire iPhone app. See docs/secondfire/IPHONE-RELEASE.md.

Standard library only: the signing job installs nothing and never runs the app. The output of codesign,
security and altool can name the account, so the log gets fixed sentences and Apple's error codes instead.
"""

import argparse
import base64
import datetime
import hashlib
import io
import json
import os
import plistlib
import re
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import unicodedata
import zipfile
from pathlib import Path

REPOSITORY = "secondfire-app/secondfire"
BRANCH = "secondfire/linea-attiva"
ENVIRONMENT = "testflight"
APP = "Secondfire.app"
BUNDLE_ID = "app.secondfire.ios"
DISPLAY_NAME = "Secondfire"
# App Store Connect accepts this build. docs/secondfire/IPHONE-RELEASE.md says how to change it.
XCODE, XCODE_BUILD = "27.3", "27C47"
VERSION = re.compile(r"\d+\.\d+\.\d+")
BUILD = re.compile(r"[1-9]\d{0,8}(\.\d{1,4}){0,2}")
SIGNING_SECRETS = ("IOS_CERTIFICATE_KEY", "IOS_CERTIFICATE", "IOS_PROFILE")
UPLOAD_SECRETS = ("APP_STORE_CONNECT_ISSUER_ID", "APP_STORE_CONNECT_KEY_ID", "APP_STORE_CONNECT_KEY")
KEYCHAIN = "testflight.keychain-db"
TEMPORARY = "testflight-work-"
MAX_PACKAGE, MAX_APP, MAX_ENTRIES = 300_000_000, 1_500_000_000, 50_000
OPENSSL = "/usr/bin/openssl" if sys.platform == "darwin" else "openssl"
hidden = set()


class Stop(Exception):
    """A refusal whose message is safe to print in a public log."""


def refuse(problems):
    if problems:
        raise Stop("\n".join(problems))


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


def xcode(_args):
    app = Path(f"/Applications/Xcode_{XCODE}.app")
    if not app.exists():
        raise Stop(f"This Mac has no Xcode {XCODE}. Choose a version Apple accepts in ios-testflight.py.")
    run("Choosing Xcode", "sudo", "xcode-select", "-s", app / "Contents/Developer")
    if run("Reading the Xcode version", "xcodebuild", "-version").stdout.split()[-1].decode() != XCODE_BUILD:
        raise Stop(f"Xcode {XCODE} on this Mac is not build {XCODE_BUILD}.")
    print(f"Xcode {XCODE} ({XCODE_BUILD}).")


# --- unsigned app --------------------------------------------------------------------------------------


def app_problems(app, version, build):
    """What the app must be, before and after signing."""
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


def foreign_signature(app):
    found = (app / "embedded.mobileprovision").exists() or any(app.rglob("_CodeSignature"))
    return ["The build job must not sign the app."] if found else []


def unsigned(args):
    app = Path(args.app)
    problems = app_problems(app, args.version, args.build) + foreign_signature(app)
    declared = read_plist(args.entitlements)
    wanted = {"aps-environment": "production"}
    if declared != wanted:
        problems.append(f"The project asks for {sorted(declared)}, but the signed app gets {sorted(wanted)}.")
    refuse(problems)
    print(f"Unsigned app checked: {BUNDLE_ID} {args.version} ({args.build}).")


def notice(args):
    """What to compare before approving."""
    values = {"version": VERSION, "build": BUILD, "sha256": re.compile(r"[0-9a-f]{64}")}
    commit, number, ref = (os.environ[name] for name in ("GITHUB_SHA", "GITHUB_RUN_ID", "GITHUB_REF"))
    if (not re.fullmatch(r"[0-9a-f]{40}", commit) or not re.fullmatch(r"\d+", number)
            or not re.fullmatch(r"refs/heads/[\w./-]+", ref)
            or not all(rule.fullmatch(getattr(args, name)) for name, rule in values.items())):
        raise Stop("A value of the notice is missing or malformed.")
    rows = (("Run", number), ("Ref", ref), ("Commit", commit), ("SHA-256", args.sha256), ("Name", DISPLAY_NAME), ("App", BUNDLE_ID),
            ("Version", args.version), ("Build", args.build), ("Xcode", f"{XCODE} ({XCODE_BUILD})"))
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        summary.write("### Unsigned package. Compare before approving\n\n| | |\n|---|---|\n")
        summary.writelines(f"| {name} | `{value}` |\n" for name, value in rows)


# --- guard ---------------------------------------------------------------------------------------------


def guard_problems(context, environment, branches):
    """GitHub enforces the environment before it hands over a key. This refuses when it is set up differently."""
    problems = []
    if context.get("GITHUB_EVENT_NAME") != "workflow_dispatch":
        problems.append("Start this by hand from Actions.")
    if context.get("GITHUB_RUN_ATTEMPT") != "1":
        problems.append("This run was started again. Start a new one with Run workflow.")
    if context.get("RUNNER_DEBUG") == "1":
        problems.append("Debug logging is on. Start a new run without it.")
    if context.get("GITHUB_REPOSITORY") != REPOSITORY or context.get("GITHUB_REF") != f"refs/heads/{BRANCH}":
        problems.append(f"Choose the branch {BRANCH} under Use workflow from.")
    if not any(rule.get("type") == "required_reviewers" and rule.get("reviewers") for rule in environment.get("protection_rules") or []):
        problems.append(f"The {ENVIRONMENT} environment must require an approval.")
    policy = environment.get("deployment_branch_policy") or {}
    names = [(rule.get("name"), rule.get("type", "branch")) for rule in branches.get("branch_policies") or []]
    if policy.get("custom_branch_policies") is not True or names != [(BRANCH, "branch")]:
        problems.append(f"The {ENVIRONMENT} environment must accept only the branch {BRANCH}.")
    return problems


def guard(_args):
    path = f"repos/{REPOSITORY}/environments/{ENVIRONMENT}"
    environment, branches = (json.loads(run(f"Reading the {ENVIRONMENT} environment", "gh", "api", item).stdout)
                             for item in (path, f"{path}/deployment-branch-policies"))
    refuse(guard_problems(os.environ, environment, branches))
    print(f"Started by hand from {BRANCH}. The environment requires an approval and accepts no other branch.")


# --- package -------------------------------------------------------------------------------------------


def copy(source, target, limit):
    """Counts while it writes: a declared size can be false."""
    total = 0
    for block in iter(lambda: source.read(1 << 20), b""):
        total += len(block)
        if total > limit:
            raise Stop("A file is larger than allowed.")
        target.write(block)


def read_once(path):
    """All later checks use these bytes, so a change to the file afterwards has no effect."""
    with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as file:
        data = io.BytesIO()
        copy(file, data, MAX_PACKAGE)
    return data.getvalue()


def write_new(path, data):
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
        file.write(data)


def check_fingerprint(data, sha256):
    if hashlib.sha256(data).hexdigest() != sha256:
        raise Stop("The SHA-256 of the package is not the requested one.")


def unpack(data, folder, root):
    """Writes only plain files and folders below `root`. Links could make Apple's tools touch other files."""
    root, known, left = root.split("/"), {}, MAX_APP
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if not 0 < len(entries) <= MAX_ENTRIES:
            raise Stop("The package has an unexpected number of files.")
        for entry in entries:
            name = entry.orig_filename
            directory, parts = name.endswith("/"), name.removesuffix("/").split("/")
            kind = stat.S_IFMT(entry.external_attr >> 16)
            clash = False
            for depth in range(1, len(parts) + 1):
                # The Mac's disk treats names that differ only in case or accents' encoding as one.
                exact, folded = "/".join(parts[:depth]), unicodedata.normalize("NFC", "/".join(parts[:depth])).casefold()
                last = depth == len(parts)
                found = known.setdefault(folded, (exact, directory or not last, last and not directory and entry))
                clash |= found[:2] != (exact, directory or not last) or last and not directory and found[2] is not entry
            left -= entry.file_size
            if (clash or parts[:len(root)] != root[:len(parts)] or len(parts) <= len(root) and not directory
                    or any(part in ("", ".", "..") or part.startswith("._") for part in parts)
                    or re.search(r"[\x00-\x1f\x7f\\]", name) or left < 0
                    or kind not in (0, stat.S_IFREG, stat.S_IFDIR) or (kind and (kind == stat.S_IFDIR) != directory)):
                raise Stop("The package holds a link, a repeated or unsafe name, or too much data.")
            target = folder.joinpath(*parts)
            (target if directory else target.parent).mkdir(parents=True, exist_ok=True)
            if not directory:
                with archive.open(entry) as source, open(target, "xb") as file:
                    copy(source, file, entry.file_size)
                target.chmod(0o755 if (entry.external_attr >> 16) & 0o100 else 0o644)
    return folder.joinpath(*root)


def frameworks(app):
    folder = app / "Frameworks"
    return sorted(folder.iterdir()) if folder.is_dir() else []


def workspace():
    """A new folder that only this user can open."""
    return tempfile.TemporaryDirectory(dir=os.environ.get("RUNNER_TEMP"), prefix=TEMPORARY)


# --- keys ----------------------------------------------------------------------------------------------


def secret(name):
    """Takes the value out of the environment, so that no tool started later receives it."""
    value = os.environ.pop(name, "").strip()
    if not value:
        raise Stop(f"The secret {name} is missing from the {ENVIRONMENT} environment. Nothing was sent.")
    hide(value)
    return value


def secret_file(name):
    try:
        return base64.b64decode("".join(secret(name).split()), validate=True)
    except ValueError:
        raise Stop(f"The secret {name} is not a file in base64.") from None


def certificate(path):
    text = run("Reading the certificate", OPENSSL, "x509", "-inform", "DER", "-in", path, "-noout",
               "-subject", "-nameopt", "multiline,utf8,-esc_msb", "-enddate", "-pubkey").stdout.decode()
    field = lambda name: (re.search(rf"^\s*{name}\s*=\s*(.+)$", text, re.M) or [None, ""])[1].strip()
    return {
        "name": field("commonName"),
        "team": field("organizationalUnitName"),
        "end": datetime.datetime.strptime(field("notAfter").replace(" GMT", ""), "%b %d %H:%M:%S %Y"),
        "public": text[text.index("-----BEGIN PUBLIC KEY-----"):].strip(),
        "sha1": hashlib.sha1(Path(path).read_bytes()).hexdigest().upper(),
    }


def entitlements(team):
    """Fixed here. What the project declares never decides the permissions of the signed app."""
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
    if allowed.get("aps-environment") != "production":
        problems.append("The App ID lacks Push Notifications.")
    for key, value in (("beta-reports-active", True), ("get-task-allow", False)):
        if allowed.get(key) is not value:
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
    """Reads the signing secrets and refuses a key, certificate and profile that do not belong together."""
    key_name, cert_name, profile_name = SIGNING_SECRETS
    key, cert_der, profile_der = secret(key_name), secret_file(cert_name), secret_file(profile_name)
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


# --- signing -------------------------------------------------------------------------------------------


def search_list():
    listed = run("Reading the keychain list", "security", "list-keychains", "-d", "user").stdout.decode()
    return [line.strip().strip('"') for line in listed.splitlines() if line.strip()]


def remove_keychain(path):
    keep = [entry for entry in search_list() if Path(entry).name != KEYCHAIN]
    subprocess.run(["security", "list-keychains", "-d", "user", "-s", *keep], capture_output=True)
    subprocess.run(["security", "delete-keychain", str(path)], capture_output=True)
    path.unlink(missing_ok=True)
    if path.exists() or any(Path(entry).name == KEYCHAIN for entry in search_list()):
        raise Stop("The temporary keychain is still there.")


def codesign(target, cert, keychain, rights=None):
    extra = ["--entitlements", rights] if rights else []
    run("Signing", "codesign", "--force", "--sign", cert["sha1"], "--keychain", keychain, "--timestamp=none", *extra, target)


def signed_problems(app, cert_der, rights, folder):
    """Reads the signatures back from the finished package. Only the app itself may have permissions."""
    run("Verifying the signature", "codesign", "--verify", "--deep", "--strict", app)
    problems = []
    for number, target in enumerate((app, *frameworks(app))):
        seen = run("Reading the permissions", "codesign", "-d", "--entitlements", "-", "--xml", target).stdout.rstrip(b"\0")
        if (plistlib.loads(seen) if seen else {}) != (rights if target == app else {}):
            problems.append("The signed permissions are not the expected ones.")
        run("Reading the signer", "codesign", "-d", f"--extract-certificates={folder}/signer{number}-", target)
        if Path(f"{folder}/signer{number}-0").read_bytes() != cert_der:
            problems.append("A part of the app was signed with another certificate.")
    return problems


def sign(args):
    data = read_once(args.package)
    check_fingerprint(data, os.environ.get("PACKAGE_SHA256", ""))
    keychain = Path(os.environ["RUNNER_TEMP"]) / KEYCHAIN
    with workspace() as name:
        folder = Path(name)
        # A change since the last check stops here, before a key is read.
        app = unpack(data, folder / "Payload", APP)
        refuse(app_problems(app, args.version, args.build) + foreign_signature(app))
        info = read_plist(app / "Info.plist")
        cert, cert_der, profile_der = read_identity(folder)
        rights = entitlements(cert["team"])
        (folder / "rights.plist").write_bytes(plistlib.dumps(rights))
        (folder / "certificate.pem").write_text(
            f"-----BEGIN CERTIFICATE-----\n{base64.encodebytes(cert_der).decode()}-----END CERTIFICATE-----\n")
        password = secrets.token_hex(24)
        hide(password)
        run("Packing the identity", OPENSSL, "pkcs12", "-export", "-inkey", folder / "key.pem", "-in",
            folder / "certificate.pem", "-out", folder / "identity.p12", "-passout", "env:P12_PASSWORD",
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
            for nested in frameworks(app):
                codesign(nested, cert, keychain)
            codesign(app, cert, keychain, folder / "rights.plist")
        finally:
            remove_keychain(keychain)

        # Key files stay private through the umask, but iOS must be able to read every file of the app.
        run("Opening the file permissions", "chmod", "-R", "a+rX", folder / "Payload")
        run("Packaging the app", "ditto", "-c", "-k", "--norsrc", "--keepParent", folder / "Payload", folder / "signed.ipa")
        signed = read_once(folder / "signed.ipa")
        packaged = unpack(signed, folder / "check", f"Payload/{APP}")
        refuse(app_problems(packaged, args.version, args.build) + signed_problems(packaged, cert_der, rights, folder))
        if read_plist(packaged / "Info.plist") != info:
            raise Stop("Signing changed the description of the app.")
        write_new(args.ipa, signed)
    # The upload accepts only these bytes.
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write(f"ipa_sha256={hashlib.sha256(signed).hexdigest()}\n")
    print(f"Signed and checked {BUNDLE_ID} {args.version} ({args.build}).")


# --- upload --------------------------------------------------------------------------------------------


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
    """altool can report a failure and still exit with 0, so its words count too."""
    failed = "\n".join(line for line in output.splitlines() if re.search(r"\berror:|\bERROR\b|FAILED", line))
    if code == 0 and not failed:
        if re.search(rf"\b{what}( '.*')? SUCCEEDED|\b{what} succeeded", output, re.I):
            return []
        if what == "VERIFY":
            return ["Apple's check ended without a clear answer. Nothing was sent."]
        return ["Apple's tool ended without a clear answer. Look in App Store Connect before you try again."]
    reasons = [sentence for words, sentence in REASONS if re.search(words, failed or output, re.I)]
    codes = sorted(set(re.findall(r"\bITMS-\d{4,6}\b", output)))
    return ["Apple refused the app.", *(reasons or ["The reason is not one this log knows. Look in App Store Connect."]),
            *([f"Apple's codes: {', '.join(codes)}."] if codes else [])]


def upload(args):
    data = read_once(args.ipa)
    check_fingerprint(data, os.environ.get("IPA_SHA256", ""))
    issuer, key_id, key = map(secret, UPLOAD_SECRETS)
    if not re.fullmatch(r"[A-Z0-9]{8,14}", key_id) or not re.fullmatch(r"[0-9a-f-]{36}", issuer, re.I):
        raise Stop("The issuer or the key id of App Store Connect is malformed.")
    with workspace() as name:
        (Path(name) / f"AuthKey_{key_id}.p8").write_text(key + "\n")
        ipa = Path(name) / "Secondfire.ipa"
        write_new(ipa, data)
        env = {**os.environ, "API_PRIVATE_KEYS_DIR": name}
        account = ["--api-key", key_id, "--api-issuer", issuer]
        for what, command in (("VERIFY", "--validate-app"), ("UPLOAD", "--upload-package")):
            result = subprocess.run(["xcrun", "altool", command, str(ipa), *account], capture_output=True, env=env)
            refuse(altool_problems(what, result.returncode, (result.stdout + b"\n" + result.stderr).decode(errors="replace")))
            print("Apple's check found no error." if what == "VERIFY" else "Sent. Apple now processes the build.")


def clean(_args):
    """Fails when something is left, so that nobody believes a cleanup that did not happen."""
    temp, problems = Path(os.environ["RUNNER_TEMP"]), []
    try:
        remove_keychain(temp / KEYCHAIN)
    except Stop as error:
        problems.append(str(error))
    left = lambda: [*temp.glob(f"{TEMPORARY}*"), *temp.glob("*.ipa")]
    for path in left():
        shutil.rmtree(path, ignore_errors=True) if path.is_dir() else path.unlink()
    if left():
        problems.append("Some private files are still there.")
    refuse(problems)
    print("Checked: no temporary keychain, key file or signed app is left.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    for action, options in ((xcode, ()), (unsigned, ("app", "entitlements", "version", "build")), (notice, ("version", "build", "sha256")),
                            (guard, ()), (sign, ("package", "ipa", "version", "build")), (upload, ("ipa",)), (clean, ())):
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
