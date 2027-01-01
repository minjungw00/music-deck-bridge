# Elgato Marketplace submission assets

The [1.3.0 submission index](../drafts/v1.3.0/README.md) documents that version’s Stream Deck installer, English description, What's new copy and gallery. Follow the [shared submission workflow](../README.md#submission-workflow) and [Windows DRM verification](../../docs/verification/marketplace-drm.md).

## Upload files

Replace version-specific examples with assets matching the package you intend to submit.

| Field | File | Size |
| --- | --- | --- |
| App icon | [Project icon](listing/app-icon-288.png) | 288 × 288 |
| Thumbnail | [Project thumbnail](listing/thumbnail-1920x960.png) | 1920 × 960 |
| Gallery | [1.3.0 gallery](../drafts/v1.3.0/README.md#스토어별-소개-이미지) | 1920 × 960 |

Marketplace accepts PNG for the icon, thumbnail and still gallery images. Use English text and three to ten gallery items. The English description field takes 250–1,500 characters. [Elgato product guidelines](https://docs.elgato.com/guidelines/products/)

## Regenerate exports

Install repository dependencies and Playwright Chromium, then run from the repository root:

```sh
node scripts/render-elgato-store.mjs
node scripts/render-chrome-store.mjs --for elgato
```

The first command writes the brand artwork and historical gallery in `elgato/listing/` and updates the shared README thumbnail. The second writes earlier Chrome adaptations in `elgato/cross-store/`. The [media record](../../docs/verification/media.md) identifies their sources and the separately prepared 1.3.0 gallery.

The Marketplace renderer accepts `ELGATO_STORE_BROWSER` and `ELGATO_STORE_FONT_DIR` for a Chromium executable and local Windows fonts. The Chrome renderer uses `CHROME_STORE_BROWSER` and `CHROME_STORE_FONT_DIR`.
