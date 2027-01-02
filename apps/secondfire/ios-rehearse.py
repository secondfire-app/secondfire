"""Signs the unsigned iPhone app with invented keys and Apple's real tools, and checks refusals and cleanup.

It adds a keychain to the search list, so it runs only on GitHub's disposable Macs. Nothing reaches Apple.
Usage: python3 apps/secondfire/ios-rehearse.py <unsigned.zip> <version> <build>, with PACKAGE_SHA256 set.
"""

import base64
import datetime
import importlib.util
import os
import plistlib
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SCRIPT = Path(__file__).with_name("ios-testflight.py")
TEAM = "INVENTED01"
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("testflight", SCRIPT)
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)


def openssl(*arguments):
    subprocess.run([tool.OPENSSL, *map(str, arguments)], check=True, capture_output=True)


def material(folder, name="Apple Distribution", days=60, rights=None, **changes):
    """The signing secrets, with an invented authority in Apple's place. A second call keeps the private key."""
    at = lambda file: folder / file
    if not at("key.pem").exists():
        openssl("genrsa", "-out", at("key.pem"), 2048)
        openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", 90, "-subj", "/CN=Invented authority",
                "-keyout", at("authority.key"), "-out", at("authority.pem"))
    at("leaf.cnf").write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n")
    openssl("req", "-new", "-key", at("key.pem"), "-subj", f"/CN={name}: Invented Person ({TEAM})/OU={TEAM}", "-out", at("request.csr"))
    openssl("x509", "-req", "-in", at("request.csr"), "-CA", at("authority.pem"), "-CAkey", at("authority.key"), "-set_serial", 7,
            "-days", days, "-sha256", "-extfile", at("leaf.cnf"), "-outform", "DER", "-out", at("certificate.cer"))
    now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None, microsecond=0)
    at("profile.plist").write_bytes(plistlib.dumps({
        "DeveloperCertificates": [at("certificate.cer").read_bytes()],
        "Entitlements": {**tool.entitlements(TEAM), **(rights or {})},
        "ExpirationDate": now + datetime.timedelta(days=days),
        "Name": "Invented profile",
        "TeamIdentifier": [TEAM],
        "TeamName": "Invented Person",
        "UUID": "00000000-0000-4000-8000-000000000000",
        **changes,
    }))
    openssl("smime", "-sign", "-nodetach", "-binary", "-signer", at("authority.pem"), "-inkey", at("authority.key"),
            "-in", at("profile.plist"), "-outform", "DER", "-out", at("app.mobileprovision"))
    encoded = lambda file: base64.b64encode(at(file).read_bytes()).decode()
    return dict(zip(tool.SIGNING_SECRETS, (at("key.pem").read_text(), encoded("certificate.cer"), encoded("app.mobileprovision"))))


def expect(condition, message):
    if not condition:
        sys.exit(f"::error::{message}")


def text(*command):
    return subprocess.run([str(part) for part in command], check=True, capture_output=True, text=True).stdout


def rehearse(package, version, build):
    temp = Path(os.environ["RUNNER_TEMP"])
    keychains = lambda: text("security", "list-keychains", "-d", "user")
    with tempfile.TemporaryDirectory(dir=temp, prefix="rehearsal-") as name:
        work = Path(name)
        keys = material(work)
        ipa = work / "Secondfire.ipa"
        command = [sys.executable, "-I", SCRIPT, "sign", "--package", package, "--ipa", ipa, "--version", version, "--build", build]
        environment = {**os.environ, "GITHUB_OUTPUT": str(work / "output")}
        # codesign must find who issued a certificate. The invented authority gets a keychain of its own.
        authority = work / "authority.keychain-db"
        text("security", "create-keychain", "-p", "invented", authority)
        text("security", "add-certificates", "-k", authority, work / "authority.pem")
        text("security", "list-keychains", "-d", "user", "-s", *tool.search_list(), authority)
        before = keychains()

        def left_nothing(what):
            expect(keychains() == before, f"The keychain list changed after {what}.")
            expect(not list(temp.glob(f"{tool.TEMPORARY}*")) and not (temp / tool.KEYCHAIN).exists(), f"Files were left after {what}.")

        refused = subprocess.run(command, env=environment, capture_output=True, text=True)
        expect(refused.returncode == 1 and "is missing from" in refused.stderr and not ipa.exists(), "A missing key was accepted.")
        left_nothing("a missing key")
        print("Refused: a missing key.")

        signed = subprocess.run(command, env={**environment, **keys}, capture_output=True, text=True)
        visible = "\n".join(line for line in (signed.stdout + signed.stderr).splitlines() if not line.startswith("::add-mask::"))
        expect("Invented" not in visible and TEAM not in visible, "The log names the account.")
        expect(signed.returncode == 0, visible)
        left_nothing("a signature")
        print(visible)

        # One changed file must break the signature that was just accepted.
        text("ditto", "-x", "-k", ipa, work / "changed")
        changed = work / "changed/Payload" / tool.APP
        verify = ["codesign", "--verify", "--deep", "--strict", str(changed)]
        expect(subprocess.run(verify, capture_output=True).returncode == 0, "The signed package does not verify.")
        (changed / "main.jsbundle").write_text("changed")
        expect(subprocess.run(verify, capture_output=True).returncode != 0, "A changed package still verifies.")
        print("Refused: a changed package.")

        # A cancelled job: stop as soon as the temporary keychain joins the list.
        child = subprocess.Popen(command, env={**environment, **keys}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        limit = time.monotonic() + 60
        while child.poll() is None and keychains() == before and time.monotonic() < limit:
            time.sleep(0.02)
        expect(keychains() != before, "The temporary keychain never joined the list.")
        child.terminate()
        expect(child.wait(120) != 0, "A cancelled signature ended well.")
        left_nothing("a cancelled signature")
        print("Cleaned up: a cancelled signature.")

    # The cleanup step removes what a killed job leaves, and looks again before it says so.
    text("security", "create-keychain", "-p", "invented", temp / tool.KEYCHAIN)
    (temp / f"{tool.TEMPORARY}left").mkdir()
    print(text(sys.executable, "-I", SCRIPT, "clean").strip())
    expect(not (temp / tool.KEYCHAIN).exists() and not list(temp.glob(f"{tool.TEMPORARY}*")), "The cleanup left something.")

    help_text = subprocess.run(["xcrun", "altool", "--help"], capture_output=True, text=True)
    for option in ("--validate-app <file>", "--upload-package <file>", "--api-key <", "--api-issuer <", "API_PRIVATE_KEYS_DIR"):
        expect(option in help_text.stdout + help_text.stderr, f"altool no longer documents {option}.")
    print("altool still takes the options the upload uses. Nothing was sent.")


if __name__ == "__main__":
    if os.environ.get("GITHUB_ACTIONS") != "true" or sys.platform != "darwin":
        sys.exit("Run this on a GitHub Mac only.")
    rehearse(*sys.argv[1:])
