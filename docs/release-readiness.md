# Release readiness

**[1.5.0 is available on GitHub](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.5.0).** The [changelog](../CHANGELOG.md) describes playlist controls and the redesigned popup. Use the [installation guides](README.md#using-music-deck-bridge) to choose a package. Protocol 1 remains in use. [Compatibility](protocol.md)

## Distribution and last verified store versions

| Channel | Last verified version | Evidence |
| --- | --- | --- |
| GitHub Releases | **1.5.0** for Chromium and Firefox, **1.5.0.0** for Stream Deck | [Release and checksums](verification/releases.md#v150). The signed Firefox XPI is for direct installation on Firefox 142+. |
| Elgato Marketplace | **1.3** | [Public listing](verification/stores.md#current-listings) |
| Chrome Web Store | **1.3.0** | [Public listing](verification/stores.md#current-listings) |

The January 3, 2027 GitHub check covered all four public downloads. Store labels were last checked January 2. Store labels alone do not identify the installed files, submitted text or processed installer. The [1.4.1 store notes](../store-assets/drafts/v1.4.1/README.md) remain drafts.

## Current validation

| Build | Verified scope |
| --- | --- |
| [`dcc2548`](verification/releases.md#v150) | Released 1.5.0. Windows and Ubuntu CI passed. Verified all public packages, source files and the signed Firefox upgrade from 1.4.1. [Earlier test failures](verification/releases.md#browser-test-follow-up) |
| [`bf8d70a`](verification/runtime.md#january-2-windows-plugin-update) | Windows plugin update verified. Chrome playlist edits and key feedback passed. All 16 volume clicks reached the bridge. Edge playback worked after direct site playback. The first Play remains unresolved. |
| [`728cdb5`](verification/runtime.md#january-2-final-signed-in-integration) | Signed-in edits passed in Chrome, Edge and temporary Firefox, including app-only Chrome and Edge, covered Firefox and reopening the Edge popup mid-save. [Covered Edge timing](verification/runtime.md#january-2-closed-playlist-verification) and installed files were verified. All 83 Chromium runtime cases passed after correcting the retry timing test. |
| [`cd3388a`](verification/runtime.md#january-2-covered-save-feedback) | Repeating the covered Edge sequence reduced observed key feedback to 4.59–5.26 s. Firefox independently confirmed each addition and removal. |
| [`37ebf76`](verification/runtime.md#january-2-covered-edge-saves) | With the signed-in Edge Music app fully covered, two toolbar saves and one Virtual Stream Deck save passed. Firefox verified each addition and removal. Key feedback took 11.73–13.53 s. |
| [`245c944`](verification/runtime.md#january-2-cross-browser-checks-after-refactoring) | Signed-in Chrome, Edge and temporary Firefox completed toolbar saves and Virtual Stream Deck removals with the player visible. Edge app-only key edits passed. Edge toolbar saves failed with the Music app fully covered. |
| [`d9bbedd`](verification/runtime.md#january-2-edge-save-timing) | Windows files verified. With a lagging playlist total in signed-in Edge the key updated in 5.53 s. A separate run without diagnostics took 5.54 s. Firefox independently verified the playlist after each edit. |
| [`bc23f7c`](verification/runtime.md#january-2-minimized-removal-and-key-timing) | Windows files verified. Three Edge app-only cycles and one toolbar save with key removal each in Chrome, Edge and temporary Firefox. The long Edge read recurred with a shorter wait before the final check. |
| [`502a8c8`](verification/runtime.md#january-2-save-rechecks-and-first-play) | Windows files verified. Signed-in Edge toolbar save and removal checked against Firefox. Slow save checks covered in fixtures. Earlier `265bf5d` trials covered all three browsers, site-specific playback guidance and minimized Edge windows. |
| [`c843ac0`](verification/runtime.md#january-2-signed-in-save-timing) | Windows installation verified. Signed-in Chrome, Edge and temporary Firefox completed six edit cycles plus rapid Next in Edge. [Direct save and delayed chooser fixtures](verification/runtime.md#january-2-direct-save-feedback) |
| [`b32d36a`](verification/runtime.md#january-2-signed-in-integration) | Signed-in Chrome, Edge and temporary Firefox completed key and toolbar edit cycles. Chrome and Edge each opened one temporary window with two enabled keys in standalone apps. [Automated checks and two-hour memory comparison](verification/runtime.md#january-2-consecutive-pwa-checks-and-memory) |
| [`44db4e3`](verification/runtime.md#january-1-standalone-playlist-edits-and-extended-playback) | Signed-in Chrome and Edge each added and removed a track with only the Music app open in that browser. Edge playback was sampled for over two hours across two sessions. |
| [Upgrade paths](verification/runtime.md#january-1-mixed-version-upgrade) | Isolated 1.4.1 and 1.5.0-dev packages retained pairing and a custom port in both upgrade orders. |

## Remaining work

- **Live behavior.** [Covered Edge saves](verification/runtime.md#january-2-closed-playlist-verification) still take several seconds to confirm. Wait for the pending check before pressing again. [Earlier Edge timing](verification/runtime.md#january-2-edge-save-timing) also varied with playlist totals. A lone check or a different kind of incomplete list can use the full wait. Monitor for a recurrence of the earlier standalone removal miss. A delayed menu is covered by tests, but the original cause remains unknown. Brief window exposure remains possible. Edge and Firefox can require direct playback or [site-specific autoplay permission](troubleshooting.md).
- **Coverage limits.** A live interrupted save left no chooser or unintended entry. Delayed chooser cleanup was verified in fixtures. Native ratings on the server-assigned compact layout, a full Windows reset and additional installation configurations still lack independent confirmation.
- **Stores.** Prepare updated screenshots and submission materials for each store. Verify [the Marketplace processed build on Windows](verification/marketplace-drm.md) separately from the GitHub package.
