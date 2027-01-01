# Store submission guide

Check [public listings and submission evidence](../docs/verification/stores.md) before preparing an update. The [1.4.1 notes](drafts/v1.4.1/README.md) are draft store copy for a version already released on GitHub. The [1.3.0 index](drafts/v1.3.0/README.md) preserves package references, descriptions and sample images for that version.

For 1.5.0-dev, review the [playlist data flows](../PRIVACY.md#playlists-in-150-dev) and capture the redesigned popup before preparing new listing assets. The earlier popup images show a different layout.

| Store | Upload files |
| --- | --- |
| Elgato Marketplace | [Upload guide](elgato/README.md#upload-files), including the icon, thumbnail and gallery |
| Chrome Web Store | [Upload guide](chrome/README.md#upload-files), including the icon, screenshots and promotional tile |
| Permission and privacy fields | [English](listing.en.md) · [한국어](listing.ko.md) · [Privacy policy](https://github.com/minjungw00/music-deck-bridge/blob/main/PRIVACY.md) |

The [store record](../docs/verification/stores.md#submitted-description-history) indexes the verbatim submitted descriptions. The [1.2.0 drafts](drafts/v1.2.0/README.md) are versioned reference material.

## Submission workflow

1. Match the package, listing claims, permissions and media to the same version. Check the current Console fields and media requirements.
2. Retain the uploaded package hash, selected media, exact submitted copy, version identifier and review requests in the [store record](../docs/verification/stores.md).
3. Record submission, approval, public availability and installation results separately. Verify the Maker Console processed build on Windows and retain its identity and results in the [DRM record](../docs/verification/marketplace-drm.md).

Use sample listening details and keep real PINs and account information out of captures. Preserve screenshot proportions and UI pixels. Label sample-data renderings and profile approximations. See the [media verification record](../docs/verification/media.md) for sources and [branding](../docs/branding.md) for artwork reproduction.

## Local rendering preview

Run from the repository root with an image you have permission to use:

```sh
npm run preview:render -- --cover /path/to/album-cover.jpg
```

Open `dist/previews/prelude-bwv846/index.html` for the offline preview, or `popup-en.html` and `popup-ko.html` in the same folder for the popups. The preview uses the real popup code with sample playback and a browser approximation of Stream Deck key and dial output.
