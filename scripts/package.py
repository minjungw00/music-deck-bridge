"""Stage redistributable files; never package the checkout or runtime state."""

import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = "io.github.minjungw00.musicdeckbridge.sdPlugin"
LOCALES = ("en", "ko", "zh_CN", "zh_TW", "ja", "es", "fr", "de")
LEGAL = ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "PRIVACY.md")
CHROMIUM_ONLY = ("background/playlist-window.js", "background/playlist-window.html")
CHROME_FILES = (
    "background.js", "protocol.js", "artwork-policy.js", "command-policy.js", "track-identity.js", "player-priority.js", "player-fields.js",
    "background/bridge-client.js", "background/command-diagnostics.js", "background/tab-commands.js",
    "background/playlist-sync.js", *CHROMIUM_ONLY, "background/playlist-selection.js", "background/playlist-tabs.js",
    "background/popup-membership.js", "background/playlist-commands.js", "background/browser-channel.js",
    "background/track-memory.js", "background/page-controls.js", "background/local-player.js", "background/last-player.js",
    "background/message-router.js", "background/management-service.js", "background/player-sync-service.js",
    "content/player-reader.js", "content/commands.js", "content/runtime.js", "content.js",
    "popup.html", "popup.js", "popup/connection.js", "popup/player-selection.js", "popup/volume-controller.js", "popup/playlists.js",
    "icons/16.png", "icons/48.png", "icons/128.png",
    *(f"_locales/{locale}/messages.json" for locale in LOCALES),
)
STREAMDECK_FILES = (
    "bin/plugin.js", "property-inspector/settings.html", "property-inspector/settings.js",
    "property-inspector/sdpi-components.js", "property-inspector/language.js", "property-inspector/locales.js",
    "property-inspector/key-display.js", "property-inspector/volume-settings.js", "property-inspector/volume-editor.js",
    "property-inspector/linked-artwork-editor.js", "property-inspector/playlist-settings.js", "property-inspector/playlist-editor.js",
    "layouts/current-track-artwork.json", "layouts/current-track-info.json",
    "layouts/current-track-title.json",
    *(f"{locale}.json" for locale in LOCALES),
)


def stage(component, output, *, listed=False):
    extension = component in ("chrome", "firefox")
    source = ROOT / ("chrome-extension" if extension else f"streamdeck/{PLUGIN}")
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    # Explicit allowlists keep personal files, keys and runtime data out of artifacts.
    files = ["manifest.json", *(CHROME_FILES if extension else STREAMDECK_FILES)]
    if component == "firefox":
        files = [name for name in files if name not in CHROMIUM_ONLY]
        files.append("background/firefox-storage.js")
    if component == "streamdeck":
        files.extend(str(p.relative_to(source)) for p in sorted((source / "imgs").rglob("*.png")))
    for name in files:
        src = source / name
        if src.is_symlink():
            raise ValueError(f"Refusing symbolic link: {src}")
        target = output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    if component == "firefox":
        # Preserve the classic worker's ordering for every shared module.
        worker = (output / "background.js").read_text(encoding="utf-8")
        imports = re.findall(r"importScripts\((.*?)\)", worker, re.S)
        modules = [path for group in imports for path in re.findall(r"""['"]([^'"]+)['"]""", group)]
        if not modules or not all(path in CHROME_FILES for path in modules):
            raise ValueError("Missing Firefox background dependency")
        modules = [path for path in modules if path not in CHROMIUM_ONLY]
        manifest_path = output / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        del manifest["minimum_chrome_version"]
        # Both browsers use storage.session for interrupted document writes.
        version = manifest.pop("version_name", manifest["version"])
        if listed and version != manifest["version"]:
            raise ValueError("Firefox must report the stable product version")
        # Firefox rejects version_name. Preserve the display label on the wire.
        (output / "build-version.js").write_text(
            f"globalThis.MusicDeckBuildVersion = {json.dumps(version)};\n", encoding="utf-8",
            newline="\n" if listed else None)
        manifest["background"] = {"scripts": ["build-version.js", *modules, "background/firefox-storage.js", "background.js"]}
        manifest["browser_specific_settings"] = {"gecko": {
            "id": "music-deck-bridge@minjungw00.github.io", "strict_min_version": "128.0",
            # The companion runs outside Firefox even when reached over loopback.
            "data_collection_permissions": {"required": [
                "authenticationInfo", "browsingActivity", "websiteContent", "websiteActivity",
            ]},
        }}
        manifest["incognito"] = "not_allowed"
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    for name in LEGAL:
        shutil.copyfile(ROOT / name, output / name)


def stage_candidate(folder, source, version, *, listed=False):
    stage("firefox", folder, listed=listed)
    path = folder / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if manifest["version"] != source.removesuffix("-dev"):
        raise ValueError("Firefox and source versions differ")
    gecko = manifest["browser_specific_settings"]["gecko"]
    if listed and ("update_url" in gecko or "update_url" in manifest):
        raise ValueError("Listed packages must use AMO updates")
    # One Firefox minimum covers built-in consent on desktop (140) and Android
    # (142) without opting into Android listing. Temporary ZIPs retain 128.
    gecko["strict_min_version"] = "142.0"
    manifest["version"] = version
    # AMO returned the 1.3.0.1 manifest without a trailing newline. Generate those
    # exact bytes so the comparison remains strict for every file, including JSON.
    path.write_bytes(json.dumps(manifest, indent=2).encode("utf-8"))
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def listed_version(source, requested):
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}", source):
        raise ValueError("Listed builds require a stable product version")
    if not re.fullmatch(re.escape(source) + r"(?:\.[1-9][0-9]{0,8})?", requested or ""):
        raise ValueError(f"Expected {source} or {source}.N with a positive AMO revision")
    return requested


def write_archive(path, files):
    # Fixed metadata keeps local rebuilds independent of checkout times and file modes.
    with zipfile.ZipFile(path, "w") as bundle:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            bundle.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)


def build_for_amo(folder, output, source, version):
    listed_version(source, version)
    files = stage_candidate(folder, source, version, listed=True)
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"music-deck-bridge-firefox-{version}.zip"
    write_archive(archive, files)
    return archive, files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("component", choices=("chrome", "firefox", "streamdeck", "amo"))
    parser.add_argument("--output", type=Path, help="Separate output directory for a development build")
    parser.add_argument("amo_version", nargs="?")
    args = parser.parse_args()
    if args.amo_version is not None and args.component != "amo":
        parser.error("Only amo accepts a package version")
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    output = args.output.resolve() if args.output else ROOT / "dist"
    if args.component == "amo":
        with tempfile.TemporaryDirectory() as tmp:
            archive, _ = build_for_amo(Path(tmp) / "extension", output / "amo", version,
                                       args.amo_version if args.amo_version is not None else version)
            print(archive)
        return
    staged = output / "staging" / (PLUGIN if args.component == "streamdeck" else f"{args.component}-extension")
    stage(args.component, staged)
    if args.component != "streamdeck":
        archive = output / f"music-deck-bridge-{args.component}-{version}.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
            for src in sorted(staged.rglob("*")):
                if src.is_file():
                    bundle.write(src, src.relative_to(staged).as_posix())
        print(archive)
    else:
        cli = shutil.which("streamdeck")
        if not cli:
            parser.error("Install @elgato/cli first; see docs/development.md.")
        subprocess.run([cli, "validate", str(staged), "--no-update-check"], check=True)
        subprocess.run([cli, "pack", str(staged), "--output", str(output), "--force", "--no-update-check"], check=True)


if __name__ == "__main__":
    main()
