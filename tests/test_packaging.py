"""Verify artifact boundaries and notices without a Stream Deck installation."""

import importlib.util
import json
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("packaging_tool", ROOT / "scripts/package.py")
packaging_tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packaging_tool)


class PackagingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for name in ("chrome-extension", "streamdeck"):
            shutil.copytree(ROOT / name, self.root / name)
        for name in (*packaging_tool.LEGAL, "package.json"):
            shutil.copyfile(ROOT / name, self.root / name)

    def test_chrome_zip_has_root_manifest_resources_and_notices_without_secrets(self):
        (self.root / "scripts").mkdir()
        shutil.copyfile(ROOT / "scripts/package.py", self.root / "scripts/package.py")
        for name in ("auth.json", "test.pem", "content.js:Zone.Identifier", "_locales/en/auth.json"):
            (self.root / "chrome-extension" / name).write_text("DO NOT DISTRIBUTE")
        subprocess.run([sys.executable, str(self.root / "scripts/package.py"), "chrome"],
                       check=True, capture_output=True)
        archive = next((self.root / "dist").glob("*.zip"))
        with zipfile.ZipFile(archive) as bundle:
            names = set(bundle.namelist())
            manifest = json.loads(bundle.read("manifest.json"))
            expected_version = json.loads((self.root / "package.json").read_text(encoding="utf-8"))["version"]
            self.assertEqual(manifest["version"], expected_version.removesuffix("-dev"))
            if expected_version.endswith("-dev"):
                self.assertEqual(manifest["version_name"], expected_version)
            for name in (*packaging_tool.LEGAL, "background.js", "protocol.js", "content.js", "popup.js",
                         manifest["action"]["default_popup"], *manifest["icons"].values(),
                         *[f"_locales/{locale}/messages.json" for locale in packaging_tool.LOCALES]):
                self.assertIn(name, names)
            worker = bundle.read(manifest["background"]["service_worker"]).decode("utf-8")
            for arguments in re.findall(r"importScripts\((.*?)\)", worker, re.S):
                for module in re.findall(r"['\"]([^'\"]+)['\"]", arguments):
                    self.assertIn(module, names, f"Missing worker dependency: {module}")
                    self.assertEqual(bundle.read(module), (self.root / "chrome-extension" / module).read_bytes())
            popup = bundle.read(manifest["action"]["default_popup"]).decode("utf-8")
            for module in re.findall(r'<script src="([^"]+)"', popup):
                self.assertIn(module, names, f"Missing popup dependency: {module}")
                self.assertEqual(bundle.read(module), (self.root / "chrome-extension" / module).read_bytes())
            for script in manifest["content_scripts"]:
                for module in script["js"]:
                    self.assertIn(module, names, f"Missing content dependency: {module}")
            self.assertFalse(any("auth.json" in name or name.endswith(".pem") or ":" in name for name in names))
            self.assertFalse(any(name.startswith("chrome-extension/") for name in names))
            for name in manifest["icons"].values():
                self.assertEqual(bundle.read(name), (self.root / "chrome-extension" / name).read_bytes())
            for locale in packaging_tool.LOCALES:
                name = f"_locales/{locale}/messages.json"
                self.assertEqual(bundle.read(name), (self.root / "chrome-extension" / name).read_bytes())
            self.assertFalse(any(name.startswith("icons/controls/") for name in names))
            self.assertIn(b'src="popup/playlists.js"', bundle.read("popup.html"))
            self.assertEqual(bundle.read("popup/playlists.js"),
                             (self.root / "chrome-extension/popup/playlists.js").read_bytes())
            self.assertFalse(any(name.endswith("last-track.json") for name in names))
            self.assertIn("background/playlist-window.js", names)
            self.assertIn("background/playlist-window.html", names)

    def test_firefox_package_uses_an_event_page_and_private_storage(self):
        staging = self.root / "firefox"
        packaging_tool.stage("firefox", staging)
        manifest = json.loads((staging / "manifest.json").read_text())
        self.assertNotIn("version_name", manifest)
        self.assertIn("storage", manifest["permissions"])
        self.assertNotIn("service_worker", manifest["background"])
        self.assertIn("gecko", manifest["browser_specific_settings"])
        scripts = manifest["background"]["scripts"]
        self.assertEqual(scripts[-2:], ["background/firefox-storage.js", "background.js"])
        self.assertIn("background/bridge-client.js", scripts)
        self.assertIn("background/playlist-tabs.js", scripts)
        self.assertNotIn("background/playlist-window.js", scripts)
        for name in ("background/playlist-window.js", "background/playlist-window.html"):
            self.assertFalse((staging / name).exists(), name)
        self.assertIn(json.loads((ROOT / "package.json").read_text())["version"],
                      (staging / "build-version.js").read_text())
        for name in scripts:
            self.assertTrue((staging / name).is_file(), name)

    def test_streamdeck_staging_preserves_runtime_resources_and_licenses(self):
        plugin = self.root / "streamdeck" / packaging_tool.PLUGIN
        (plugin / "auth.json").write_text("DO NOT DISTRIBUTE")
        (plugin / "bin" / "plugin.js:Zone.Identifier").write_text("DO NOT DISTRIBUTE")
        staged = self.root / "dist" / packaging_tool.PLUGIN
        original = packaging_tool.ROOT
        try:
            packaging_tool.ROOT = self.root
            packaging_tool.stage("streamdeck", staged)
        finally:
            packaging_tool.ROOT = original
        manifest = json.loads((staged / "manifest.json").read_text())
        for name in (*packaging_tool.LEGAL, manifest["CodePath"], manifest["PropertyInspectorPath"],
                     "property-inspector/settings.js", "property-inspector/sdpi-components.js",
                     *[f"{locale}.json" for locale in packaging_tool.LOCALES],
                     "layouts/current-track-artwork.json", "layouts/current-track-info.json", "layouts/current-track-title.json"):
            self.assertTrue((staged / name).is_file(), name)
        inspector = staged / manifest["PropertyInspectorPath"]
        for locale in packaging_tool.LOCALES:
            self.assertEqual((staged / f"{locale}.json").read_bytes(), (plugin / f"{locale}.json").read_bytes())
        for module in re.findall(r'<script src="([^"]+)"', inspector.read_text(encoding="utf-8")):
            resource = inspector.parent / module
            self.assertTrue(resource.is_file(), f"Missing inspector dependency: {module}")
            self.assertEqual(resource.read_bytes(), (plugin / manifest["PropertyInspectorPath"]).parent.joinpath(module).read_bytes())
        for action in manifest["Actions"]:
            for icon in (action["Icon"], *(state["Image"] for state in action["States"])):
                for suffix in (".png", "@2x.png"):
                    name = icon + suffix
                    self.assertEqual((staged / name).read_bytes(), (plugin / name).read_bytes())
        for icon in (manifest["Icon"], manifest["CategoryIcon"]):
            for suffix in (".png", "@2x.png"):
                name = icon + suffix
                self.assertEqual((staged / name).read_bytes(), (plugin / name).read_bytes())
        for variant in ("toggle/pause", "like/selected", "dislike/selected"):
            for suffix in (".png", "@2x.png"):
                name = "imgs/actions/" + variant + suffix
                self.assertEqual((staged / name).read_bytes(), (plugin / name).read_bytes())
        self.assertFalse((staged / "auth.json").exists())
        self.assertFalse((staged / "bin/plugin.js:Zone.Identifier").exists())


if __name__ == "__main__":
    unittest.main()
