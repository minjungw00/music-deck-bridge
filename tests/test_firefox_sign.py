"""Exercise unlisted packaging without credentials, a network request or a real signature."""

from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import firefox_sign as signing
sys.path.pop(0)


class FirefoxSigningTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.source = json.loads((signing.ROOT / "package.json").read_text())["version"]
        (self.root / "package.json").write_text(json.dumps({"version": self.source}))
        self.version = "1.3.0.1" if self.source.endswith("-dev") else self.source
        self.calls = []

    def fake_web_ext(self, args, *, cwd, env, check):
        command = args[2]
        self.calls.append(command)
        self.assertTrue(check)
        self.assertIn("--no-config-discovery", args)
        self.assertNotIn("WEB_EXT_AMO_BASE_URL", env)
        self.assertNotIn("WEB_EXT_VERBOSE", env)
        self.assertNotIn("mock-secret", " ".join(args))
        if command == "sign":
            self.assertIn("--channel=unlisted", args)
            self.assertEqual(env["WEB_EXT_API_SECRET"], "mock-secret")
            self.assertEqual(env["WEB_EXT_API_KEY"], "mock-issuer")
        else:
            self.assertNotIn("WEB_EXT_API_SECRET", env)
            self.assertNotIn("WEB_EXT_API_KEY", env)
        if command == "lint":
            self.assertIn("--warnings-as-errors", args)
            return
        source = Path(args[args.index("--source-dir") + 1])
        output = Path(args[args.index("--artifacts-dir") + 1])
        output.mkdir(exist_ok=True)
        with zipfile.ZipFile(output / ("test.xpi" if command == "sign" else "test.zip"), "w") as bundle:
            for file in source.rglob("*"):
                if file.is_file():
                    data = file.read_bytes()
                    if command == "sign" and file.name == "manifest.json":
                        # Observed in the real 1.3.0.1 XPI returned by AMO.
                        data = data.rstrip(b"\r\n")
                    bundle.writestr(file.relative_to(source).as_posix(), data)
            if command == "sign":
                for name in ("mozilla.rsa", "manifest.mf", "mozilla.sf"):
                    bundle.writestr("META-INF/" + name, "synthetic marker")

    def exercise(self, action, archive=None):
        env = {"WEB_EXT_API_KEY": "mock-issuer", "WEB_EXT_API_SECRET": "mock-secret",
               "WEB_EXT_AMO_BASE_URL": "https://invalid.example/", "WEB_EXT_VERBOSE": "1"}
        with patch.object(signing, "ROOT", self.root), patch.dict(os.environ, env), \
                patch.object(signing.subprocess, "run", self.fake_web_ext), redirect_stdout(StringIO()):
            signing.run(action, self.version, archive)

    def test_local_check_never_signs_even_with_credentials(self):
        with patch.object(signing, "credentials", side_effect=AssertionError):
            self.exercise("check")
        self.assertEqual(self.calls, ["lint", "build"])
        self.assertFalse((self.root / "dist").exists())

    def test_missing_credentials_fail_without_contacting_mozilla(self):
        with patch.dict(os.environ, {"WEB_EXT_API_KEY": "mock-issuer", "WEB_EXT_API_SECRET": ""}), \
                patch.object(signing.getpass, "getpass", side_effect=AssertionError):
            with self.assertRaisesRegex(ValueError, "WEB_EXT_API_SECRET"):
                signing.credentials()

    def test_lint_failure_stops_before_credentials_or_signing(self):
        with patch.object(signing, "web_ext", side_effect=OSError("lint unavailable")) as tool, \
                patch.object(signing, "credentials", side_effect=AssertionError):
            with self.assertRaisesRegex(OSError, "lint unavailable"):
                self.exercise("sign")
            self.assertEqual(tool.call_count, 1)
            self.assertEqual(tool.call_args.args[0], "lint")

    def test_separate_amo_version_and_immutable_artifacts(self):
        self.exercise("sign")
        folder = self.root / "dist/firefox-unlisted" / self.version
        with zipfile.ZipFile(next(folder.glob("*.xpi"))) as xpi:
            manifest = json.loads(xpi.read("manifest.json"))
            self.assertEqual(manifest["version"], self.version)
            self.assertIn(self.source, xpi.read("build-version.js").decode())
            gecko = manifest["browser_specific_settings"]["gecko"]
            self.assertEqual(gecko["strict_min_version"], "142.0")
            self.assertEqual(set(gecko["data_collection_permissions"]["required"]),
                             {"authenticationInfo", "websiteActivity", "websiteContent", "browsingActivity"})
            self.assertEqual(manifest["incognito"], "not_allowed")
        sums = (folder / "SHA256SUMS.txt").read_text().splitlines()
        self.assertEqual(len(sums), 2)
        for line in sums:
            digest, name = line.split("  ")
            self.assertEqual(digest, sha256((folder / name).read_bytes()).hexdigest())
        with self.assertRaisesRegex(ValueError, "Already signed"):
            self.exercise("sign")
        self.assertEqual(self.calls.count("sign"), 1)

    def test_failed_verification_keeps_download_and_recovery_never_submits(self):
        verify = signing.verify_payload

        def fail_after_download(file, expected, *, signed):
            if signed:
                raise ValueError("verification failed")
            verify(file, expected, signed=False)

        with patch.object(signing, "verify_payload", fail_after_download):
            with self.assertRaisesRegex(ValueError, "verification failed"):
                self.exercise("sign")
        pending = self.root / "dist/firefox-pending" / self.version / "test.xpi"
        original = pending.read_bytes()
        target = self.root / "dist/firefox-unlisted" / self.version
        self.assertFalse(target.exists())
        with patch.object(signing, "credentials", side_effect=AssertionError):
            with self.assertRaisesRegex(ValueError, "Previous signing attempt"):
                self.exercise("sign")
            self.exercise("recover")
        self.assertEqual(next(target.glob("*.xpi")).read_bytes(), original)
        self.assertEqual(self.calls.count("sign"), 1)

    def test_existing_download_is_never_edited_and_manifest_comparison_is_strict(self):
        source = self.root / "source"
        expected = signing.stage_candidate(source, self.source, self.version)
        xpi = self.root / "download.xpi"
        for change in (b" ", b""):
            with zipfile.ZipFile(xpi, "w") as bundle:
                for name, data in expected.items():
                    bundle.writestr(name, data + change if name == "manifest.json" else data)
                for name in ("mozilla.rsa", "manifest.mf", "mozilla.sf"):
                    bundle.writestr("META-INF/" + name, "synthetic marker")
            original = xpi.read_bytes()
            if change:
                with self.assertRaisesRegex(ValueError, r"changed .*manifest\.json"):
                    self.exercise("recover", xpi)
            else:
                self.exercise("recover", xpi)
                folder = self.root / "dist/firefox-unlisted" / self.version
                self.assertEqual(next(folder.glob("*.xpi")).read_bytes(), original)
            self.assertEqual(xpi.read_bytes(), original)
        self.assertNotIn("sign", self.calls)

    def test_rejects_missing_or_modified_payload_and_unsigned_downloads(self):
        file = self.root / "test.xpi"
        for entries in ({}, {"test": "edited"}, {"test": "original", "secret": "private"}):
            with zipfile.ZipFile(file, "w") as archive:
                for key, value in entries.items():
                    archive.writestr(key, value)
            with self.assertRaises(ValueError):
                signing.verify_payload(file, {"test": b"original"}, signed=False)
        with zipfile.ZipFile(file, "w") as archive:
            archive.writestr("test", "original")
        with self.assertRaisesRegex(ValueError, "signature"):
            signing.verify_payload(file, {"test": b"original"}, signed=True)

    def test_dev_numbers_cannot_consume_or_sort_after_the_release(self):
        for value in (None, "1.4.0", "1.4.0.1", "1.5.0.1", "1.3.0.0", "1.3.0.01", "1.3.0.1000000000", "../1"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                signing.submission_version("1.4.0-dev", value)
        self.assertEqual(signing.submission_version("1.4.0-dev", "1.3.0.2"), "1.3.0.2")
        with self.assertRaises(ValueError):
            signing.submission_version("1.4.0", "1.3.0.2")
