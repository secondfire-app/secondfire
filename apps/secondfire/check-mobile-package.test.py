"""Offline checks for the same CLI used by Metro and release packaging."""

import plistlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile


CHECK = Path(__file__).with_name("check-mobile-package.py")


class MobilePackageTest(unittest.TestCase):
    def check(self, path="-", data=b"", *, reject=False):
        result = subprocess.run(
            [sys.executable, CHECK, str(path)], input=data, capture_output=True
        )
        self.assertEqual(result.returncode, int(reject), result.stderr or result.stdout)
        if reject:
            self.assertIn(b"previous product name", result.stdout)

    def test_metro_identifiers_and_labels(self):
        self.check(data=b'const app = {slug:"rakazo",title:"Secondfire"};let k="rakazo.session_token";')
        self.check(data=b'let id="com.rakazo.app",h="x-rakazo-space-id",s="rakazo://sign-in";')
        self.check(data=b'const choices=["graphic","matte","birds","rakazo"];')
        for label in [
            'title:"rakazo"',
            'children:"Sign in to Rakazo"',
            'alert("Koala Team")',
            'placeholder:"rakazo://pair?…"',
        ]:
            self.check(data=label.encode(), reject=True)

    def test_lingui_id_is_allowed_but_its_visible_value_is_checked(self):
        lookup = b"Connect your own API key in Models or choose Rakazo credits in Billing."
        self.check(data=b'{id:"' + lookup + b'",message:"Secondfire"}')
        self.check(data=b'{ id: "' + lookup + b'", message: "Secondfire" }')
        self.check(data=b'const HOSTED_MODEL_CREDITS_REQUIRED_ERROR = "' + lookup + b'";')
        self.check(data=b'case "' + lookup + b'": return "Secondfire";')
        self.check(data=b'{id:"' + lookup + b'",message:"' + lookup + b'"}', reject=True)
        self.check(data=b'{ id: "' + lookup + b'", message: "' + lookup + b'" }', reject=True)

    def test_js_comments_are_ignored_while_visible_strings_stay_checked(self):
        self.check(
            data=(
                b"// Rakazo internal note\n"
                b"/* Rakazo block\n * Pixel density helper\n */\n"
                b'const re = /["\'`]/; // Rakazo after regex with quotes\n'
                b"const url = `rakazo://pair?${params}`;\n"
                b'const themes = { rakazo: { id: "Minimal", message: "Minimal" } };\n'
                b'const title = "Secondfire";\n'
            )
        )
        self.check(data=b'const msg = "https://example.test // Rakazo";', reject=True)
        self.check(data=b'const msg = "/* Rakazo */";', reject=True)
        self.check(data=b'const msg = "Rakazo: connection failed";', reject=True)

    def test_hermes_bytecode_exempts_lookup_keys_but_rejects_visible_names(self):
        hermes = bytes.fromhex("c61fbc03c103191f")
        lookup = b"Self-hosting setup: install the CLI on the computer running Rakazo, run this command to sign in, then select Verify."
        self.check(data=hermes + b"\x00" + lookup + b"\x00Secondfire\x00")
        self.check(data=hermes + b"\x00" + lookup + b"\x00Sign in to Rakazo\x00", reject=True)
        with tempfile.TemporaryDirectory() as root:
            hbc = Path(root) / "index-abc.hbc"
            hbc.write_bytes(hermes + b"\x00" + lookup + b"\x00Secondfire\x00")
            self.check(hbc)
            hbc.write_bytes(hermes + b"\x00" + lookup + b"\x00Open Pixel\x00")
            self.check(hbc, reject=True)

    def test_ios_display_fields_and_localized_permissions(self):
        with tempfile.TemporaryDirectory() as root:
            app = Path(root) / "Secondfire.app"
            app.mkdir()
            (app / "main.jsbundle").write_bytes(b'const label="Secondfire";')
            info = {"CFBundleDisplayName": "Secondfire", "CFBundleURLSchemes": ["rakazo"]}
            plist = app / "Info.plist"
            plist.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
            self.check(app)
            localized = app / "InfoPlist.strings"
            localized.write_bytes('"NSCameraUsageDescription" = "Consenti a Koala Team di usare la fotocamera.";'.encode("utf-16"))
            self.check(app, reject=True)
            localized.unlink()
            info["CFBundleDisplayName"] = "Rakazo"
            plist.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
            self.check(app, reject=True)

    def test_apk_utf16_resource_at_either_alignment(self):
        with tempfile.TemporaryDirectory() as root:
            apk = Path(root) / "test.apk"
            for prefix in (b"", b"!"):
                for label in ("Secondfire", "Pixel", "Koala Team", "Open rakazo"):
                    with ZipFile(apk, "w") as archive:
                        archive.writestr("assets/index.android.bundle", b'const key="rakazo.locale";')
                        archive.writestr("resources.arsc", prefix + label.encode("utf-16le") + b"\0\0")
                    self.check(apk, reject=label != "Secondfire")


if __name__ == "__main__":
    unittest.main()
