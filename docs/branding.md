# Music Deck Bridge branding

The official project name is **Music Deck Bridge**. Use its magenta play-disc identity for the Stream Deck plugin and both browser packages. Store submissions should use these same generated assets.

The main mark combines a large magenta disc, rounded white play triangle, paired left/right sound waves and a dark rounded square. Shapes are defined in the project renderer. See the [versioned branding history](verification/releases.md#earlier-history) for earlier designs and their provenance.

![Magenta play-disc brand](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/plugin/icon.png)

## Palette and small sizes

The renderer uses these colors. Large exports interpolate the disc gradient and subtly light the dark background; downsampled edges use antialiasing.

| Role | Color |
| --- | --- |
| Primary Magenta — flat 16px/48px disc | `#F72575` |
| Highlight Magenta — large disc, top stop | `#FF38D1` |
| Vivid Magenta — large disc, middle stop | `#FF007D` |
| Deep Magenta — large disc, bottom stop | `#D000A4` |
| Dark Background — flat small exports | `#151923` |
| White — play triangle and sound waves | `#FFFFFF` |

The colored icon has a dark rounded square with transparent outer corners. The category variant is a white disc with transparent triangle and wave cutouts for use on Stream Deck's dark interface. It contains no colored background.

Use the committed size-specific PNGs. The minimum colored size is **16×16**; the minimum monochrome category size is **28×28**. At those sizes the play triangle must remain visible. The 16px icon simplifies the sound waves to one pair; other sizes retain two pairs. Colored 16px/48px exports use flat fills for clarity. Inspect both native size and enlarged pixels when changing geometry; automated pixel checks support this review but do not replace checking the installed UI.

| Destination | Path | Dimensions |
| --- | --- | --- |
| Stream Deck representative icon | `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/plugin/icon.png`, `icon@2x.png` | 256×256, 512×512 |
| Stream Deck category | `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/plugin/category.png`, `category@2x.png` | 28×28, 56×56 |
| Browser extension and toolbar icons | `chrome-extension/icons/16.png`, `48.png`, `128.png` | 16×16, 48×48, 128×128 |
| Chrome Web Store listing icon | `store-assets/chrome/listing/icon-128.png` | 128×128, 96px artwork area and transparent 16px border |
| Marketplace app icon | `store-assets/elgato/app-icon.png`, identical upload copy `store-assets/elgato/listing/app-icon-288.png` | 288×288 |

The 288px Marketplace export uses the same renderer; its size follows the [Marketplace product guidelines](https://docs.elgato.com/guidelines/products/).

### Store exports

The Chrome listing icon is a separate size-normalized export of the same main mark. The [Chrome media renderer](../scripts/render-chrome-store.mjs) prepares it alongside the promotional tile and earlier popup exports. [Chrome upload guide](../store-assets/chrome/README.md#upload-files)

The [Marketplace media renderer](../scripts/render-elgato-store.mjs) copies the 288px app icon and reproduces the 1920×960 thumbnail and earlier gallery. The [Marketplace upload guide](../store-assets/elgato/README.md#upload-files) links to the 1.3.0 gallery.

## Action icons

The [Stream Deck manifest](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/manifest.json) defines 15 key actions and three dials in 1.5.0-dev. Device keys use an edge-to-edge dark square with a magenta badge and white glyph. The brand and store icons keep their rounded corners. The Current Track Dial shares Play / Pause artwork and the Playlist Dial shares Play Playlist artwork.

| Action | Key preview |
| --- | --- |
| Now Playing | ![Now Playing](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/nowplaying/key.png) |
| Play / Pause | ![Play / Pause](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/toggle/key.png) |
| Previous | ![Previous](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/prev/key.png) |
| Next | ![Next](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/next/key.png) |
| Mute | ![Mute](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/mute/key.png) |
| Volume Up | ![Volume Up](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/volumeup/key.png) |
| Volume Down | ![Volume Down](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/volumedown/key.png) |
| Volume Dial | ![Volume Dial](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/volume/key.png) |
| Current Track Dial | ![Current Track Dial](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/toggle/key.png) |

| Repeat and Shuffle | Add to Playlist | Remove from Playlist | Play Playlist and Playlist Dial |
| --- | --- | --- | --- |
| ![Repeat all](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/repeat/all.png) ![Shuffle on](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/shuffle/on.png) | ![Add](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/playlist/key.png) | ![Remove](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/playlistremove/key.png) | ![Play list](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/playlistplay/key.png) |

Repeat and Shuffle have separate unavailable states. Playlist feedback changes the symbol while keeping the badge color. See [playlist indicators](troubleshooting.md#playlist-key) for the distinction between a confirmed save, a removable entry and an uncertain result.

Each family has a 72px key and 144px @2x key. The 20px/40px action-list badges use white with transparent symbol cutouts so they remain monochrome on Stream Deck's dark UI. All action exports use 4× supersampling before downsampling. Stream Deck key PNGs have opaque corners. Monochrome action-list badges retain transparent corners.

The extension popup uses its own inline SVG controls on a dark background. Ratings and settings share a dark blue surface (`#252C3C`). Play / Pause and Connect use the circular mark's gradient. The open playlist button and playlist confirmations use a tinted version with a gradient border. The expanded settings border, focused PIN and port fields, volume slider, selected media icons and keyboard focus use the mark's central magenta (`#FF007D`). The property inspector uses the host's neutral SDPI style.

### Playback, rating and volume states

Volume Up / Down temporarily replace their white symbol with a centered reported number after successful input and a fresh player snapshot. Each key has independent **Show volume number on press** (default on), **Show percent sign** (default off) and **Display duration** settings (0–3 seconds in 0.1-second steps, default 2). Zero keeps the icon. The magenta disc and dark surface remain the same generated pixels, using `imgs/actions/volume/level@2x.png` as the embedded SVG background. The number follows the observed volume until the configured interval ends, then the original symbol returns. Repeated confirmed inputs renew that interval. Failed inputs and changes to the selected player do not predict a new volume.

The Play / Pause key has separate artwork for its next operation: Play when paused, Pause while playing. It follows the selected player's confirmed state, including changes made in Music, and updates every visible instance of the key. A key press alone does not flip the image. With no selected player it shows Play. Play/Pause, Like, Dislike and Open keys have no default text titles. The action-list icon uses Play.

| Paused: Play | Playing: Pause |
| --- | --- |
| ![Play](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/toggle/key.png) | ![Pause](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/toggle/pause.png) |

Open uses a window-and-arrow glyph. Like and Dislike use outlined thumbs before selection and filled thumbs after the selected player's rating is confirmed. Both use 72px/144px variants and the shared magenta surface.

| Open | Like | Liked | Dislike | Disliked |
| --- | --- | --- | --- | --- |
| ![Open](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/open/key.png) | ![Like](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/like/key.png) | ![Liked](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/like/selected.png) | ![Dislike](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/dislike/key.png) | ![Disliked](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/actions/dislike/selected.png) |

The [root README thumbnail](../store-assets/elgato/listing/thumbnail-1920x960.png) shares the generated Marketplace design, using the main mark and five action icons. See its [provenance and regeneration guide](assets/README.md). It is promotional artwork rather than a product screenshot.

## Reproduction and validation

From the repository root, with Python 3.10+ and the optional renderer installed:

```sh
python -m pip install Pillow==12.0.0
python streamdeck/generate_assets.py
git diff --exit-code -- chrome-extension/icons streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs
```

Use `python3` on systems without a `python` alias. To review regeneration without overwriting tracked PNGs, pass `--output-root /path/to/temporary-output`. The generator defines every shape in a 512-unit coordinate system. Brand shapes are rendered at 4× resolution and downsampled using Lanczos, including the 512px export. The generator takes no external artwork, logo, font or source-image inputs. The pinned Pillow version reproduces the committed PNGs.

Run the normal [development checks](development.md#local-checks):

| Check | Coverage |
| --- | --- |
| `tests/brand-assets.test.mjs` | Brand/store PNG dimensions, RGBA, transparent corners, palette, small play triangles and manifest references; 44 base action PNGs, square device-key surfaces, monochrome cutouts and playback/rating variants at both key sizes |
| `tests/rendering/volume_key_qt.py` (optional PySide6-Essentials) | Numeric key SVG centering, 0–100 bounds with/without `%` and preservation of the shared badge at 72px/144px; accepts local `--font` files and saves sample renders with `--output-dir` |
| Python packaging tests | Chrome ZIP and Stream Deck staging preserve the PNG bytes, including pause and selected-rating images |

The brand asset tests use only the Node standard library. The generator produces store and key assets and the numeric-volume badge background. Pillow is needed only for regeneration.

## License and attribution

The project's generator and generated icons are distributed under the repository's [Apache-2.0 license](../LICENSE). Keep applicable [NOTICE](../NOTICE) and [third-party notices](../THIRD_PARTY_NOTICES.md) with redistributions. Bundled third-party code retains its own licenses. This artwork statement does not extend to external album artwork, earlier unverified images or third-party trademarks.

Music Deck Bridge is independent and unofficial. It is not affiliated with or endorsed by Google, YouTube, Elgato or Corsair. Those names identify compatible products and remain their owners' trademarks. These project graphics do not represent store approval. Marketplace and Chrome Web Store install URLs belong in the installation guides only after the respective products are approved and publicly available.
