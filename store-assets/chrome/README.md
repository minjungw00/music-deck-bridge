# Chrome Web Store submission assets

The [1.3.0 submission index](../drafts/v1.3.0/README.md) documents that version’s release ZIP, localized descriptions and screenshots. Follow the [shared submission workflow](../README.md#submission-workflow) and [permission guidance](../listing.en.md#permission-explanations).

## Upload files

Replace version-specific examples with assets matching the package you intend to submit.

| Field | File | Size |
| --- | --- | --- |
| Store icon | [Project icon](listing/icon-128.png) | 128 × 128 |
| Screenshots | [1.3.0 gallery and localized popup images](../drafts/v1.3.0/README.md) | 1280 × 800 |
| Small promotional tile | [Project promo](listing/promo-small-440x280.png) | 440 × 280 |
| Optional marquee | [Project marquee](cross-store/from-elgato-thumbnail-marquee-1400x560.png) | 1400 × 560 |

The store accepts one to five screenshots at 1280 × 800 or 640 × 400. Screenshots can be localized. The 1.3.0 index identifies the sample-data images and provides the matching Chrome ZIP. [Chrome Web Store image requirements](https://developer.chrome.com/docs/webstore/images)

## Regenerate exports

Install repository dependencies and Playwright Chromium, then run from the repository root:

```sh
node scripts/render-chrome-store.mjs
node scripts/render-elgato-store.mjs --for chrome
```

The first command writes the brand icon, promotional tile and historical popup exports in `chrome/listing/`. The second writes earlier Marketplace adaptations in `chrome/cross-store/`. Source popup previews in `screenshots/` use the 1.1.1 UI. The [media record](../../docs/verification/media.md) tracks their provenance and the 1.3.0 conversions.

The Chrome renderer accepts `CHROME_STORE_BROWSER` and `CHROME_STORE_FONT_DIR` for a Chromium executable and local Windows fonts. The Marketplace renderer uses `ELGATO_STORE_BROWSER` and `ELGATO_STORE_FONT_DIR`.
