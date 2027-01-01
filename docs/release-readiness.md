# Release readiness

**1.5.0-dev is in development.** The [changelog](../CHANGELOG.md) describes playlist controls and the redesigned popup. Use the [installation guides](README.md#using-music-deck-bridge) to choose a package. Protocol 1 remains in use. [Compatibility](protocol.md)

## Distribution and last verified store versions

| Channel | Last verified version | Evidence |
| --- | --- | --- |
| GitHub Releases | **1.4.1** for Chromium and Firefox, **1.4.1.0** for Stream Deck | [Release and checksums](verification/releases.md#v141). The signed Firefox XPI is for direct installation on Firefox 142+. |
| Elgato Marketplace | **1.3** | [Public listing](verification/stores.md#current-listings) |
| Chrome Web Store | **1.3.0** | [Public listing](verification/stores.md#current-listings) |

The January 2, 2027 check covered public version labels and GitHub asset names. Store labels alone do not identify the installed files, submitted text or processed installer. The [1.4.1 store notes](../store-assets/drafts/v1.4.1/README.md) remain drafts.

## Current validation

| Build | Verified scope |
| --- | --- |
| [`c843ac0`](verification/runtime.md#january-2-signed-in-save-timing) | Windows installation verified. Signed-in Chrome, Edge and temporary Firefox completed six edit cycles plus rapid Next in Edge. [Direct save and delayed chooser fixtures](verification/runtime.md#january-2-direct-save-feedback) |
| [`b32d36a`](verification/runtime.md#january-2-signed-in-integration) | Signed-in Chrome, Edge and temporary Firefox completed key and toolbar edit cycles. Chrome and Edge each opened one temporary window with two enabled keys in standalone apps. [Automated checks and two-hour memory comparison](verification/runtime.md#january-2-consecutive-pwa-checks-and-memory) |
| [`44db4e3`](verification/runtime.md#january-1-standalone-playlist-edits-and-extended-playback) | Signed-in Chrome and Edge each added and removed a track with only the Music app open in that browser. Edge playback was sampled for over two hours across two sessions. |
| [Upgrade paths](verification/runtime.md#january-1-mixed-version-upgrade) | Isolated 1.4.1 and 1.5.0-dev packages retained pairing and a custom port in both upgrade orders. |

## Remaining work

- **Live behavior.** Toolbar saves took 4.4–5.1 seconds to update the key in three trials. The earlier 12.7-second Edge delay remains unexplained. Temporary windows can flash at creation. Edge and Firefox may require direct site playback before toolbar Play works.
- **Coverage limits.** A live interrupted save left no chooser or unintended entry. Delayed chooser cleanup was verified in fixtures. Native ratings on the server-assigned compact layout, a full Windows reset and additional installation configurations still lack independent confirmation.
- **Release preparation.** Follow the [release checklist](development.md#release-checklist) when promotion is authorized. Track Firefox signing, GitHub publication, store review and [Windows testing of the Marketplace processed build](verification/marketplace-drm.md) separately.
