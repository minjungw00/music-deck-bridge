# Installation

[한국어](installation.ko.md) · [Troubleshooting](troubleshooting.md)

For Stream Deck control, install **both** the Stream Deck plugin and an extension for your browser. For normal use, choose [Method 1: Official stores](#method-1-official-stores), then complete [PIN pairing](#pairing). Store installation needs no separate Node.js, npm or Python.

The plugin runs the local bridge. The extension controls YouTube Music in a supported browser tab or the app installed through Chrome (PWA). Releases, Actions and source builds are alternative installation methods.

- [Requirements](#requirements)
- [Method 1: Official stores](#method-1-official-stores)
- [Method 2: GitHub Releases](#method-2-github-releases)
- [Method 3: GitHub Actions](#method-3-github-actions)
- [Method 4: Build from source](#method-4-build-from-source)
- [Pairing](#pairing)
- [Controls and display](#controls-and-display)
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
| Device | Key actions target Stream Deck key models; Volume/Current Track dials require Stream Deck + |

<a id="method-4-official-stores"></a>

## Method 1: Official stores

Recommended for general users. Install both components from their official store listings:

| Component | Distribution | Installation |
| --- | --- | --- |
| Stream Deck plugin | [Elgato Marketplace](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) | Open the listing and follow the installation flow in Stream Deck |
| Chrome extension | [Chrome Web Store](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca) | Open the listing, select **Add to Chrome** and confirm installation |

In Stream Deck’s **Setup guide**, choose Chrome, Edge, Brave, Vivaldi or Opera and click **Chrome Web Store** to open the listing in that browser. For custom installation paths, open the link above yourself. Firefox uses a signed XPI file.

Then complete [Pairing](#pairing). Keep one plugin and one active extension profile per browser. If replacing an unpacked extension, follow [Switching installation methods](#switching-installation-methods): unpair the connected old extension, remove it, install the store extension and pair with a new PIN.
<a id="method-1-github-releases"></a>

## Method 2: GitHub Releases

Use the [latest stable release](https://github.com/minjungw00/music-deck-bridge/releases/latest). No build tools are required:

**Firefox 142+** uses the signed `music-deck-bridge-firefox-1.4.1.xpi`. In `about:addons`, choose **Install Add-on From File** from the gear menu and open the XPI. Allow ongoing access to YouTube Music and complete [pairing](#pairing). Install the plugin below for Stream Deck control.

**Chrome, Edge, Brave, Vivaldi and Opera** use the same Chrome ZIP. For step 4, open the extensions page in your browser.

1. Open the most recent stable release, avoiding entries marked **Pre-release**, and download both assets from that same release:
   - `io.github.minjungw00.musicdeckbridge.streamDeckPlugin`
   - `music-deck-bridge-chrome-<version>.zip`
2. Double-click the `.streamDeckPlugin` and confirm installation in Stream Deck. Check that **Music Deck Bridge** appears in its action list.
3. Extract the Chrome ZIP into a permanent folder, for example `%LOCALAPPDATA%\MusicDeckBridge\chrome-extension`. Keep this folder after installation. It must contain `manifest.json` directly, rather than another nested folder.
4. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose that extracted folder. Pin the extension to the toolbar if useful. This follows Chrome's [unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-an-unpacked-extension).
5. Complete [Pairing](#pairing).

Use the packaged Chrome ZIP, rather than GitHub's automatically generated **Source code** archives. Do not drag the ZIP into Chrome or install an arbitrary CRX.

<a id="method-2-github-actions"></a>

## Method 3: GitHub Actions

For testers. Development builds may be unstable and require GitHub sign-in to download. Artifacts can expire or be deleted; [GitHub retains them for 90 days by default](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts), subject to repository settings.

1. Sign in to GitHub and open [CI runs](https://github.com/minjungw00/music-deck-bridge/actions/workflows/ci.yml).
2. Select a recent **successful CI run for `main`**, with both Windows and Ubuntu jobs passed. Avoid pull request runs and builds from other branches.
3. Under **Artifacts**, download `music-deck-bridge-dev-windows-<commit-sha>`. Ubuntu artifacts test packaging and are not a supported Linux installation.
4. Extract the downloaded artifact ZIP. Inside are the `.streamDeckPlugin`, a separate `music-deck-bridge-chrome-<version>.zip`, `BUILD-INFO.json` and `SHA256SUMS.txt`. `BUILD-INFO.json` records the full commit, source ref, version, platform and run URL; confirm the ref is `refs/heads/main` and keep this file for bug reports.
5. Double-click the `.streamDeckPlugin` to install it. Extract the **inner Chrome ZIP** into a permanent folder and load that folder at `chrome://extensions` with **Developer mode → Load unpacked**. Select the folder containing `manifest.json`, not the outer artifact folder.
6. Complete [Pairing](#pairing) and check playback controls.

Development versions remain fixed at `X.Y.Z-dev` within a cycle; platform manifests retain fixed numeric values. Distinguish builds by their SHA and `BUILD-INFO.json`, not an incremented release number. See the [versioning policy](versioning.md). Install both components from the same run; development packages have no automatic updates.

If that numeric plugin version is already installed, use [backed-up file replacement](#replacing-plugin-files); repeatedly downloading an equal-version installer does not select a newer development revision. Update the existing unpacked extension folder with the complete ZIP contents and reload it, so newly added modules are included.

<a id="method-3-build-from-source"></a>

## Method 4: Build from source

For developers and contributors. Install Git, **Node.js 24 and npm**, then run:

```sh
git clone https://github.com/minjungw00/music-deck-bridge.git
cd music-deck-bridge
npm ci --ignore-scripts
npm run build:plugin
```

This creates the standalone `bin/plugin.js` bundle, including the official SDK. **Python is not needed for this build or manual folder installation.**

1. Quit Stream Deck using its system tray menu; closing its window may leave it running. Back up an existing plugin folder outside the Plugins directory before replacing it.
2. Copy the entire `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin` folder into `%APPDATA%\Elgato\StreamDeck\Plugins`. Paste this path into File Explorer; `%APPDATA%` is your roaming application data folder. The installed manifest must be at:

   ```text
   %APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin\manifest.json
   ```

3. Copy the repository's `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md` and `PRIVACY.md` into the installed plugin folder, then restart Stream Deck.
4. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the repository's `chrome-extension/` folder containing `manifest.json`.
5. Complete [Pairing](#pairing).

### Create packages from source

To create installable packages yourself, also install **Python 3.10+** (`python3`, `python`, or Windows `py`) and run:

```sh
npm run build:streamdeck
npm run build:chrome
```

The files are written to `dist/` with the same names as release packages. Stream Deck packaging uses the lockfile-pinned Elgato CLI installed by `npm ci`. See [development](development.md) for testing, debugging and release checks.


## Pairing

**1.4.1** detects the browser. Enter the PIN in that browser’s popup. After pairing, the popup hides installation and PIN controls and shows the registered browser name. See [pairing help](troubleshooting.md#connection-and-pairing--연결과-pin) to correct the name or replace a pairing.

**Multiple browsers in 1.4.1**

- If you see `site-access-required`, open a YouTube Music tab and check the extension’s site access. In Firefox, right-click the Music Deck Bridge icon and allow access to **music.youtube.com** at all times. Once the browser confirms access, the active warning clears and the recent error stays in the history. A valid pairing needs no new PIN.
- Generate a separate PIN for each browser. If the detected browser is already paired, use **Specify browser** in Stream Deck only when you intend to replace its pairing and saved track.
- Use **Control browser** in any action’s settings to switch paired browsers without a new PIN. The choice applies to every key and dial and persists across restarts. Selecting a browser under **Setup guide** shows installation and PIN instructions for a new pairing without changing the control target.
- Adding a browser or closing the selected browser leaves the target unchanged. A Deck command can start the selected browser. Each popup controls its own browser. Unpairing the selected browser selects the first remaining pairing.

1. Drag a Music Deck Bridge key or dial action onto your Stream Deck.
2. Select that action and choose **Generate PIN** in its settings.
3. Open the extension popup in the browser you want to pair, enter the six-digit PIN, then select **Connect**. The PIN expires in ten minutes and can be used once.
4. Open [YouTube Music](https://music.youtube.com/), start a track, then select **Status** in the popup.
5. Try play/pause, previous/next, mute and artwork. On Stream Deck +, try Volume and Current Track dials. Volume accepts 1–5 percentage points per tick; the Current Track Dial skips one track per tick, capped at five per event.

The extension prefers an installed Chrome YouTube Music app if both it and a regular tab are open.

Starting with extension 1.2.0, the popup controls YouTube Music with or without the Stream Deck plugin. Open a Music tab or installed Chrome app and start a track. The popup shows artwork, title/artist, Play/Pause, Previous/Next, Like/Dislike, Mute/Unmute and a 0–100 volume slider. The popup refreshes every second and keeps the dragged value while sending the latest volume adjustment.

In **1.4.2-dev**, select the speaker to mute or unmute. Select the volume percentage to show the slider in place of Like, Dislike and Playlists. Select the arrow on the right to restore those buttons and keep an open playlist in place. In Chrome, Esc also collapses the slider. In Firefox, Esc closes the popup. From the slider, press Shift+Tab and then Enter to collapse it.

**Open YouTube Music** appears below the volume row. It requires site access. It opens a Music tab or focuses the existing tab or app. Expand **Stream Deck connection settings** to pair or change the port. The plugin installation link is hidden after pairing. **Stream Deck connection status** reports only that connection. A healthy paired plugin uses the existing ordered bridge path; otherwise the popup controls the selected Music player through Chrome APIs, without an additional server or pairing token. Failed commands are not automatically retried through another route. After reconnection, normal page-state synchronization supplies the plugin with the current state.

Use **Install Stream Deck plugin** to visit its Marketplace page. With the app and plugin installed, **Open Stream Deck** uses Elgato's app link to bring its window forward. Chrome may ask you to confirm opening the app. [Elgato deep links](https://docs.elgato.com/streamdeck/sdk/guides/deep-linking/)

Artwork uses the plugin cache when connected. In standalone mode the popup displays only approved YouTube/Google image URLs; image failure leaves a placeholder and does not disable playback.

Reinstalling the Chrome extension removes its local pairing token even if the plugin still stores previous credentials. Generate a new PIN in the Stream Deck action settings and pair the reinstalled extension. If using a custom port, match it in the popup first. Updating files in the same unpacked folder and reloading avoids removing extension storage.

### Version compatibility

Connection status shows both application versions. The 1.4.1 popup shows protocol details only for legacy or incompatible connections. Use **Copy diagnostics** to check the negotiated version on a working connection. Different application versions can communicate when their protocols are compatible. If an incompatibility message appears, update the component named in the message. Compatible replacement reuses the existing credentials; protocol mismatch does not require a new PIN. See the [compatibility policy](protocol.md).

### Custom port

The default port is `17864`. Set an unused integer from `1024` to `65535` in any action's settings or the extension popup. All plugin actions share this port. A connected client follows a live port change; if disconnected or asleep, manually match both ports.

## Controls and display

This section describes 1.4.1. Check [release readiness](release-readiness.md) for the version offered by each installation method.

### Launch and song ratings

Add **Open YouTube Music**, **Like** and **Dislike** from the Music Deck Bridge action list.

- **Open YouTube Music** focuses the selected open player, including a Chrome-installed app, or opens a Chrome tab if no player exists.
- **Now Playing**, **Play / Pause**, previous/next, mute, ratings and dial inputs open YouTube Music when no player exists, wait for its controls, and then perform the requested input. A playback input starts a newly opened paused player without pausing one that already resumed. **Open YouTube Music** only opens/focuses the page. Sign in and select a song if the site has no playable track to restore.
- **Like** and **Dislike** use the current song's own rating buttons. Press the same key again to remove that rating. A filled thumb reflects the site's confirmed selection, including changes made in Chrome. Ratings require an available signed-in player with working rating controls. Play/Pause, Like, Dislike and Open keys use icons without default titles.

Like and Dislike require an identified song and a rating control provided by YouTube Music. If the buttons are unavailable during a track change, wait for the new song to appear and try again. After startup, the restored song must match the saved song. If the restored song differs or no song was saved, select the intended song and press the key again. If the target is ambiguous, keep only the intended Music tab open and retry. Update both components if the inspector asks for target support.

Install matching plugin and extension builds for these features. Keep the extension paired in the Chrome profile you use for YouTube Music. If Chrome is fully closed, the plugin starts Chrome from its standard Windows installation location; the paired extension selects an existing music tab or creates one. If the extension has no credentials, pair it again with a new PIN first. Other browsers and custom Chrome installation paths are not launch targets.

Pending inputs expire after 45 seconds; a page without usable controls cannot complete them. Re-pairing cancels pending inputs.

Previous can restart the current song instead of choosing another track. At the beginning of a restored selection, the site itself may show no visible change. Compare the site's button and the song's position/title before treating a warning as failed delivery; see [command warnings](troubleshooting.md#command-warnings--버튼-경고).

### Dial controls and display

- **Volume Dial:** turn to adjust volume; push or touch its screen to toggle mute. Its icon follows the confirmed mute state.
- **Current Track Dial:** turn for previous/next track; push or touch its screen to play/pause. Its playback icon follows the selected player.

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

When Chrome is closed, including after Stream Deck or Windows restarts, the plugin restores the last confirmed track, cover, volume, mute, Repeat, Shuffle and rating displays. Both Current Track Dial text modes show the last observed position and duration when available. YouTube Music chooses the starting position when playback starts in a new window. The dial updates to the current player position after reconnection. Each confirmed track replaces the previous local record. Unpairing clears the record.

A title shown in the YouTube Music player bar can replace the record before playback, including a restored selection from another device. The Chrome popup also shows **Last track** when the Music tab is closed. Its controls reopen YouTube Music and wait for the displayed track. If the saved song ID is uncertain, the controls stay disabled. Choose **Open YouTube Music** and select the song directly. Queue and rating controls depend on availability in the reopened player.

**Repeat** and **Shuffle** use the controls available in the selected YouTube Music player. Both are available as Stream Deck keys and in the Chrome popup, including standalone popup use. The popup groups track navigation and playback in the first row, ratings and queue controls in the second, and volume in the third. When Chrome is disconnected, the Stream Deck action settings place **Chrome connection** and **Local server port** first.

In **1.4.1**, pressing Repeat or Shuffle in a narrow YouTube Music window can briefly open the player menu. A menu you opened stays open. Hover over an unavailable popup control or check the recent error in Stream Deck settings. If the control is hidden, widen the YouTube Music window.

## Updating

Back up Stream Deck profiles before changing installations. Keep `%APPDATA%\MusicDeckBridge`: authentication (`auth.json`) and the shared port (`config.json`) are stored separately from the plugin. Ordinary updates should retain them and Stream Deck profiles. A changed extension ID requires new PIN pairing.

| Installed from | Update procedure |
| --- | --- |
| Official stores | Use Chrome Web Store updates for the extension and Elgato Marketplace updates for the plugin. |
| GitHub Releases | Download both matching packages. For a newer plugin version, install its package over the existing plugin as below; update the Chrome folder in place. |
| GitHub Actions | Select another successful `main` run and record its SHA. Use package installation for a newer plugin version; same-version development rebuilds may need the recovery/replacement procedure below. No automatic updates. |
| Source | Pull the chosen revision, run `npm ci --ignore-scripts` and `npm run build:plugin`, quit Stream Deck, replace the installed plugin folder including notices, then restart. |
| Chrome Web Store + GitHub Release plugin | Chrome uses store updates; update the plugin from GitHub Releases or follow the switching procedure to use Elgato Marketplace. |

For an unpacked Chrome extension, replace the contents of its existing permanent folder with the new extracted files (or update the same source checkout), preserving the **absolute folder path**. Click **Reload** at `chrome://extensions` and refresh YouTube Music if needed. Do not load every new version as another extension.

<a id="package-updates"></a>

### Install a newer plugin package

1. Back up the installed plugin folder and `%APPDATA%\MusicDeckBridge` privately, alongside the profile backup. [Verify the downloaded checksums](#verify-downloaded-files).
2. Leave the existing plugin installed and double-click the newer `.streamDeckPlugin` package. Complete the installation in Stream Deck. Developer mode and a manual plugin stop are not routine requirements.
3. Check that the installed plugin version changed to the intended version, then verify the existing pairing, shared port, actions and profiles. Update/reload Chrome in its existing folder as described above. Do not reset pairing to perform an ordinary update.

If Stream Deck rejects the package, record the error, installed version and host logs before using recovery below. Same-version or older packages may be reported as already installed; use backed-up replacement for intentional development rebuilds/downgrades.

<a id="replacing-plugin-files"></a>

### Recover a rejected install by replacing plugin files

Use this procedure after an installation rejection or for an intentional same-version development rebuild/downgrade. Ordinary updates use the procedure above.

1. Back up Stream Deck profiles and the installed plugin folder. Back up `%APPDATA%\MusicDeckBridge` privately as well. If investigating an installation error, save `%APPDATA%\Elgato\StreamDeck\logs\StreamDeck*.log` and matching JSON logs, plus the plugin's `logs` folder if present, before replacing files. Do not share PINs/tokens or unredacted personal data.
2. **Quit Stream Deck from its system tray menu**, rather than just closing its window. Close Explorer windows and terminals opened inside the plugin folder. If moving the folder still gives access denied, stop and inspect open handles/permissions before retrying; do not delete the backups.
3. Move only `%APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin` to a backup location **outside** the `Plugins` directory. Do not leave a renamed second copy inside `Plugins`.
4. Keep `%APPDATA%\MusicDeckBridge\auth.json`, `config.json`, Stream Deck profiles and the existing Chrome extension. This is a file replacement, not a full reset: do not unpair or remove the extension.
5. Start Stream Deck, then double-click the newly downloaded `.streamDeckPlugin`. Confirm installation and check that the installed manifest's `Version` is the intended version (`X.Y.Z.0` for release `X.Y.Z`). A completed download or restored old actions alone does not establish an update.
6. Reload the existing Chrome extension after updating its files. Confirm pairing, matching ports, saved action settings/profiles and playback controls.

If installation fails, quit Stream Deck, move any incomplete new plugin folder out of `Plugins`, restore the backed-up plugin folder to its original path and restart. If needed, restore the matching Chrome files in the same extension folder and reload. Keep authentication/configuration and profiles. Record the actual installed version and inspect the host installation log; do not repeatedly reinstall or reset pairing to diagnose `Failed to fetch`.

If the extension reports `Failed to fetch`, follow [Troubleshooting](troubleshooting.md). Check that Stream Deck is running, verify the installed plugin version and match the ports before changing pairing.

### Verify downloaded files

Actions builds and Releases include `SHA256SUMS.txt`. Download it alongside the release packages, or extract it from the Actions artifact. In PowerShell opened in the package folder, run:

```powershell
Get-FileHash -Algorithm SHA256 -Path .\*.streamDeckPlugin, .\music-deck-bridge-chrome-*.zip
```

Compare each hash with the line for that filename in `SHA256SUMS.txt` (uppercase/lowercase does not matter). For development builds, you can also check `BUILD-INFO.json` with `Get-FileHash -Algorithm SHA256 .\BUILD-INFO.json`. If a hash differs, download the files again from the same release/run before installing.

## Switching installation methods

All plugin builds use UUID `io.github.minjungw00.musicdeckbridge`; use one installed version. Unpacked and store Chrome extensions can have different IDs. Two active extensions can replace each other's authentication and interrupt control.

| Switch | Procedure |
| --- | --- |
| Actions → Releases | Install the stable package as a normal update if its plugin version is newer; otherwise use backed-up replacement. Update the existing unpacked Chrome folder in place and reload. |
| Releases → Actions | Replace both components with a matching `main` build; updates become manual and stability is not guaranteed. |
| GitHub → Elgato Marketplace | Back up profiles and plugin files, quit Stream Deck and move the existing plugin folder outside `Plugins` using [file replacement](#replacing-plugin-files). Restart and install the Marketplace plugin; verify existing actions and settings. |
| Unpacked Chrome → Chrome Web Store | While Stream Deck and the old extension are connected, choose **Unpair** and confirm success, then remove the old extension. Install the approved store extension and pair with a new PIN. |
| Source → Distributed packages | Stop using the development plugin/extension, replace the plugin with the chosen package, and update the same Chrome folder or unpair/remove the development extension before loading another installation. |

If the old extension is unavailable, remove/disable it before pairing the replacement. Re-pairing revokes the previous credential for the same browser. Leave `%APPDATA%\MusicDeckBridge` and Stream Deck profiles in place during a normal switch; reset only when intended. Recheck the shared port and all existing actions after changing sources.

## Uninstalling

While Stream Deck is running and both ports match, choose **Unpair** in the extension popup. It revokes that browser’s token and closes its pending commands. If revocation fails, the token is retained for retry; resolve the connection and retry before removal. The port setting remains.

Quit Stream Deck from the tray, then remove `io.github.minjungw00.musicdeckbridge.sdPlugin` from `%APPDATA%\Elgato\StreamDeck\Plugins`. Restart Stream Deck. Remove the Chrome extension separately at `chrome://extensions`; its extracted folder can then be deleted.

For a **full reset**, also delete `%APPDATA%\MusicDeckBridge\auth.json`, `config.json`, `last-track.json` and any `last-track-<browser>.json` files while Stream Deck is stopped. Stream Deck action settings/profiles are managed separately; see [privacy](../PRIVACY.md) for retention details.
