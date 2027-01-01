# Music Deck Bridge

![Music Deck Bridge — Control YouTube Music with your Stream Deck](store-assets/elgato/listing/thumbnail-1920x960.png)

Control YouTube Music from Elgato Stream Deck using a browser extension.

[한국어 설치 안내](docs/installation.ko.md) · [Installation](docs/installation.en.md) · [Troubleshooting](docs/troubleshooting.md)

Use the browser popup on its own, or pair it with the Stream Deck plugin on the same Windows PC. Each popup controls its own browser. In builds with multiple browser support, **Control browser** switches all keys and dials together.

## Installation

| Method | Features and requirements | Instructions |
| --- | --- | --- |
| Official stores | Install the [Stream Deck plugin](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) and [Chrome extension](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca) for managed updates. | [English](docs/installation.en.md#method-1-official-stores) / [한국어](docs/installation.ko.md#method-1-official-stores) |
| [GitHub Releases · 1.4.1](https://github.com/minjungw00/music-deck-bridge/releases/tag/v1.4.1) | Stable packages with automatic browser detection, separate browser pairings, centered player support and a signed Firefox extension. | [English](docs/installation.en.md#method-2-github-releases) / [한국어](docs/installation.ko.md#method-2-github-releases) |
| GitHub Actions · **1.5.0-dev** | Test the redesigned popup, playlist keys and dial. Download with a GitHub account. | [English](docs/installation.en.md#method-3-github-actions) / [한국어](docs/installation.ko.md#method-3-github-actions) |
| Build from source | Use Node.js 24 and npm. Packaging also requires Python 3.10+. | [English](docs/installation.en.md#method-4-build-from-source) / [한국어](docs/installation.ko.md#method-4-build-from-source) |

Only source builds require development tools. Check [release readiness](docs/release-readiness.md) for the versions in each store and the [changelog](CHANGELOG.md) for version-specific features.

## Requirements

| Component | Supported target |
| --- | --- |
| OS | Windows 10 / 11 |
| Browser | Chrome 116+, Edge, Brave, Vivaldi or Opera with the Chromium package, or Firefox 142+ with a signed XPI |
| Stream Deck software | 7.1+ (provides Node.js 24) |
| Device | Key actions target Stream Deck key models; encoder actions require Stream Deck + |
| UI languages | English / 한국어 / 简体中文 / 繁體中文 / 日本語 / Español / Français / Deutsch |

## Features

- Open YouTube Music and control playback, track navigation, ratings, volume, mute, Repeat and Shuffle from Stream Deck and the browser popup when the player provides those controls.
- Show album artwork on individual keys or across linked keys, with optional action icons. The Now Playing key can also show the song title and artist.
- Use the Stream Deck + Volume Dial for volume and mute. The Current Track Dial handles track navigation and playback. Its touch strip can show the song name, the playback icon with the song name, or album artwork.
- Keep the last confirmed song and control state visible after the browser closes or the PC restarts.
- Pair the two components with a six-digit PIN over a configurable local port.

**1.5.0-dev** also supports saving or removing the current track, playing a preset list and turning the Playlist Dial to select before pressing to play. [Playlist setup](docs/installation.en.md#playlists) · [재생목록 설정](docs/installation.ko.md#playlists)

See [controls and display settings](docs/installation.en.md#controls-and-display) for details.

## Product images from 1.3.0

![Music Deck Bridge 1.3.0 with a Stream Deck profile and sample YouTube Music playback](store-assets/drafts/v1.3.0/elgato-gallery-01-overview-1920x960.png)

Chrome popup previews with sample playback. [English](store-assets/drafts/v1.3.0/chrome-screenshot-en-1280x800.png) · [한국어](store-assets/drafts/v1.3.0/chrome-screenshot-ko-1280x800.png)

## Development

With Node.js 24 installed, run the local checks from the repository root.

```sh
npm ci --ignore-scripts
npm run check
npm test
```

`npm run build:plugin` needs only Node.js and npm. Packaging uses Python 3.10+ (`python3`, `python`, or Windows `py`). See [development and release checks](docs/development.md) for source builds, tests and packaging. The [documentation index](docs/README.md) separates guides from release and verification records.

```text
streamdeck/        Plugin source, bundle/resources and icon generator
chrome-extension/ Shared Chromium and Firefox sources and UI locale catalogs
tests/            Node.js, browser and Python packaging tests
scripts/          Validation and packaging tools
docs/             Architecture, installation and development guides
store-assets/     Store submission assets and checklists
```

## Privacy, security and license

Playback data travels between the extension and `127.0.0.1`; the plugin also downloads artwork from approved Google/YouTube image servers. See [privacy](PRIVACY.md), [security reporting](SECURITY.md), [third-party notices](THIRD_PARTY_NOTICES.md) and [contribution guidelines](CONTRIBUTING.md).

Project code and generated project icons are licensed under [Apache-2.0](LICENSE). See the [brand guide](docs/branding.md) for artwork and reproduction details. Bundled third-party code retains its own license.

This is an independent, unofficial project, unaffiliated with Google, YouTube, Elgato or Corsair. Their names identify compatible products and remain the property of their respective owners.
