"""Lint a staged Firefox extension locally or explicitly submit it for unlisted signing."""

import argparse
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import warnings
import zipfile

from package import ROOT, stage


def submission_version(source, requested):
    if not source.endswith("-dev"):
        if requested and requested != source:
            raise ValueError("A release must use its source version")
        return source
    if not requested or not re.fullmatch(r"(?:(?:0|[1-9][0-9]{0,8})\.){3}[1-9][0-9]{0,8}", requested):
        raise ValueError("Specify an unused four-part AMO test version with a positive final number")
    if tuple(map(int, requested.split(".")[:3])) >= tuple(map(int, source[:-4].split("."))):
        raise ValueError("The AMO test version must sort before the target release")
    return requested


def stage_candidate(folder, source, version):
    stage("firefox", folder)
    path = folder / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if manifest["version"] != source.removesuffix("-dev"):
        raise ValueError("Firefox and source versions differ")
    # One Firefox minimum covers built-in consent on desktop (140) and Android
    # (142) without opting into Android listing. Temporary ZIPs retain 128.
    manifest["browser_specific_settings"]["gecko"]["strict_min_version"] = "142.0"
    manifest["version"] = version
    # AMO returned the 1.3.0.1 manifest without a trailing newline. Generate those
    # exact bytes so the comparison remains strict for every file, including JSON.
    path.write_bytes(json.dumps(manifest, indent=2).encode("utf-8"))
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def verify_payload(archive, expected, *, signed):
    # Check packaging and signature file presence. Firefox verifies the signature at install.
    with zipfile.ZipFile(archive) as bundle:
        names = [f.filename for f in bundle.infolist() if not f.is_dir()]
        if len(names) != len(set(names)):
            raise ValueError("Duplicate extension file")
        extra = set(names) - expected.keys()
        if signed:
            if not {"META-INF/manifest.mf", "META-INF/mozilla.sf", "META-INF/mozilla.rsa"} <= extra:
                raise ValueError("Missing Mozilla signature files")
            extra -= {f"META-INF/{name}" for name in ("manifest.mf", "mozilla.sf", "mozilla.rsa", "cose.sig", "cose.manifest")}
        missing = expected.keys() - set(names)
        changed = [name for name, data in expected.items()
                   if name not in missing and bundle.read(name) != data]
        if extra or missing or changed:
            differences = [f"{label} {sorted(files)!r}" for label, files in
                           (("extra", extra), ("missing", missing), ("changed", changed)) if files]
            raise ValueError("Archive contents differ from the checked Firefox package: " + ", ".join(differences))


def credentials():
    key, secret = (os.environ.get(name, "") for name in ("WEB_EXT_API_KEY", "WEB_EXT_API_SECRET"))
    if not key and not secret and sys.stdin.isatty():
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("AMO JWT issuer (hidden): ")
            secret = getpass.getpass("AMO JWT secret (hidden): ")
    if not key.strip() or not secret.strip():
        raise ValueError("Both WEB_EXT_API_KEY and WEB_EXT_API_SECRET are required for signing")
    return {"WEB_EXT_API_KEY": key.strip(), "WEB_EXT_API_SECRET": secret.strip()}


def web_ext(command, folder, output, *options, auth=None):
    # Keep web-ext configuration and signing credentials out of local checks.
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("WEB_EXT_")}
    env["NO_UPDATE_NOTIFIER"] = "1"
    args = ["node", str(ROOT / "node_modules/web-ext/bin/web-ext.js"), command,
            "--no-config-discovery", "--no-input", "--source-dir", str(folder),
            "--artifacts-dir", str(output), *options]
    if command == "sign":
        args.append("--channel=unlisted")
        env.update(auth)
    subprocess.run(args, cwd=folder.parent, env=env, check=True)


def one_archive(folder, suffix):
    files = list(folder.glob("*" + suffix))
    if len(files) != 1 or files[0].is_symlink() or not files[0].is_file():
        raise ValueError(f"Expected exactly one {suffix} file from web-ext")
    return files[0]


def run(action, requested, archive=None):
    if archive is not None and action != "recover":
        raise ValueError("An existing XPI can only be used with recover")
    source = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    version = source.removesuffix("-dev") if action == "check" and not requested else submission_version(source, requested)
    target = ROOT / "dist/firefox-unlisted" / version
    pending = ROOT / "dist/firefox-pending" / version
    with tempfile.TemporaryDirectory(prefix="mdb-firefox-") as tmp:
        folder, output = Path(tmp) / "extension", Path(tmp) / "artifacts"
        expected = stage_candidate(folder, source, version)
        print(f"Firefox {source}, AMO manifest {version}", flush=True)
        web_ext("lint", folder, output, "--warnings-as-errors")
        web_ext("build", folder, output)
        verify_payload(one_archive(output, ".zip"), expected, signed=False)
        print(f"Local check passed for {len(expected)} files.", flush=True)
        if action == "check":
            return
        if target.exists():
            raise ValueError(f"Already signed locally: {target}")
        if action == "sign":
            if pending.exists():
                raise ValueError(f"Previous signing attempt at {pending}. Check AMO and use recover:firefox.")
            auth = credentials()
            # Keep the download even if web-ext exits late or local verification fails.
            pending.mkdir(parents=True, exist_ok=False)
            print(f"Submitting to Mozilla for unlisted signing. Download directory: {pending}", flush=True)
            web_ext("sign", folder, pending, auth=auth)
        original = archive if archive is not None else one_archive(pending, ".xpi")
        # Check the exact snapshot that will be saved, without modifying the signed archive.
        xpi = output / "candidate.xpi"
        shutil.copyfile(original, xpi)
        verify_payload(xpi, expected, signed=True)
        target.mkdir(parents=True, exist_ok=False)
        package = target / f"music-deck-bridge-firefox-{version}.xpi"
        shutil.copyfile(xpi, package)
        info = target / "BUILD-INFO.json"
        info.write_text(json.dumps({"version": source, "packageVersion": version,
                                   "channel": "unlisted", "files": len(expected)}, indent=2) + "\n", encoding="utf-8")
        sums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in (package, info))
        (target / "SHA256SUMS.txt").write_text(sums, encoding="utf-8")
        if archive is None:
            original.unlink()
            if not any(pending.iterdir()):
                pending.rmdir()
        print(package)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["check", "sign", "recover"])
    parser.add_argument("amo_version", nargs="?")
    parser.add_argument("xpi", nargs="?", type=Path)
    args = parser.parse_args()
    try:
        run(args.action, args.amo_version, args.xpi)
    except (ValueError, OSError, EOFError, getpass.GetPassWarning, subprocess.CalledProcessError, zipfile.BadZipFile) as exc:
        sys.exit(str(exc))
