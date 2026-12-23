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
        self.check(data=b'{id:"' + lookup + b'",message:"' + lookup + b'"}', reject=True)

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
