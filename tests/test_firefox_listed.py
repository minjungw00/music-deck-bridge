"""Exercise local AMO uploads and review sources without any AMO credentials."""

import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import firefox_listed as listed
import package
sys.path.pop(0)


class FirefoxListedTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.product = json.loads((package.ROOT / "package.json").read_text(encoding="utf-8"))
        self.source = self.product["version"].removesuffix("-dev")
        self.version = self.source + ".1"

    def test_only_stable_product_or_matching_positive_revision(self):
        for invalid in (None, "1.4.1", "1.4.0.01", "1.4.0.0", "1.4.0.1234567890", "1.4.0.1/..", "1.4.0-dev"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                package.listed_version("1.4.0", invalid)
        with self.assertRaisesRegex(ValueError, "stable"):
            package.listed_version("1.4.0-dev", "1.4.0.1")
        for version in ("1.4.0", "1.4.0.1"):
            self.assertEqual(package.listed_version("1.4.0", version), version)

    def stage_release(self):
        # Keep the fixture usable in a future -dev cycle.
        shutil.copytree(package.ROOT / "chrome-extension", self.root / "chrome-extension")
        for name in package.LEGAL:
            shutil.copyfile(package.ROOT / name, self.root / name)
        path = self.root / "chrome-extension/manifest.json"
        manifest = json.loads(path.read_text(encoding="utf-8"))
        manifest.pop("version_name", None)
        path.write_bytes(listed.json_bytes(manifest))
        (self.root / "package.json").write_bytes(listed.json_bytes({"version": self.source}))
        root = patch.object(package, "ROOT", self.root)
        root.start()
        self.addCleanup(root.stop)

    def test_listed_revision_only_changes_manifest_version(self):
        self.stage_release()
        original = package.stage_candidate(self.root / "base", self.source, self.source)
        original["build-version.js"] = original["build-version.js"].replace(b"\r\n", b"\n")
        prior = self.root / "prior.xpi"
        markers = {f"META-INF/{name}": b"fixture" for name in ("manifest.mf", "mozilla.sf", "mozilla.rsa")}
        package.write_archive(prior, {**original, **markers})
        archive, expected = package.build_for_amo(self.root / "extension", self.root, self.source, self.version)
        self.assertIn(self.source, expected["build-version.js"].decode())
        self.assertNotIn(self.version, expected["build-version.js"].decode())
        listed.verify_payload(archive, expected, signed=False)
        listed.compare_unlisted(prior, expected, self.source)
        manifest = json.loads(expected["manifest.json"])
        self.assertEqual(manifest["version"], self.version)
        self.assertEqual(manifest["browser_specific_settings"]["gecko"]["strict_min_version"], "142.0")
        self.assertNotIn("update_url", manifest["browser_specific_settings"]["gecko"])
        manifest["permissions"].append("tabs")
        expected["manifest.json"] = json.dumps(manifest).encode()
        with self.assertRaisesRegex(ValueError, "manifest.json"):
            listed.compare_unlisted(prior, expected, self.source)

    def test_source_archive_includes_only_build_inputs_and_pinned_esbuild(self):
        files = listed.reviewer_files(self.product, self.version)
        for path in ("README.md", "scripts/build-player.mjs", "chrome-extension/player/metadata.mjs",
                     "chrome-extension/player/entry.mjs", "chrome-extension/background/firefox-storage.js"):
            self.assertIn(path, files)
        self.assertFalse(any(n.startswith(("streamdeck/", "node_modules/", "tests/", "dist/", ".git/"))
                             or n.endswith((".xpi", ".env", "auth.json", "firefox_sign.py")) for n in files))
        for generated in listed.GENERATED:
            self.assertNotIn("chrome-extension/" + generated, files)
        project = json.loads(files["package.json"])
        lock = json.loads(files["package-lock.json"])["packages"]
        self.assertEqual(set(project["scripts"]), {"build-for-amo"})
        self.assertIn(self.version, project["scripts"]["build-for-amo"])
        self.assertEqual(project["devDependencies"], {"esbuild": self.product["devDependencies"]["esbuild"]})
        self.assertEqual(set(lock), {"", "node_modules/esbuild"} |
                         {"node_modules/" + n for n in lock["node_modules/esbuild"]["optionalDependencies"]})
        self.assertTrue(all("integrity" in entry for key, entry in lock.items() if key))

    def test_used_version_stops_before_build_and_failed_rebuild_leaves_no_packages(self):
        self.stage_release()
        dist = self.root / "dist"
        (dist / "firefox-unlisted" / self.source).mkdir(parents=True)
        with patch.object(listed, "ROOT", self.root), patch.object(listed, "git", return_value=""), \
                patch.object(listed, "web_ext") as tool:
            with self.assertRaisesRegex(ValueError, "already used"):
                listed.package_listed(self.source)
            tool.assert_not_called()
            with patch.object(listed, "reviewer_files", return_value={"README.md": b"test"}), \
                    patch.object(listed, "rebuild", side_effect=ValueError("rebuild failed")):
                with self.assertRaisesRegex(ValueError, "rebuild failed"):
                    listed.package_listed(self.version)
                self.assertEqual(tool.call_count, 1)
                self.assertEqual(tool.call_args.args[0], "lint")
                self.assertIn("--warnings-as-errors", tool.call_args.args)
            self.assertEqual(list((dist / "firefox-listed").iterdir()), [])

    def test_identical_rerun_and_changed_candidate_never_overwrite(self):
        output, target = self.root / "output", self.root / "listed"
        output.mkdir()
        package.write_archive(output / "test.zip", {"b": b"2", "a": b"1"})
        listed.publish_local(output, target)
        saved = (target / "test.zip").read_bytes()
        output.mkdir()
        package.write_archive(output / "test.zip", {"a": b"1", "b": b"2"})
        listed.publish_local(output, target)
        (output / "test.zip").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "preserved"):
            listed.publish_local(output, target)
        self.assertEqual((target / "test.zip").read_bytes(), saved)
