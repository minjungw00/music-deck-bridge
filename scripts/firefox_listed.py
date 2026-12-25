"""Build a listed Firefox upload and prove its source ZIP rebuilds independently."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

from firefox_sign import verify_payload, web_ext
from package import CHROME_FILES, LEGAL, ROOT, build_for_amo, listed_version, write_archive

GENERATED = {"background/page-controls.js", "content/player-reader.js"}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, encoding="utf-8").strip()


def json_bytes(value):
    return (json.dumps(value, indent=2) + "\n").encode()


def reviewer_project(product, lock, version):
    # Preserve every supported esbuild platform binary and its upstream integrity pin.
    packages = lock["packages"]
    pin = product["devDependencies"]["esbuild"]
    engine = packages["node_modules/esbuild"]
    if engine["version"] != pin:
        raise ValueError("esbuild and the project lockfile disagree")
    project = {
        "name": "music-deck-bridge-firefox", "version": product["version"],
        "license": product["license"], "engines": product["engines"],
        "devDependencies": {"esbuild": pin},
    }
    subset = {"": project, "node_modules/esbuild": engine}
    for name, expected in engine["optionalDependencies"].items():
        key = "node_modules/" + name
        if not name.startswith("@esbuild/") or packages[key]["version"] != expected:
            raise ValueError(f"Unexpected esbuild dependency: {name}")
        subset[key] = packages[key]
    minimal = {"name": project["name"], "version": project["version"],
               "lockfileVersion": lock["lockfileVersion"], "requires": True, "packages": subset}
    scripts = {"build-for-amo": f"node scripts/package.mjs amo {version}"}
    return {**project, "private": True, "scripts": scripts}, minimal


def reviewer_files(product, version):
    lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))
    project, minimal = reviewer_project(product, lock, version)
    names = [*LEGAL, "scripts/amo-review.md", "scripts/build-player.mjs", "scripts/package.mjs", "scripts/package.py",
             "chrome-extension/manifest.json", "chrome-extension/background/firefox-storage.js"]
    names.extend("chrome-extension/" + n for n in CHROME_FILES if n not in GENERATED)
    names.extend(git("ls-files", "--", "chrome-extension/player/*.mjs").splitlines())
    files = {}
    for name in names:
        path = ROOT / name
        if path.resolve() != path or not path.is_file():
            raise ValueError(f"Invalid source file: {name}")
        files[name] = path.read_bytes()
    files["package.json"] = json_bytes(project)
    files["package-lock.json"] = json_bytes(minimal)
    files["README.md"] = files.pop("scripts/amo-review.md")
    return files


def compare_unlisted(archive, expected, source):
    # When moving an existing release to AMO, only the manifest version may change.
    manifest = json.loads(expected["manifest.json"])
    manifest["version"] = source
    original = {**expected, "manifest.json": json.dumps(manifest, indent=2).encode()}
    verify_payload(archive, original, signed=True)


def publish_local(output, target):
    if not target.exists() and not target.is_symlink():
        output.rename(target)
        return
    if target.is_dir() and not target.is_symlink():
        existing = list(target.iterdir())
        if (all(f.is_file() and not f.is_symlink() for f in existing)
                and {p.name: p.read_bytes() for p in existing} == {p.name: p.read_bytes() for p in output.iterdir()}):
            return
    raise ValueError(f"Existing listed package differs, preserved {target}")


def rebuild(source_zip, expected, directory, archive_name):
    # Extract only the archive just produced from the allowlist, outside the checkout.
    with zipfile.ZipFile(source_zip) as source:
        source.extractall(directory)
    env = {k: v for k, v in os.environ.items()
           if not k.upper().startswith("WEB_EXT_") and k.upper() not in {"NODE_PATH", "ESBUILD_BINARY_PATH"}}
    npm = ["node", env["npm_execpath"]] if env.get("npm_execpath") else ["npm"]
    subprocess.run([*npm, "ci", "--ignore-scripts", "--include=dev", "--include=optional",
                    "--no-audit", "--no-fund", "--prefer-offline"], cwd=directory, env=env, check=True)
    subprocess.run([*npm, "run", "build-for-amo"], cwd=directory, env=env, check=True)
    verify_payload(directory / "dist/amo" / archive_name, expected, signed=False)


def package_listed(requested):
    product = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    source = product["version"]
    version = listed_version(source, requested)
    dist = ROOT / "dist"
    for channel in ("firefox-unlisted", "firefox-pending"):
        if (dist / channel / version).exists():
            raise ValueError(f"AMO version {version} already used locally in {channel}")
    target = dist / "firefox-listed" / version
    target.parent.mkdir(parents=True, exist_ok=True)
    info = {"version": source, "packageVersion": version, "channel": "listed",
            "commit": git("rev-parse", "HEAD"), "dirty": bool(git("status", "--porcelain"))}
    with tempfile.TemporaryDirectory(prefix="mdb-amo-") as temp, \
            tempfile.TemporaryDirectory(dir=target.parent) as work:
        folder, review = Path(temp) / "extension", Path(temp) / "review"
        output = Path(work) / "files"
        archive, expected = build_for_amo(folder, output, source, version)
        web_ext("lint", folder, Path(temp) / "lint", "--warnings-as-errors")
        verify_payload(archive, expected, signed=False)
        original = dist / "firefox-unlisted" / source / f"music-deck-bridge-firefox-{source}.xpi"
        if original.is_file():
            compare_unlisted(original, expected, source)
            print(f"Matched unlisted {source} except for manifest version.", flush=True)
        sources = output / f"music-deck-bridge-firefox-source-{version}.zip"
        files = reviewer_files(product, version)
        write_archive(sources, files)
        rebuild(sources, expected, review, archive.name)
        info.update(files=len(expected), sourceFiles=len(files))
        metadata = output / "BUILD-INFO.json"
        metadata.write_bytes(json_bytes(info))
        sums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n"
                       for p in (archive, sources, metadata))
        (output / "SHA256SUMS.txt").write_bytes(sums.encode())
        publish_local(output, target)
        print(f"Verified {len(expected)} files from independent rebuild. No submission made.")
        print(target / archive.name)
        print(target / sources.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("amo_version")
    try:
        package_listed(parser.parse_args().amo_version)
    except (ValueError, OSError, subprocess.CalledProcessError, zipfile.BadZipFile) as exc:
        sys.exit(str(exc))
