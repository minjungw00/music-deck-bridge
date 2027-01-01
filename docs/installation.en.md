# Installation

[한국어](installation.ko.md) · [Troubleshooting](troubleshooting.md)

The **toolbar popup** works with the extension alone. For **Stream Deck**, install the plugin and extension on the same Windows PC, then [pair them](#pairing). Prebuilt packages need no separate build tools.

Choose [official stores](#method-1-official-stores) for managed updates or [GitHub Releases](#method-2-github-releases) for 1.4.1 multi-browser pairing and signed Firefox support. [Playlist controls](#playlists) require **1.5.0-dev** from Actions or source. [Compare versions](release-readiness.md).

- [Requirements](#requirements)
- [Method 1: Official stores](#method-1-official-stores)
- [Method 2: GitHub Releases](#method-2-github-releases)
- [Method 3: GitHub Actions](#method-3-github-actions)
- [Method 4: Build from source](#method-4-build-from-source)
- [Pairing](#pairing)
- [Controls and display](#controls-and-display)
- [Playlists in 1.5.0-dev](#playlists)
- [Updating](#updating)
- [Switching installation methods](#switching-installation-methods)
- [Uninstalling](#uninstalling)

## Requirements

| Component | Required |
| --- | --- |
| Windows | 10 / 11 |
| Google Chrome | 116+ |
| Other browsers | Edge, Brave, Vivaldi or Opera with the Chromium ZIP, or Firefox 142+ with a signed XPI |
| Stream Deck software | 7.1+; includes the plugin's Node.js 24 runtime |
| Device | Key actions target Stream Deck key models; dials require Stream Deck + |

<a id="method-4-official-stores"></a>

## Method 1: Official stores

Recommended for general users. Install both components from their official store listings:

| Component | Distribution | Installation |
| --- | --- | --- |
| Stream Deck plugin | [Elgato Marketplace](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) | Open the listing and follow the installation flow in Stream Deck |
| Chrome extension | [Chrome Web Store](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca) | Open the listing, select **Add to Chrome** and confirm installation |

Complete [pairing](#pairing). Use one plugin and one active extension profile per browser. If you already use an unpacked copy, follow [Switching installation methods](#switching-installation-methods).

<a id="method-1-github-releases"></a>

## Method 2: GitHub Releases

Download the packages from the [same stable release](https://github.com/minjungw00/music-deck-bridge/releases/latest) and [verify their hashes](#verify-downloaded-files). Skip the generated **Source code** archives.

1. For Stream Deck, double-click `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` and confirm installation. Check for **Music Deck Bridge** in the action list.
2. Install the extension for your browser.
   - **Chrome, Edge, Brave, Vivaldi or Opera** — Extract `music-deck-bridge-chrome-<version>.zip` into a permanent folder such as `%LOCALAPPDATA%\MusicDeckBridge\chrome-extension`. In the browser’s extensions manager (e.g. `chrome://extensions` or `edge://extensions`), enable **Developer mode**, choose **Load unpacked** and select the folder directly containing `manifest.json`. Keep the folder in place.
   - **Firefox 142+** — In `about:addons`, use the gear menu’s **Install Add-on From File** and select the signed `music-deck-bridge-firefox-<version>.xpi`. Grant ongoing access to YouTube Music.
3. Open YouTube Music and test the popup. For Stream Deck, complete [pairing](#pairing).

<a id="method-2-github-actions"></a>

## Method 3: GitHub Actions

Development builds may be unstable. Downloads require GitHub sign-in and can expire.

1. Choose a successful [CI run](https://github.com/minjungw00/music-deck-bridge/actions/workflows/ci.yml) for `main` with both Windows and Ubuntu jobs passing. Download `music-deck-bridge-dev-windows-<commit-sha>` from **Artifacts**.
2. Extract the outer archive. Check that `BUILD-INFO.json` lists `refs/heads/main` and the intended commit. Keep it for bug reports and [verify the checksums](#verify-downloaded-files).
3. Use the plugin and extension from this run. For Chromium, follow the [release steps](#method-2-github-releases) with the **inner Chrome ZIP**. For Firefox, the included ZIP is **unsigned**. Use a separate test profile and [load it temporarily](development.md#browser-development-builds). Restarting Firefox ends the temporary installation.
4. [Pair](#pairing) and test playback. Updates are manual. Different commits can share the same version. For a same-version plugin use [backed-up file replacement](#replacing-plugin-files). Replace all unpacked extension files in place and reload.

<a id="method-3-build-from-source"></a>

## Method 4: Build from source

For developers and contributors. Install Git, **Node.js 24 and npm**, then run:

```sh
git clone https://github.com/minjungw00/music-deck-bridge.git
cd music-deck-bridge
npm ci --ignore-scripts
npm run build:player
npm run build:plugin
```

These commands generate the player scripts and the standalone `bin/plugin.js` bundle with the SDK. The manual Chromium and plugin steps below require no Python. For Firefox, [build the package](#create-packages-from-source) and load it temporarily.

1. Quit Stream Deck using its system tray menu; closing its window may leave it running. Back up an existing plugin folder outside the Plugins directory before replacing it.
2. Copy the entire `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin` folder into `%APPDATA%\Elgato\StreamDeck\Plugins`. Paste this path into File Explorer; `%APPDATA%` is your roaming application data folder. The installed manifest must be at:

   ```text
   %APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin\manifest.json
   ```

3. Copy the repository's `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md` and `PRIVACY.md` into the installed plugin folder, then restart Stream Deck.
4. For Chromium, open the extensions manager, enable **Developer mode**, select **Load unpacked**, and choose the repository's `chrome-extension/` folder containing `manifest.json`.
5. Complete [Pairing](#pairing).

### Create packages from source

To create installable packages yourself, also install **Python 3.10+** (`python3`, `python`, or Windows `py`) and run:

```sh
npm run build:streamdeck
npm run build:chrome
npm run build:firefox
```

The packages go to `dist/`. Use the unsigned Firefox ZIP only for [temporary loading](development.md#browser-development-builds). Stream Deck packaging uses the lockfile-pinned Elgato CLI installed by `npm ci`. See [development](development.md) for testing, debugging and release checks.


## Pairing

1. Add a Music Deck Bridge key or dial to your profile. In its settings, select **Generate PIN**.
2. Open the extension in the browser you use for Music. Expand **Stream Deck connection settings**, match any custom port, enter the six-digit PIN and select **Connect**. Each PIN works once within ten minutes.
3. Play a song on [YouTube Music](https://music.youtube.com/). Check the registered browser and connection status, then try Play/Pause and Mute on the Deck. If only the popup works, check [pairing and site access](troubleshooting.md#connection-and-pairing--연결과-pin).

### Multiple browsers

With both components on 1.4.1 or later, pairing detects the browser. Use a separate PIN for each browser. **Specify browser** lets you replace an existing registration and its saved track. Use it only for the intended browser.

**Control browser** in any action changes the target for all keys and dials and survives restarts. Adding another browser, opening **Setup guide** or closing the target leaves the selection unchanged. Unpairing the target selects the first remaining pairing.

### Toolbar popup

Each popup controls its own browser, even when the Deck targets another browser or is disconnected. **Open YouTube Music** focuses the selected player or opens a Music tab. An installed Music app takes priority over a regular tab. Grant the extension access to the site. In Firefox, allow access to **music.youtube.com** at all times.

In **1.5.0-dev**, hover over the speaker or focus it with Tab to reveal the volume slider. Click the speaker to mute or unmute. Drag the slider or use the arrow keys to adjust volume. The percentage briefly replaces the speaker. On devices without hover the slider stays visible.

### Version compatibility

Connection status shows both application versions. With 1.4.1 or later, the popup shows protocol details only for legacy or incompatible connections. Use **Copy diagnostics** to check the negotiated version on a working connection. Different application versions can communicate when their protocols are compatible. If an incompatibility message appears, update the component named in the message. Compatible replacement reuses the existing credentials; protocol mismatch does not require a new PIN. See the [compatibility policy](protocol.md).

### Custom port

The default port is `17864`. Set an unused integer from `1024` to `65535` in any action's settings or the extension popup. All plugin actions share this port. A connected client follows a live port change; if disconnected or asleep, manually match both ports.

## Controls and display

These steps cover 1.4.1 and later except where marked.

<a id="playlists"></a>

### Playlists in 1.5.0-dev

Start a song in the selected browser. For Deck controls, install both development components. Under **Add to Playlist**, select **Load playlists**, then choose a destination. To sort songs into several lists, assign a separate key to each list.

- **Add only** skips known matches. If membership is unknown, one press can still save a duplicate.
- **Add and remove** checks the song and list before each edit. Pressing **+** adds the song. Pressing the check above a minus **removes it without confirmation** if the list still contains one match. If you see **?**, press once to check, then wait for a definite action.
- **Remove from Playlist** and **Play Playlist** use their own presets. Turn the **Playlist Dial** to select and press to play.
- In the **popup**, select the playlist icon beside Dislike. Scroll to see more lists. **+** adds, **✓** asks before removal and **▶** plays the list.

See [membership settings and icons](troubleshooting.md#playlist-key) for automatic checks, temporary tabs and the optional minimized window when only a Chromium app is open.

### Launch and song ratings

Add **Open YouTube Music**, **Like** and **Dislike** from the Music Deck Bridge action list.

- **Open YouTube Music** focuses the selected open player, including an installed Music app, or opens a tab in the selected browser if no player exists.
- **Now Playing**, **Play / Pause**, previous/next, mute, ratings and the Volume and Current Track dials open YouTube Music when no player exists, wait for its controls, and then perform the requested input. A playback input starts a newly opened paused player without pausing one that already resumed. **Open YouTube Music** only opens/focuses the page. Sign in and select a song if the site has no playable track to restore.
- **Like** and **Dislike** use the current song's own rating buttons. Press the same key again to remove that rating. A filled thumb reflects the site's confirmed selection, including changes made in Music. Ratings require an available signed-in player with working rating controls. Play/Pause, Like, Dislike and Open keys use icons without default titles.

Like and Dislike require an identified song and a rating control provided by YouTube Music. If the buttons are unavailable during a track change, wait for the new song to appear and try again. After startup, the restored song must match the saved song. If the restored song differs or no song was saved, select the intended song and press the key again. If the target is ambiguous, keep only the intended Music tab open and retry. Update both components if the inspector asks for target support.

The plugin can launch the selected browser from a standard Windows installation path. For a custom path or a non-default profile, start the paired profile manually.

Pending inputs expire after 45 seconds; a page without usable controls cannot complete them. Re-pairing cancels pending inputs.

Previous can restart the current song instead of choosing another track. At the beginning of a restored selection, the site itself may show no visible change. Compare the site's button and the song's position/title before treating a warning as failed delivery; see [command warnings](troubleshooting.md#command-warnings--버튼-경고).

### Dial controls and display

- **Volume Dial:** turn to adjust volume by 1–5 percentage points per tick. Push or touch its screen to toggle mute. Its icon follows the confirmed mute state.
- **Current Track Dial:** turn to skip one track per tick (up to five per event). Push or touch its screen to play/pause. Its playback icon follows the selected player.

### Now Playing key text

Press the **Now Playing** key to play or pause. Enable the song title and artist independently under **Icon**, **Album artwork**, or **Linked album artwork**. Profiles that used the previous **Track info** mode display **Album artwork** with their existing text preferences.

**Icon** uses the same Now Playing symbol as the action list. The icon keeps its size and position when you enable text. Enable **Show background** for more contrast behind the text.

Individual album artwork keeps its aspect ratio and uses black margins as needed, including with the text backdrop enabled.

Configure each key independently in its action settings:

| Setting | Options | Default |
| --- | --- | --- |
| Show song name | On / off | On for the previous default mode |
| Show artist name | On / off | On for the previous default mode |
| Artist position | Below song name / After song name | Below song name |
| Show background | Black band behind bottom-aligned text | Off |
| Text display | Truncate / Scroll left | Truncate |

### Current Track Dial artwork

Under **Touch strip display**, choose **Song name**, **Icon + song name** (default), or **Album artwork**. Song name gives the title more room by hiding the playback icon. Both text modes display **YouTube Music** above the song name. Artwork mode offers these settings per dial:

| Setting | Options | Default |
| --- | --- | --- |
| Artwork fit | Fit height / Fit width | Fit height |
| Show song name | Title overlay at the bottom | Off |
| Show artist name | Artist beside or below the title | Off |
| Artist position | Below song name / After song name | After song name |
| Show background | Black band behind the text | Off |
| Text display | Truncate / Scroll left | Truncate |

Both fit modes preserve the original proportions and crop content outside the screen. Enable **Show song name** to use the text options, and **Show artist name** to select artist placement. Unavailable/loading artwork falls back to the playback icon.

In **Song name** and **Icon + song name** modes, **Text display** offers **Truncate** (default) and **Scroll left**.

### Key artwork and last track

1. In a key's action settings, choose **Key display → Album artwork** or **Linked album artwork**. The default is the cover alone. Enable **Show small icon** and choose a position in the 3×3 grid, including the center.
2. For linked artwork, leave **Artwork group** empty to join neighboring linked keys, including diagonals. To join separated keys, give them the same group name on the same device and page. Select **Fit height** (default) or **Fit width** on any member to change the whole group. The source is centered and scaled on the selected axis with its proportions intact. The keys show their part of that image, preserving interior gaps, and any overflow is cropped. A single key or a key inside a multi-action uses the individual display.
3. To compensate for physical spacing, enter **Horizontal gap (%)** and **Vertical gap (%)**, then select **Apply**. Divide the space between adjacent keys by the visible key width or height on the same axis, multiply by 100, and round to the nearest whole percent. A 4 mm gap beside a 16 mm key is 25%. Each value defaults to 0. The same values apply to the whole group.
4. If your Stream Deck action has a custom title or image, reset it in Stream Deck to let the plugin control that layer again.

When the browser is closed, including after Stream Deck or Windows restarts, the plugin restores the last confirmed track, cover, volume, mute, Repeat, Shuffle and rating displays. Both Current Track Dial text modes show the last observed position and duration when available. YouTube Music chooses the starting position when playback starts in a new window. The dial updates to the current player position after reconnection. Each confirmed track replaces the previous local record. Unpairing clears the record.

A title shown in the YouTube Music player bar can replace the record before playback, including a restored selection from another device. The extension popup also shows **Last track** when the Music tab is closed. Its controls reopen YouTube Music and wait for the displayed track. If the saved song ID is uncertain, the controls stay disabled. Choose **Open YouTube Music** and select the song directly. Queue and rating controls depend on availability in the reopened player.

**Repeat** and **Shuffle** use the available player controls. In a narrow window they may briefly open the player menu. Widen the window if a control is hidden.

## Updating

Back up Stream Deck profiles before changing installations. Keep `%APPDATA%\MusicDeckBridge`: authentication (`auth.json`) and the shared port (`config.json`) are stored separately from the plugin. Ordinary updates should retain them and Stream Deck profiles. A changed extension ID requires new PIN pairing.

| Installed from | Update procedure |
| --- | --- |
| Official stores | Use Chrome Web Store updates for the extension and Elgato Marketplace updates for the plugin. |
| GitHub Releases | Download both matching packages. For a newer plugin version, install its package over the existing plugin as below; update the unpacked folder in place or install the newer signed Firefox XPI in the same profile. |
| GitHub Actions | Select another successful `main` run and record its SHA. Use package installation for a newer plugin version; same-version development rebuilds may need the recovery/replacement procedure below. No automatic updates. |
| Source | Pull the chosen revision, run `npm ci --ignore-scripts`, `npm run build:player` and `npm run build:plugin`, quit Stream Deck, replace the installed plugin folder including notices, then restart. |
| Chrome Web Store + GitHub Release plugin | Chrome uses store updates; update the plugin from GitHub Releases or follow the switching procedure to use Elgato Marketplace. |

For an unpacked Chromium extension, replace the contents of its existing permanent folder with the new extracted files (or update the same source checkout), preserving the **absolute folder path**. Click **Reload** in the browser’s extensions manager and refresh YouTube Music if needed. Do not load every new version as another extension.

<a id="package-updates"></a>

### Install a newer plugin package

1. Back up the installed plugin folder and `%APPDATA%\MusicDeckBridge` privately, alongside the profile backup. [Verify the downloaded checksums](#verify-downloaded-files).
2. Leave the existing plugin installed and double-click the newer `.streamDeckPlugin` package. Complete the installation in Stream Deck. Developer mode and a manual plugin stop are not routine requirements.
3. Check that the installed plugin version changed to the intended version, then verify the existing pairing, shared port, actions and profiles. Update the extension in the same profile. Do not reset pairing to perform an ordinary update.

If Stream Deck rejects the package, record the error, installed version and host logs before using recovery below. Same-version or older packages may be reported as already installed; use backed-up replacement for intentional development rebuilds/downgrades.

<a id="replacing-plugin-files"></a>

### Recover a rejected install by replacing plugin files

Use this procedure after an installation rejection or for an intentional same-version development rebuild/downgrade. Ordinary updates use the procedure above.

1. Back up Stream Deck profiles and the installed plugin folder. Back up `%APPDATA%\MusicDeckBridge` privately as well. If investigating an installation error, save `%APPDATA%\Elgato\StreamDeck\logs\StreamDeck*.log` and matching JSON logs, plus the plugin's `logs` folder if present, before replacing files. Do not share PINs/tokens or unredacted personal data.
2. **Quit Stream Deck from its system tray menu**, rather than just closing its window. Close Explorer windows and terminals opened inside the plugin folder. If moving the folder still gives access denied, stop and inspect open handles/permissions before retrying; do not delete the backups.
3. Move only `%APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin` to a backup location **outside** the `Plugins` directory. Do not leave a renamed second copy inside `Plugins`.
4. Keep `%APPDATA%\MusicDeckBridge\auth.json`, `config.json`, Stream Deck profiles and the existing browser extension. This is a file replacement, not a full reset: do not unpair or remove the extension.
5. Start Stream Deck, then double-click the newly downloaded `.streamDeckPlugin`. Confirm installation and check that the installed manifest's `Version` is the intended version (`X.Y.Z.0` for release `X.Y.Z`). A completed download or restored old actions alone does not establish an update.
6. Reload the extension after updating it. Confirm pairing, matching ports, saved action settings/profiles and playback controls.

If installation fails, quit Stream Deck, move any incomplete new plugin folder out of `Plugins`, restore the backed-up plugin folder to its original path and restart. If needed, restore the matching Chromium files in the same extension folder and reload. Keep authentication/configuration and profiles. Record the actual installed version and inspect the host installation log; do not repeatedly reinstall or reset pairing to diagnose `Failed to fetch`.

If the extension reports `Failed to fetch`, follow [Troubleshooting](troubleshooting.md). Check that Stream Deck is running, verify the installed plugin version and match the ports before changing pairing.

### Verify downloaded files

Actions builds and Releases include `SHA256SUMS.txt`. Download it alongside the release packages, or extract it from the Actions artifact. In PowerShell opened in the package folder, run:

```powershell
Get-ChildItem -Path .\* -File -Include *.streamDeckPlugin, music-deck-bridge-*.zip, music-deck-bridge-*.xpi, BUILD-INFO.json |
    Get-FileHash -Algorithm SHA256
```

Compare each hash with the line for that filename in `SHA256SUMS.txt` (uppercase/lowercase does not matter). If a hash differs, download the files again from the same release/run before installing.

## Switching installation methods

All plugin builds use UUID `io.github.minjungw00.musicdeckbridge`; use one installed version. Unpacked and store Chrome extensions can have different IDs. Keep one active extension profile per browser to avoid pairing conflicts.

| Switch | Procedure |
| --- | --- |
| Actions → Releases | Install the stable package as a normal update if its plugin version is newer; otherwise use backed-up replacement. For Chromium, replace the unpacked files in place and reload. For Firefox, use the signed release XPI. |
| Releases → Actions | Replace both components with a matching `main` build; updates become manual and stability is not guaranteed. |
| GitHub → Elgato Marketplace | Back up profiles and plugin files, quit Stream Deck and move the existing plugin folder outside `Plugins` using [file replacement](#replacing-plugin-files). Restart and install the Marketplace plugin; verify existing actions and settings. |
| Unpacked Chrome → Chrome Web Store | While Stream Deck and the old extension are connected, choose **Unpair** and confirm success, then remove the old extension. Install the approved store extension and pair with a new PIN. |
| Source → Distributed packages | Stop using the development plugin/extension, replace the plugin with the chosen package, and update the same unpacked folder or unpair/remove the development extension before loading another installation. |

If the old extension is unavailable, remove/disable it before pairing the replacement. Re-pairing revokes the previous credential for the same browser. Leave `%APPDATA%\MusicDeckBridge` and Stream Deck profiles in place during a normal switch; reset only when intended. Recheck the shared port and all existing actions after changing sources.

## Uninstalling

While Stream Deck is running and both ports match, choose **Unpair** in the extension popup. It revokes that browser’s token and closes its pending commands. If revocation fails, the token is retained for retry; resolve the connection and retry before removal. The port setting remains.

Quit Stream Deck from the tray, then remove `io.github.minjungw00.musicdeckbridge.sdPlugin` from `%APPDATA%\Elgato\StreamDeck\Plugins`. Restart Stream Deck. Remove the extension separately in the browser’s extensions manager; its extracted folder can then be deleted.

For a **full reset**, also delete `%APPDATA%\MusicDeckBridge\auth.json`, `config.json`, `last-track.json` and any `last-track-<browser>.json` files while Stream Deck is stopped. Stream Deck action settings/profiles are managed separately; see [privacy](../PRIVACY.md) for retention details.
