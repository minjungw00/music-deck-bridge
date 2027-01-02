# Release verification

Publication evidence through January 3, 2027 (Asia/Seoul). [GitHub Releases](https://github.com/minjungw00/music-deck-bridge/releases/latest) and [store availability](stores.md) are tracked separately.

## v1.5.0

[Published on GitHub](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.5.0) as the latest stable release on January 3, 2027 at 01:15:54 KST. Annotated tag `0107b42a65d5c79b82e065532b753a77c87b753a` resolves to `dcc2548f68b2f89deef896a0e27d25773d14ed27`. Both extensions report 1.5.0, the Stream Deck manifest reports 1.5.0.0 and the protocol remains at 1.

[Windows and Ubuntu CI](https://github.com/minjungw00/music-deck-bridge/actions/runs/53321229245) each passed 856 Node and 16 Python tests, npm audit, Firefox lint and official Elgato packaging. Ubuntu and the local Chromium run each passed 259 cases. Both CI downloads matched their GitHub digests, metadata and inner checksums. The 163 plugin files and 51 Chromium files matched local builds on both platforms. Only line endings differed in the Windows unsigned Firefox ZIP's generated `manifest.json` and `build-version.js`. The plugin and Chromium ZIP use Windows CI bytes.

The maintainer signed the unlisted Firefox XPI from `b2df44b`. All 51 payload files matched the final signing candidate. Windows Firefox 162.0.2 with signature checks enabled upgraded from 1.4.1 in an isolated profile and retained the installation date, active status, signed state and exact XPI after restart. The original candidate also passed 97 Firefox page fixtures. Subsequent changes affected tests, documentation and the test command string bundled from package metadata.

| Public file | Bytes | SHA-256 |
| --- | ---: | --- |
| `SHA256SUMS.txt` | 323 | `27ed05912c93d7653703473fb1dacfe464bae726a9ee74c62a33dc0e5a10127b` |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 1008236 | `95b63f4d1f99922e8866c05b0d762bb83f24d2ee9a9e9209f9a4acc1cdbd8883` |
| `music-deck-bridge-chrome-1.5.0.zip` | 204336 | `681caeeb57b7a4b521aaa5bff3ef3da10ea0f00f33bef4cfe7a3c194eddb85d1` |
| `music-deck-bridge-firefox-1.5.0.xpi` | 224393 | `637614b1bf64ae3a777a5297ace0ee600dc3597971332eb4a065f0625a559164` |

Draft and anonymous public downloads matched all four files. The tag archive matched all 481 tracked files. [Signed-in tests](runtime.md#january-2-final-signed-in-integration) and the [Windows plugin update](runtime.md#january-2-windows-plugin-update) used development builds. Store submissions and processed installers remain separate.

### Browser test follow-up

- [First run](https://github.com/minjungw00/music-deck-bridge/actions/runs/53315596404) on `b2df44b` expected a pending Like after Next. Waiting another 550 ms locally reproduced the failure. The old request returned `player-changed` without rating the new song. The test now checks track change and document reload separately after an observed disabled-button retry.
- [Second run](https://github.com/minjungw00/music-deck-bridge/actions/runs/53317267829) on `922f9d9` timed out waiting for a Dislike response. Separate browser and bridge sessions prevent either case from matching the other's initial state. Both cases passed three local repetitions. The original timeout cause remains uncertain.
- [Parallel run](https://github.com/minjungw00/music-deck-bridge/actions/runs/53318609758) on `67b5504` exceeded the 30 s inspector timeout and received `player-changed` on Add after removal. Both passed three local repetitions and the Ubuntu retry. The retry reported `command-timeout` instead of `player-not-ready` for a disabled Next control with a 250 ms deadline. The final run executed browser files sequentially with unchanged deadlines and assertions. These passes do not establish the cause of each intermittent failure.

## v1.4.1

On January 2, 2027 the [GitHub latest release API](https://api.github.com/repos/minjungw00/music-deck-bridge/releases/latest) returned `v1.4.1` and the four asset names below. The digest and installation checks date from the original publication.
[Published on GitHub](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.4.1) as the latest stable release on December 28, 2026 at 03:57:54 KST. Annotated tag `dd38eae73511f1d2c2593f58a9504bfa3260c4b8` resolves to `648d7709b5a9c4666d4b3a10b31b06dcef986dcf`. Both extensions report 1.4.1, the plugin manifest reports 1.4.1.0 and the bridge protocol remains at 1.

[Windows and Ubuntu CI](https://github.com/minjungw00/music-deck-bridge/actions/runs/52155151499) passed on that commit. Local checks passed 752 Node, 154 Chromium and 16 Python tests, npm audit, Elgato validation and Firefox lint. Both CI archives matched their GitHub digests, metadata and internal checksums. Their 118 plugin and 60 Chromium files matched the local packages. Of 62 unsigned Firefox files, only two generated Windows files had CRLF differences. The plugin and Chromium ZIP use Windows CI bytes. The maintainer-signed unlisted XPI matched all 62 signing candidate files.

| Public file | Bytes | SHA-256 |
| --- | --- | --- |
| `SHA256SUMS.txt` | 323 | `073fb8b7521353722a7f5d6a977094c56fa6f3cad05e05f5105941ad242a7e76` |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 769434 | `f3ff7a5c47769672d9423a38dcaf23f9f7a4f460beb57a006fb1b1c4d17309bf` |
| `music-deck-bridge-chrome-1.4.1.zip` | 265555 | `97171b10785516f6c05f3da395998604f7572d77ae99b7f58b6ff8427ca3aa67` |
| `music-deck-bridge-firefox-1.4.1.xpi` | 287060 | `e0f7101d34108053c4ebaa7c57703d426f714dc66c3c178624543a2e352caabf` |

Draft and public downloads matched all four files. The tag archive matched all 428 source files. Windows Firefox 162.0.2 installed signed 1.4.0 in a separate headless profile with signature enforcement enabled, upgraded to 1.4.1 and restarted. The add-on retained its installation date, signed state and active status. The installed XPI matched the release bytes. The [physical and virtual controls](runtime.md#december-28-installed-windows-build) and [dial follow-up](runtime.md#december-28-volume-dial-follow-up) used development builds. Server-assigned miniplayer ratings, additional Windows installation configurations and Marketplace processing remain open.

## v1.4.0

[Published on GitHub](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.4.0) on December 26, 2026 at 02:57:33 KST. Annotated tag `3f046869aa4918a82a967fb46d0e91e3206b5f01` resolves to `9fdb99b281b52547b421107c03ca3fb283e8f0a7`. Chrome and Firefox report 1.4.0, the plugin manifest reports 1.4.0.0 and the bridge protocol remains at 1.

The [first run](https://github.com/minjungw00/music-deck-bridge/actions/runs/51824145708) on `2639b83` observed intermediate volume and rating snapshots on Windows. Coarse local timers reproduced both failures. The test fixture now waits for a sync following the final input before closing the page. The product files stayed unchanged. Local checks passed 735 Node tests, 103 Chromium cases, 11 Python tests, official Elgato validation and the Firefox signing candidate check.

[Final CI](https://github.com/minjungw00/music-deck-bridge/actions/runs/51824601251) passed on Windows and Ubuntu. Both artifact downloads matched their GitHub digests, source metadata and inner inventories. The 118 plugin and 59 Chrome files matched local builds, comparing the Elgato manifest as JSON. Of 61 unsigned Firefox files, only the Windows-generated `manifest.json` and `build-version.js` differed from local output, entirely due to CRLF line endings. The public plugin and Chromium ZIP use Windows CI bytes. The maintainer supplied the unlisted XPI. All 61 payload files matched the signing candidate, including the Firefox 142 minimum, and the archive contained the expected signature files. Firefox verifies the signature at installation. The direct release inventory covers all three packages.

| Public file | Bytes | SHA-256 |
| --- | --- | --- |
| `SHA256SUMS.txt` | 323 | `18dd10a146497625a29981d51ccb11994a0a9e63295b064fa9486e5404da4ccc` |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 767541 | `54490d6145e0c94a28185f924efa3871112d6e5379435b0b5ec80f714590f77e` |
| `music-deck-bridge-chrome-1.4.0.zip` | 249800 | `c85459d4e2fe1464ef9aef33308dab1870ea23b710a9c6b4cb850b554d73febd` |
| `music-deck-bridge-firefox-1.4.0.xpi` | 270297 | `b1f4b4c52375ebc381f6e8ca0a76dbff8d701f02d7d463a552d84ec9d90a9d87` |

Draft and public downloads matched all four files. The source ZIP matched all 414 tagged files. The [live checks](runtime.md#volume-follow-up) used development builds. On December 27, Windows Firefox accepted the [public XPI and a local upgrade to a signed development build](runtime.md#december-27-signed-firefox-upgrade). Windows plugin upgrade and removal across configurations and Marketplace DRM verification remain separate checks.

## v1.3.0

[Published on GitHub](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.3.0) November 29 at 03:16:27 KST. Annotated tag `6987997b42509b6d818c5587ae841c279095a12b` resolves to the requested source `504e0671d83ba8313e9fe59e294ad3478d8f44a8`. Source and Chrome are **1.3.0**, the Stream Deck plugin is **1.3.0.0**, and the bridge protocol is **1**. The original tag object `acb6a8f0e787571c54cd0fde371a81d8a8783810` is retained at `archive/v1.3.0-initial` and resolves to `a397f232938d22b188399ff269c551db0897d91b`.

[Exact-source CI](https://github.com/minjungw00/music-deck-bridge/actions/runs/46174489271) passed on Windows and Ubuntu. The two CI artifacts matched GitHub's outer digests, source/run metadata and package inventories. The 57 Chrome and 118 Stream Deck payload files matched across both platforms and an independent locked build, with the Elgato-normalized manifest compared as JSON. The release uses the Windows CI package bytes. Draft and anonymous public downloads matched all three files, and all 371 files in the public source ZIP matched the tag.

| Public file | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 745541 | `65592297773c8327960c12ca6d0e24576c1eb03f928ae0dd0b8e6ec6615c7f13` |
| `music-deck-bridge-chrome-1.3.0.zip` | 210622 | `244a5940b7906c6aebe5bb770a631af411e09e662ed1dd1591105ceb3c5bffdc` |
| `SHA256SUMS.txt` | 221 | `aabc98651148e31c05e1d239a8c25e07edf34dadf40996d9e9effca26e9d54fa` |

The [store submission index](../../store-assets/drafts/v1.3.0/README.md) links these packages. [Store verification](stores.md) and [DRM verification](marketplace-drm.md) track the other distribution paths.

## v1.3.0 preparation

The November 29 pre-release review at `a0810f5ae310400154ddfeadad73c95bf7c85897` passed 367 local Node tests, three Chromium fixtures, two Python packaging tests and static checks. A temporary stable build passed a locked install, both packaging paths, official Elgato validation and checksum verification. Its payloads contained 57 Chrome and 118 plugin files. Chrome permissions, host permissions and minimum Chrome version matched 1.2.0. [Security observations](../security-readiness.md)

On November 29, 2026 (Asia/Seoul), source and Chrome were promoted to `1.3.0` and the plugin manifest reports `1.3.0.0`. The initial annotated tag `v1.3.0` (`acb6a8f0e787571c54cd0fde371a81d8a8783810`) was pushed and resolves to `a397f232938d22b188399ff269c551db0897d91b`. Its [first CI run](https://github.com/minjungw00/music-deck-bridge/actions/runs/46170471390) passed on Windows and stopped during Ubuntu Chromium checks. The same local timeout identified a fixture waiting for development-only playback traces after stable promotion disabled them.

The test-only commit `30333d1bac5814c94443f51a842fe7d3e167904f` verifies the ordered Play/Pause calls and final state in both channels, and verifies the extra traces in development. Local stable Chromium and the development startup fixture passed, along with [Windows and Ubuntu CI](https://github.com/minjungw00/music-deck-bridge/actions/runs/46170908746) on the corrected commit. Both CI outer archive digests and inner inventories matched. All 118 plugin and 57 Chrome payload files matched across platforms and a clean build of that source. The prepared files use the Windows CI package bytes.

| Prepared file | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 744616 | `91147678a064d9160c1687eea0fcd4c031895b1971d313b159dd598246e5c97d` |
| `music-deck-bridge-chrome-1.3.0.zip` | 210611 | `4085d7578e736a4b4bed8263f04745c4a83f316fb1e1e687bf21c43714ff5b13` |
| `SHA256SUMS.txt` | 221 | `5d1eaa308273caf724755d26b8f527efaf5345736e28c8045405fa6e4e6f69fc` |

These checksums identify the earlier local packages. The first tag object and the published package identities are recorded in the [final release](#v130).

### Dependency PR review before publication

PRs [#15](https://github.com/minjungw00/music-deck-bridge/pull/15), [#16](https://github.com/minjungw00/music-deck-bridge/pull/16), [#17](https://github.com/minjungw00/music-deck-bridge/pull/17) and [#18](https://github.com/minjungw00/music-deck-bridge/pull/18) updated ws to `8.23.0`, Playwright to `1.65.1`, the Stream Deck SDK to `3.0.6` and the Elgato CLI to `1.10.5`. The Playwright lockfile conflict was resolved against `main`, the SDK PR was checked again with the corrected stable-build fixture and the packaged notices were updated. Integrated `main` at `7efd68d0d48e90a0f65274b68261a838d66db4be` passed [Windows and Ubuntu CI](https://github.com/minjungw00/music-deck-bridge/actions/runs/46173825001). The final 1.3.0 release includes all four changes.

## v1.2.0

### Current corrected publication

At the maintainer's explicit instruction before store publication, the canonical **1.2.0** Chrome archive/checksum and source tag were replaced on November 14 at **01:39:34–39 KST** to include Open YouTube Music. This is a documented exception to the default preservation rule. Application versions remain source/Chrome **1.2.0**, plugin **1.2.0.0**, protocol **1**. Annotated tag `v1.2.0` is now `63b8e8fb63c5a35db5267347f0a5f0ab4eb6cc55`, resolving to source `86e66c2d36b94a93a63fe488a95261ba14033c54`.

[Exact-source CI 43464167437](https://github.com/minjungw00/music-deck-bridge/actions/runs/43464167437) passed on Windows and Ubuntu: 297 Node tests, two Python cases, checks, audit with zero reported vulnerabilities and official packaging on both OSes; Ubuntu also passed three Chromium fixtures. Both CI outer digests/metadata/inventories and all 44 Chrome / 76 plugin payloads were verified against source and each other. The canonical Chrome ZIP preserves the corrected Windows CI bytes. The unchanged original plugin asset (`744189365`) is reused with its original bytes.

The original tag object `ed46318b90ec99f2265baac455c6f679df6ae792` was retained as `archive/v1.2.0-initial`, resolving to the initial source `ff139a755b25d36fc103799fa58956789808cb82`. Verified copies of all six preceding files, notes and API metadata were retained locally under `dist/archive/1.2.0-before-canonical-replacement/`. The tag update used an exact previous-tag lease. Only the canonical Chrome ZIP/checksum were replaced; the three temporary r1 attachments were removed. Their historical source/tag and hashes remain recorded below. Earlier releases and store submissions were not changed.

All three current files were downloaded anonymously and matched the prepared packages/checksum inventory. The automatic public `v1.2.0.zip` source archive's 274 files matched the corrected tag, including the popup-opening fix. The latest-release API still reports 1.2.0 as non-draft/non-prerelease. Release notes and store-preparation links now identify the standard corrected Chrome ZIP. This GitHub release verification covers the corrected archive and tagged source. The [November 27 store publication record](stores.md#november-27-publication-verification) covers the public listings. Real-site, hardware/PWA/native-startup and DRM operation were outside this release verification.

| Current public asset | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 548994 | `e60149ca97452c8cb5a5690f468b2b51d75e4fa2dc8a93ad4883e676ddc5acb9` |
| `music-deck-bridge-chrome-1.2.0.zip` | 160682 | `f423aef0414da08480ceaef4145b4b1ef0866107eb8b375e285a8a3324341397` |
| `SHA256SUMS.txt` | 221 | `055b7a046d0e36e829558867f5db094e2d7ec7d9f324fa9fb2278e3eb61a09ae` |

### Initial publication (superseded)

[Published](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.2.0) November 14 at 00:42:50 KST through the explicitly authorized direct GitHub path. At that initial publication, annotated tag `v1.2.0` (`ed46318b90ec99f2265baac455c6f679df6ae792`) resolved to source `ff139a755b25d36fc103799fa58956789808cb82`. Source/Chrome **1.2.0**, plugin **1.2.0.0**, protocol **1**. The development label was removed without selecting another cycle.

Scope: live popup controls/artwork, token-free standalone control using the shared Chrome engine, volume slider/mute, Volume Up / Down keys and configurable numeric feedback, PIN/setup layout, eight-language UI and localization fixes, shared artwork admission and volume-state refactoring. Release notes retain outstanding real-site/device/native-startup/DRM coverage and the local short-deadline fixture observations; [runtime evidence](runtime.md#november-14-stable-release-checks) separates the measured clock jumps from the unproven failure cause. No 1.2.0 store submission was performed.

[Exact-source CI 43454249656](https://github.com/minjungw00/music-deck-bridge/actions/runs/43454249656) passed on Windows and Ubuntu: 288 Node tests, two Python packaging tests, static checks, zero reported npm audit vulnerabilities and official Elgato validation/packaging on each OS. Ubuntu also passed three Chromium fixtures (MV3 player, eight native popup catalogs and 64 inspector locale/action/settings combinations). Local stable-source static/audit/Python/browser checks passed; its first full Node run passed 286/288, followed by five passing targeted wall-clock and monotonic-clock comparisons. This is not recorded as a passing local full stable-source Node run.

Both downloaded CI artifacts matched GitHub's outer-archive digests, source/run/version metadata and internal checksums. All 76 plugin / 44 extension payload files matched the source and each other across OSes, comparing the CLI-normalized manifest as JSON. CI metadata is retained separately and excluded from the three release assets. The release preserves the Windows CI archive bytes.

All three files downloaded from the draft matched the prepared inventory before publication. Authenticated latest-release metadata then reported `draft: false`, `prerelease: false`; anonymous public downloads matched all three prepared files byte-for-byte and passed the release checksum verifier. Previous public tags/assets, submitted packages, delivered development folders and existing previews remain preserved. Repository [security settings and open alerts](../security-readiness.md) were rechecked without changing settings. Store publication and physical installation results remain separate.

| Public asset | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 548994 | `e60149ca97452c8cb5a5690f468b2b51d75e4fa2dc8a93ad4883e676ddc5acb9` |
| `music-deck-bridge-chrome-1.2.0.zip` | 160154 | `a7ffb9eefe5d813da5232dca6a7f00144bfc6a2d977cbdb1917921d8b4ee6b79` |
| `SHA256SUMS.txt` | 221 | `94c2cee7dac2465c28a3306fe0d106cfdce4a4870dd6944cd7fcc006894d3fca` |

The initial publication above was followed by the temporary r1 attachment below and then superseded by the explicitly authorized canonical replacement recorded at the top of this section. Each observation retains its source/package scope.

### Temporary r1 Chrome revision (superseded)

At the maintainer's request, the existing 1.2.0 release received a separately identified Chrome **r1** revision on November 14 at **01:28:19 KST**. Application versions remain Chrome/source 1.2.0 and plugin 1.2.0.0. At that stage, the original `v1.2.0` tag and all three original asset IDs, sizes and bytes remained unchanged. Source revision tag `v1.2.0-r1` points to `8933d1cca5fb1b60c183b2f88bb405d9beb6acb9`; at that stage the automatic source archives still referred to the original tag.

The fix adds Open YouTube Music to an empty popup and reuses/focuses existing tabs without pairing. [Exact-source CI 43462436276](https://github.com/minjungw00/music-deck-bridge/actions/runs/43462436276) passed on Windows and Ubuntu: 297 Node tests, two Python cases, checks, audit with zero reported vulnerabilities and official packaging on each OS; Ubuntu passed all three Chromium fixtures. All 44 Chrome and 76 plugin payloads matched source and each other across platforms. The plugin payload also matched the original published package, which is reused byte-for-byte. The renamed r1 Chrome ZIP preserves Windows CI archive bytes; renaming does not change its internal numeric version.

The new three assets were anonymously downloaded and matched the prepared files. The original three were also downloaded again and matched their retained hashes/bytes. `SHA256SUMS-r1.txt` covers the revised Chrome ZIP, revision metadata and reused original plugin; the original checksum inventory remains intact. At that stage, release notes recommended the r1 download and source links above the original note text, which was preserved verbatim. No new store submission, real-site, physical-device, Windows PWA/native-startup or processed DRM execution was performed; [runtime coverage](runtime.md#november-14-post-release-popup-opening-fix) retains fixture scope.

| Added asset | Bytes | SHA-256 |
| --- | --- | --- |
| `music-deck-bridge-chrome-1.2.0-r1.zip` | 160682 | `676fc6674be20b8c99f47fe920f377b3b5d5f914eb3993b9fc6fa376f6279864` |
| `BUILD-INFO-r1.json` | 1151 | `a358fa6145b9163fb161dad7d5cd7c5a1d3a69df4aebb370b8dd19b0e6fc1e50` |
| `SHA256SUMS-r1.txt` | 309 | `90b7fb2a64114cfc867d674ce79e5c0c9ed73f52bf45b9436da7b90f66fd0dca` |

## v1.1.3

[Published](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.1.3) October 29 at 08:22:07 KST, following explicit maintainer authorization. Annotated tag `v1.1.3` resolves to source `5a844743116783b6025823bcbfb497e7190ec492`. Source/Chrome **1.1.3**, plugin **1.1.3.0**, protocol **1**. The selected target was promoted without selecting a new development cycle.

Scope: proportional Current Track key artwork, bounded startup/destination playback recovery, independent dispatch/result confirmation, bounded diagnostics, playback refactoring and SDK/CLI/security dependency updates. [Runtime evidence](runtime.md#current-evidence) separates maintainer-confirmed recovery before the refactor from automated coverage of the final source. The release notes disclose unconfirmed Previous outcomes at a restored selection's beginning and outstanding independent Windows hardware/native-startup, signed-in Music and identified Maker Console DRM execution coverage.

[Exact-source CI 40786383387](https://github.com/minjungw00/music-deck-bridge/actions/runs/40786383387) passed on Windows and Ubuntu. Both job logs confirm 218 Node tests, two Python packaging tests, checks, audit with zero reported vulnerabilities and official Elgato validation/packaging. Ubuntu also passed Chromium 156.0.8078.4 MV3 integration using a local player fixture. A separate local run of the stable source passed these checks as well; its modeled later Pause timings were 33/33 ms, not device measurements. Repository security settings and open alerts were [rechecked](../security-readiness.md) before release.

Both downloaded CI artifacts matched GitHub's outer-archive digest and their source/run/version metadata and checksum inventories. All 60 plugin and 25 Chrome payload files matched the source-verified local packages; Windows/Ubuntu payload bytes were identical. The CLI-normalized plugin manifest was compared to source as JSON. CI `BUILD-INFO.json` describes a CI build (`channel: development`) of stable source 1.1.3; that file is retained for provenance and excluded from the release assets.

The release preserves Windows CI package bytes. A draft was uploaded and its three files downloaded and compared before publication; subsequent anonymous public downloads matched all three prepared release files byte-for-byte. GitHub reports v1.1.3 as latest, non-draft and non-prerelease. Previous tags/assets, submitted packages and delivered development folders were preserved. No store submission was performed as part of the October 29 GitHub release. The [later Elgato public listing observation](stores.md#public-description-correction) has its own scope. The hashes below identify GitHub assets.

| Public asset | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 522218 | `77989618b96aec355b353eac7a94a7691b1a65bd3a402379d3700b5be1e3b4f9` |
| `music-deck-bridge-chrome-1.1.3.zip` | 57209 | `cd4cb574f1fa41d25f3af1bf00d5ae262b76325dbe9fa667290f86a05c540bdd` |
| `SHA256SUMS.txt` | 221 | `92a184d0c071ee2737ff3a9a18fc0b50972f36718a781639406678437665afc5` |

## v1.1.2

[Published](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.1.2) October 18 at 23:43 KST. Tag source: `0e0401f2f2635677c14cdb9f967410dda51bbe29`. Source/Chrome **1.1.2**, plugin **1.1.2.0**, protocol **1**.

Before the October 29 v1.1.3 promotion, a read-only latest-release API check still identified v1.1.2 with the same asset names, sizes and package digests below. That earlier recheck was metadata verification, not a fresh download/rehash or runtime test.

Scope: role-based plugin/extension/content/inspector modules, pairing persistence and management ordering, port lifecycle, bounded/retryable display output, artwork deduplication and tab/page recovery. The maintainer confirmed normal operation before release; that report and its limits are recorded in [runtime verification](runtime.md#112-refactor).

[Exact-source main CI 39136965856](https://github.com/minjungw00/music-deck-bridge/actions/runs/39136965856) passed on Windows and Ubuntu: 154 Node tests, two Python packaging tests, syntax/resources/locales/version checks, audit with zero reported vulnerabilities and official Elgato validation/packaging. Ubuntu also passed the actual Chromium MV3 local fixture.

Release-time API checks found no open Dependabot or secret-scanning alerts; existing reporting/scanning/protection settings remained enabled.

Both downloaded OS artifacts matched source/run/version metadata and checksums. Their 60 plugin and 24 Chrome payload files were identical across OSes and matched the tagged source, accounting for the official CLI removing the plugin manifest's final newline.

The release preserves Windows CI archive bytes. Draft downloads and anonymous public downloads matched all three prepared release files byte-for-byte; at publication GitHub reported v1.1.2 as the latest, non-draft, non-prerelease release. Store submissions and Console-processed DRM execution remain separate.

| Public asset | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 466733 | `a7fb228da9a8eac454ddaa99834cce48c745839071d9ed2428c319fe79680590` |
| `music-deck-bridge-chrome-1.1.2.zip` | 51884 | `024e81f54279b209c6c167225ca76516ceedb611c99084f1b8cbba3bbdfe2e1b` |
| `SHA256SUMS.txt` | 221 | Covers exactly the two packages above |

## v1.1.1

[Published](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.1.1) October 18 at 16:16 KST. Tag source: `33b4757364e2e2c153cecc635027024662fffdbd`. Source/Chrome **1.1.1**, plugin **1.1.1.0**, protocol **1**.

Scope: equal single-line popup buttons, heading icon, offline preview tool and selected product images. [Runtime coverage](runtime.md) and [media provenance](media.md) distinguish fixtures from actual device captures. No installer code fix is claimed.

[Exact-source CI 39106843325](https://github.com/minjungw00/music-deck-bridge/actions/runs/39106843325) passed on Windows and Ubuntu: 117 Node tests, two Python distribution tests, syntax/resources/locales/version checks, audit with zero reported vulnerabilities and official Elgato validation/packaging. Ubuntu also passed the actual Chromium MV3 fixture.

Both downloaded OS artifacts matched their source/run/version metadata and checksums. Their 62 plugin and 15 Chrome payload files were identical across OSes and matched the source, accounting for the official CLI removing the plugin manifest's final newline.

The release preserves Windows CI archive bytes; draft and public downloads matched them byte-for-byte.

| Public asset | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 483383 | `ffe7a11c3965d5b7da1169afd16f8f20792c8ae4c9c18bed3234ba46c8750aca` |
| `music-deck-bridge-chrome-1.1.1.zip` | 45884 | `810ea1cc37db886483842aee8776cbd473d63129ddfb6375e4af0dc4336d25ad` |
| `SHA256SUMS.txt` | 221 | Covers exactly the two packages above |

## v1.1.0

[Published](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.1.0) October 18 at 14:52 KST. Tag source: `7eb20a58b22df782af6cd80a360c27cde5100264`. Source/Chrome **1.1.0**, plugin **1.1.0.0**, protocol **1**.

Scope: player launch/command continuation, ratings, connection recovery, playback/mute feedback, configurable key/dial artwork/text and protocol negotiation. [Exact-source main CI 39101874429](https://github.com/minjungw00/music-deck-bridge/actions/runs/39101874429) passed the same 117 Node/two Python tests, checks, audit and official packaging on both OSes, plus Ubuntu Chromium integration. Downloaded artifact metadata/checksums, identical unpacked OS payloads and draft/public Windows package bytes were verified.

| Public asset | Bytes | SHA-256 |
| --- | --- | --- |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | 483367 | `ae96cb8a48d6b06baf8a58ba8c822cf4cafea6862249b5e1e7805de8e709ba88` |
| `music-deck-bridge-chrome-1.1.0.zip` | 45786 | `9a137d821de98e9cf1f48e2b826f90dd5abc20873d27389712b04e62cdca1765` |
| `SHA256SUMS.txt` | 221 | Covers exactly the two packages above |

## Earlier history

[v1.0.0](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.0.0) and [v1.0.1](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.0.1) were published October 17. Their tags/assets remain unchanged; their release pages retain package inventories. The unpublished v1.0.2 candidate was superseded by v1.1.0. Intermediate development labels do not represent additional public releases.

v1.0.0 used a geometric red mark; v1.0.1 introduced the magenta play-disc mark, followed by matching action icons. Earlier artwork and detailed intermediate measurements remain in Git history. Current behavior is described in the [changelog](../../CHANGELOG.md) and guides.
