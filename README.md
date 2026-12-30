# Music Deck Bridge

![Music Deck Bridge — Control YouTube Music with your Stream Deck](store-assets/elgato/listing/thumbnail-1920x960.png)

Control YouTube Music from Elgato Stream Deck using a browser extension.

[한국어 설치 안내](docs/installation.ko.md) · [Installation](docs/installation.en.md) · [Troubleshooting](docs/troubleshooting.md)

The Chrome extension controls YouTube Music in a regular Chrome tab or in the app installed through Chrome (PWA). Pair it with the Stream Deck plugin to control playback from Stream Deck. The extension also works on its own from the Chrome toolbar.

**1.4.1** detects the browser during PIN pairing and supports the centered YouTube Music player bar. It pairs Chrome, Edge, Brave, Vivaldi, Opera and Firefox independently. Choose **Control browser** in any Stream Deck action to switch all keys and dials together. Each toolbar popup controls its own browser. Use the Chromium ZIP for Chromium browsers and a signed XPI for Firefox. [Installation](docs/installation.en.md#method-2-github-releases) · [Verification scope](docs/verification/runtime.md#december-23-browser-compatibility)

**1.5.0-dev** adds [playlist controls](docs/troubleshooting.md#playlist-key) to the redesigned extension popup and Stream Deck. Save or remove the current song, play a preset playlist, or turn the dial to choose one and press to play. [재생목록 버튼과 다이얼 설정 및 주의사항](docs/troubleshooting.md#playlist-key)

## Installation

**Install the Stream Deck plugin from [Elgato Marketplace](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) and the Chrome extension from [Chrome Web Store](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca).** Add both components, then complete PIN pairing. No separate Node.js, npm or Python installation is needed: Stream Deck provides the plugin runtime. Prebuilt packages are also available from [GitHub Releases](https://github.com/minjungw00/music-deck-bridge/releases/latest).

| Method | Audience and availability | Instructions |
| --- | --- | --- |
| Official stores | Recommended for general users; Elgato Marketplace and Chrome Web Store | [English](docs/installation.en.md#method-1-official-stores) / [한국어](docs/installation.ko.md#method-1-official-stores) |
| GitHub Releases | General users; stable prebuilt packages | [English](docs/installation.en.md#method-2-github-releases) / [한국어](docs/installation.ko.md#method-2-github-releases) |
| GitHub Actions | Testers; latest development packages, stability not guaranteed; GitHub sign-in required | [English](docs/installation.en.md#method-3-github-actions) / [한국어](docs/installation.ko.md#method-3-github-actions) |
| Build from source | Developers; requires Node.js 24 and npm, plus Python 3.10+ for packaging | [English](docs/installation.en.md#method-4-build-from-source) / [한국어](docs/installation.ko.md#method-4-build-from-source) |

Find the version available through each installation method in [release readiness](docs/release-readiness.md). See the [changelog](CHANGELOG.md) for version-specific features and fixes.

## Requirements

| Component | Supported target |
| --- | --- |
| OS | Windows 10 / 11 |
| Browser | Google Chrome 116+ |
| Stream Deck software | 7.1+ (provides Node.js 24) |
| Device | Key actions target Stream Deck key models; encoder actions require Stream Deck + |
| UI languages | English / 한국어 / 简体中文 / 繁體中文 / 日本語 / Español / Français / Deutsch |

## Features

- Open YouTube Music and control playback, track navigation, ratings, volume, mute, Repeat and Shuffle from Stream Deck and the Chrome popup when the player provides those controls.
- Show album artwork on individual keys or across linked keys, with optional action icons. The Now Playing key can also show the song title and artist.
- Use the Stream Deck + Volume Dial for volume and mute. The Current Track Dial handles track navigation and playback. Its touch strip can show the song name, the playback icon with the song name, or album artwork.
- Keep the last confirmed song and control state visible after Chrome closes or the PC restarts.
- Pair the two components with a six-digit PIN over a configurable local port.

See [controls and display settings](docs/installation.en.md#controls-and-display) for details.

## Product images

![Music Deck Bridge 1.3.0 with a Stream Deck profile and sample YouTube Music playback](store-assets/drafts/v1.3.0/elgato-gallery-01-overview-1920x960.png)

Chrome popup previews with sample playback. [English](store-assets/drafts/v1.3.0/chrome-screenshot-en-1280x800.png) · [한국어](store-assets/drafts/v1.3.0/chrome-screenshot-ko-1280x800.png)

## Development

Install Node.js 24, then run:

```sh
npm ci --ignore-scripts
npm run check
npm test
```

`npm run build:plugin` needs only Node.js and npm. Packaging uses Python 3.10+ (`python3`, `python`, or Windows `py`). See [development and release checks](docs/development.md) for source builds, tests and packaging. The [documentation index](docs/README.md) separates guides from release and verification records.

```text
streamdeck/        Plugin source, bundle/resources and icon generator
chrome-extension/ Chrome Manifest V3 extension and UI locale catalogs
tests/            Node.js regression tests and Python packaging tests
scripts/          Validation and packaging tools
docs/             Architecture, installation and development guides
store-assets/     Store submission assets and checklists
```

## Privacy, security and license

Playback data travels between the extension and `127.0.0.1`; the plugin also downloads artwork from approved Google/YouTube image servers. See [privacy](PRIVACY.md), [security reporting](SECURITY.md), [third-party notices](THIRD_PARTY_NOTICES.md) and [contribution guidelines](CONTRIBUTING.md).

Project code and generated project icons are licensed under [Apache-2.0](LICENSE). See the [brand guide](docs/branding.md) for artwork and reproduction details. Bundled third-party code retains its own license.

This is an independent, unofficial project, unaffiliated with Google, YouTube, Elgato or Corsair. Their names identify compatible products and remain the property of their respective owners.
