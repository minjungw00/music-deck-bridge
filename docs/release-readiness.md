# Release readiness

## Distribution and last verified store versions

| Channel | Public version | Evidence |
| --- | --- | --- |
| GitHub Releases | **1.4.0**, Chromium **1.4.0**, Firefox **1.4.0**, Stream Deck **1.4.0.0** | [GitHub release](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.4.0) · [Package verification](verification/releases.md#v140) |
| Firefox signed XPI | **1.4.0** via GitHub | Unlisted signing for direct installation on Firefox 142+. No public AMO listing is implied. |
| Elgato Marketplace | **1.2** in Details, **1.2.0** in What's new | Public listing checked November 30, 2026. [Store record](verification/stores.md#current-listings) |
| Chrome Web Store | **1.2.0** | English and Korean listings checked November 30, 2026. [Store record](verification/stores.md#current-listings) |

See the [installation guides](installation.en.md) and [changelog](../CHANGELOG.md) for setup and version-specific features. The bridge protocol is version 1. [Protocol compatibility](protocol.md)

## Current validation

- **1.4.1-dev** has [draft changes](../CHANGELOG.md) and [store update notes](../store-assets/drafts/v1.4.1/README.md). The [long idle and Shuffle checks](verification/runtime.md#december-28-long-idle-and-shuffle) and [local upgrade checks](verification/runtime.md#december-28-development-upgrades) precede the popup and pairing changes. Signed development XPI 1.4.0.4 does not include those changes. No stable 1.4.1 packages have been published.
- Tag `v1.4.0` resolves to `9fdb99b281b5`. Windows and Ubuntu CI passed. The plugin and Chromium ZIP use Windows CI bytes. The signed XPI matches the maintainer-supplied package. [Checksums and download checks](verification/releases.md#v140)
- Development testing covered signed-in Chrome and Firefox sessions, Virtual Stream Deck and maintainer-operated Stream Deck + controls. [Runtime scope](verification/runtime.md#current-evidence)
- Windows Firefox 162.0.2 passed [local installation of 1.4.0 and upgrade to the signed 1.4.1-dev build](verification/runtime.md#december-27-signed-firefox-upgrade) (manifest 1.4.0.2), including restart, removal and reinstallation.
- The installed 1.4.1-dev build at `3c55df7` passed [physical playback and site pause checks](verification/runtime.md#december-27-installed-miniplayer-preview) in both signed-in browser previews. The [installed volume retest](verification/runtime.md#december-27-installed-volume-retest) at `6b02d75` passed on classic and preview layouts, including the compact Firefox miniplayer.

## Remaining work

- Live playback and ratings on an account assigned the new bar remain unverified. Reserve an uninterrupted input session for live checks.
- Verify the final signed 1.4.1 XPI when available. Windows plugin checks cover one local installation, upgrade and removal configuration. Reset and additional configurations remain open.
- Track store assets, privacy declarations, submissions, reviews and public versions independently. [Store verification](verification/stores.md)
- Verify the Maker Console processed installer on Windows and record its provenance. [Marketplace DRM](verification/marketplace-drm.md)

The [documentation index](README.md#release-and-verification-records) links earlier release evidence.
