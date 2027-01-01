# Store submissions

Public listings checked January 2, 2027 (Asia/Seoul). Dates in the table are the dates displayed by the stores.

## Current listings

| Store | Public version | Displayed date | Listing and ID |
| --- | --- | --- | --- |
| Elgato Marketplace | **1.3** in Details and release notes | **November 30, 2026** | [Music Deck Bridge](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) · `044e81d9-9671-4277-bcb9-ce8b6d38c3fd` |
| Chrome Web Store | **1.3.0** in English and Korean | Updated **December 1, 2026** | [Music Deck Bridge](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca) · `ldipcjgadbppphalmibkofhigjffnlca` |

Direct responses for the [English](https://chromewebstore.google.com/detail/music-deck-bridge/ldipcjgadbppphalmibkofhigjffnlca?hl=en) and [Korean](https://chromewebstore.google.com/detail/music-deck-bridge/ldipcjgadbppphalmibkofhigjffnlca?hl=ko) Chrome pages both showed December 1. A cached preview showed November 30. The dates identify listing labels only. Console submissions, review dates, the exact uploaded bytes, installation and DRM behavior were outside its scope.

## 1.4.1 package preparation

The [GitHub release inventory](releases.md#v141) identifies the plugin and Chromium packages. The Firefox XPI is for direct installation. On December 28 the separate listed AMO candidate `1.4.1.1` passed lint and a rebuild from the reviewer source ZIP. All 62 payload files matched the signed release after accounting for the manifest version. SHA-256 for the extension ZIP was `76b26bf1255e1a402204a8ccb74f869a0ba65c18a060dec8f4d5c2e81014e277` and for the source ZIP was `02d8d46134a3b263d9774502dfe7c98e93cba7f48c2e3c2c20cc6890c1183d1b`. The [update notes](../../store-assets/drafts/v1.4.1/README.md) are drafts. No store submissions were made as part of this GitHub release.

## 1.3.0 package preparation

The [1.3.0 GitHub packages](releases.md#v130) and [drafts and media](../../store-assets/drafts/v1.3.0/README.md) document preparation. The exact submitted copy and Chrome privacy form remain unverified. The [processed Marketplace installer](marketplace-drm.md) still needs Windows verification.

## November 27 publication verification

The maintainer reported that 1.2.0 publication was complete in both stores. At 01:57 KST, direct requests without signing in returned HTTP 200 for the [Chrome English listing](https://chromewebstore.google.com/detail/music-deck-bridge/ldipcjgadbppphalmibkofhigjffnlca?hl=en), [Chrome Korean listing](https://chromewebstore.google.com/detail/music-deck-bridge/ldipcjgadbppphalmibkofhigjffnlca?hl=ko) and [Elgato listing](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd). The Elgato version and date matched on a second request with a fresh query parameter. The November 30 check still showed 1.2 in Elgato Details and 1.2.0 in its release notes, dated November 23. Chrome showed 1.2.0 in English and Korean, dated November 14. The exact time each update became public is unknown.

At that check, both Chrome pages listed eight languages and described the standalone popup and optional Stream Deck pairing. Elgato's description recommended Add to Chrome for the companion extension, described PIN pairing and mentioned standalone popup use. Its release notes covered Volume Up / Down keys, the popup and eight UI locales. The observed descriptions had links to the companion store with the prepared UTM source, medium and campaign values. Analytics collection was outside the verification scope.

The [local 1.2.0 drafts](../../store-assets/drafts/v1.2.0/README.md) are reference material. Exact Console fields, submission and review history, uploaded package hashes, selected media and processed installers were unavailable. Installation, YouTube Music playback, Stream Deck operation and DRM for the 1.2.0 store packages were outside the verification scope. [GitHub release verification](releases.md#v120) covers the separately distributed packages.

## Earlier store releases

The October 24 report confirms normal operation of the then-published 1.1.2 store components without an itemized installation/migration or control inventory. The listings, store dashboards and runtime operation were not independently inspected for that report. See [runtime confirmation](runtime.md#official-store-components).

GitHub [v1.1.3](releases.md#v113) was published October 29. No store submission was performed as part of that GitHub release. The November 6 observation establishes Elgato public listing status by that date. Maker Console submission and review history, internal version identifiers and the meaning of the displayed date in that workflow remain unverified.

## November 14 public listing review and 1.2.0 drafts

Both official [Chrome locales](https://chromewebstore.google.com/detail/music-deck-bridge/ldipcjgadbppphalmibkofhigjffnlca) showed **1.1.3**, October 30 and two UI languages. The [Elgato listing](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) showed **1.1.3**, November 2 and English/Korean. The descriptions emphasized paired use. Elgato offered a GitHub ZIP as an optional installation method, and the companion links had no UTM parameters.

The versioned [1.2.0 draft index](../../store-assets/drafts/v1.2.0/README.md) records the revised standalone and paired setup language, companion links and final package selection. The proposed UTM URLs reached the corresponding listings with the parameters retained. That routing check leaves publisher analytics unverified. The [GitHub release record](releases.md#v120) distinguishes the initial, temporary r1 and corrected archives.

### Eight-language description drafts

Checks covered all 16 historical drafts, their locale codes, shared links and formatting. All Elgato drafts were within 250–1,500 characters, including newlines, and Chrome short-description references matched the released catalogs. English was prepared for the Elgato description field. The other Elgato translations were reference copy. The review covered local files and URL routing.

## Chrome Web Store publication evidence

The maintainer confirmed Chrome's **1.1.3** publication on November 13. A third-party snapshot reported October 30 as the update date, which the [November 14 check](#november-14-public-listing-review-and-120-drafts) confirmed on the official page. Exact submitted copy and store package identity for that release remain unverified.

## Submitted description history

| Report date (KST) | Reported state |
| --- | --- |
| October 18 | Both stores initially submitted at 1.1.1, Pending review; updated to 1.1.2, Pending review after released-version operation was confirmed |
| October 20 | Chrome publication and store-extension/released-plugin operation confirmed; Marketplace still Pending review |
| October 24 | Both publications complete and normal operation confirmed |

No separate approval outcome for the earlier revision was reported. The maintainer supplied these actual **v1.1.1** descriptions:

| Store | Preserved submitted text |
| --- | --- |
| Elgato Marketplace | [English](../../store-assets/submitted/v1.1.1/elgato-en.md) |
| Chrome Web Store | [English](../../store-assets/submitted/v1.1.1/chrome-en.md) · [Korean](../../store-assets/submitted/v1.1.1/chrome-ko.md) |

The three snapshots remain verbatim, including temporary GitHub companion-download links and Elgato spacing. Revised 1.1.2 descriptions were not supplied. These snapshots document historical submissions, not the current live copy; later supplied revisions belong in separate files.

## Public description correction

On November 6, 2026, the [public Elgato listing](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) showed **1.1.3** with the displayed date **November 2, 2026**. Its English How to Use recommends installing the companion extension via **Add to Chrome** in the Chrome Web Store. It offers the packaged Chrome extension ZIP from GitHub Releases as an optional manual method, with extraction and Chrome's **Load unpacked** step. This observation covers the listing text. The exact submitted description and any connection to the local draft remain unverified.

The maintainer's October 28 inspection and an independent October 29 read found **1.1.2** with the earlier How to Use text. It still described the extension as awaiting publication and pointed to the Chrome Web Store address for a ZIP download.

The October 29 [English How to Use draft](../../store-assets/elgato/how-to-use.en.md) was local and unpublished at that review. It proposed the same split between installation methods, following the [English installation guide](../installation.en.md). The draft and the old v1.1.1 prefix with its companion URL updated totaled 1,460 characters against the [description limit](https://docs.elgato.com/guidelines/products/#description). That count applies to the historical draft and prefix.

The October 29 review could not open the Chrome Web Store listing. It did confirm from the [Chrome listing guide](https://developer.chrome.com/docs/webstore/cws-dashboard-listing#graphic_assets) that the small promotional tile is optional and updated the local upload guide.

## Package and media provenance

[GitHub release verification](releases.md) retains source, CI and public package hashes for each GitHub release. The November observations of 1.1.3 did not establish the Elgato upload hash, media provenance, publication settings, processed installer identity or runtime and DRM results for that package.

[Prepared media](media.md), [maintainer-confirmed operation](runtime.md#official-store-components) and [Console-processed DRM evidence](marketplace-drm.md) have distinct scopes.

## Follow-up

- Record later store revisions with version identifiers, uploaded-file hashes, media selections and supplied descriptions when available.
- Preserve separately obtained processed-installer identity and detailed DRM results in the [DRM record](marketplace-drm.md). Completed operation does not need repeating solely for missing metadata.
