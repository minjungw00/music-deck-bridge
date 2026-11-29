# Release readiness

## Current distribution

| Channel | Public version | Evidence |
| --- | --- | --- |
| GitHub Releases | **1.3.0**, Chrome **1.3.0**, Stream Deck **1.3.0.0** | Tag `v1.3.0` resolves to `504e0671d83b`. Windows and Ubuntu CI, public downloads and source archive verified. [GitHub release](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.3.0) · [Package verification](verification/releases.md#v130) |
| Elgato Marketplace | **1.2** in Details, **1.2.0** in What's new | Public listing checked November 30, 2026. [Store record](verification/stores.md#current-listings) |
| Chrome Web Store | **1.2.0** | English and Korean listings checked November 30, 2026. [Store record](verification/stores.md#current-listings) |

See the [installation guides](installation.en.md) and [changelog](../CHANGELOG.md) for setup and version-specific features. The bridge protocol is version 1. [Protocol compatibility](protocol.md)

## Current validation

- The maintainer confirmed physical Stream Deck operation and saved-state restoration after reboot during 1.3.0 development. Separate reports cover startup Play/Pause, cross-device track handoff, two-tab selection, port continuity and linked artwork settings. [Runtime evidence](verification/runtime.md#current-evidence)
- The published GitHub packages are the Windows CI bytes for the tagged source. The CI and local checks cover controlled fixtures, packaging and archive identity. [Release verification](verification/releases.md#v130)
- The 1.3.0 submission set includes both gallery sizes, English and Korean popup screenshots, eight Chrome descriptions, and English Elgato description and release notes. [Submission files](../store-assets/drafts/v1.3.0/README.md)

## Remaining work

- Record the 1.3.0 submissions, Chrome privacy declarations, store approvals and public versions as each becomes available. [Store verification](verification/stores.md)
- Download the Maker Console processed build and verify installation and execution on Windows. Keep its provenance and checksums with the test results. [Marketplace DRM](verification/marketplace-drm.md)

The [documentation index](README.md#release-and-verification-records) lists the detailed evidence, including earlier releases and installation investigations.
