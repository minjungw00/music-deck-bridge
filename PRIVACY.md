# Privacy

This policy describes Music Deck Bridge 1.4.1. Published packages retain the policy included with their own revision.

Music Deck Bridge connects the YouTube Music web player in your browser to a Stream Deck plugin on the same computer. It has no project-operated server, analytics, advertising or telemetry. It does not read Google passwords, account tokens, payment information or browser history. Normal YouTube Music and browser network activity is governed by their providers' policies.

In 1.5.0-dev, **Copy diagnostics** also checks the displayed Music tab for an open playlist menu or chooser. The page compares the menu’s target video ID with the player and counts selection and membership indicators. On a playlist page it compares the playlist ID in the URL with the chooser’s rows and display data. It checks the header count, loading indicators, and video IDs in loaded page data and visible rows for agreement, repeated IDs and matches to the current song. It reports page visibility, inspection time and any stop reason. The report contains only flags, fixed categories and bounded numbers. No menu labels, titles, IDs or pagination tokens are copied. The probe does not store the information, load more tracks, open menus, or change playlists.

In 1.5.0-dev, **Load playlists** reads ordinary playlist names and IDs from the YouTube Music sidebar and sends them over the paired local bridge to Stream Deck. Each playlist key stores the selected browser, playlist ID and display name in its settings. Loading playlists for a dial stores the returned names and IDs, browser and starting selection in the dial settings. Turning the dial changes the selection locally. Delete the action to remove its settings.

In 1.5.0-dev, the **extension popup** checks up to three visible playlists when the panel opens, you scroll or the song changes. While the panel is open, it also rechecks a visible playlist after a Stream Deck edit and resumes interrupted checks. Automatic checks and manual actions can load a playlist's YouTube Music URL in a temporary background tab. These visits may appear in browser history. The extension reuses existing tabs and closes its temporary tabs unless you take them over.

For each open panel, the extension can keep video IDs and occurrence counts from up to eight fully loaded playlists in memory for up to five minutes. The cache supplies display indicators only. It is cleared when the panel closes and is never written to disk or sent to Stream Deck. The popup receives the membership status for the current song.

**Check now** on Stream Deck sends the current video ID to the single open Music tab matching the preset. The extension compares the displayed entries with Music's page data. A complete match allows reuse of the video IDs and occurrence counts in that page's memory for up to 30 seconds. The index is never written to disk or sent to the plugin. Only the result code crosses the paired local bridge. Stream Deck briefly shows it in the key settings. The check is read-only and uses an open tab by default.

Automatic membership checks are off by default on new Add keys. When enabled for a visible Add key, the plugin requests the same check on song changes and periodically while the song remains selected. Keys with the same destination share the result in memory. Only the preference is saved with the key. The plugin never uses the result to trigger an edit.

For visible keys with automatic display or toggle enabled, the plugin also sends their destination IDs to the selected browser extension. The extension can report fresh membership results from the popup and from a matching open playlist when it loads or its track counts change. These updates include the playlist ID, current video ID, tab and document identifiers, song epoch and status. They use the paired local bridge and stay in memory. Reporting these results uses the existing connection.

**Use a temporary tab** is off by default for each key. When enabled with automatic display or toggle, checks for an unresolved song and explicit toggle presses can open a temporary background tab at the playlist’s Music URL. The extension closes the tab unless you take it over. These visits may appear in browser history. A separate per-key option allows a minimized temporary window when only the Chromium Music app is open. It defaults to off. The window may briefly appear on the taskbar. Automatic checks never edit the playlist. After an unconfirmed edit, the popup and matching visible keys can make two follow-up reads before returning to their normal checks.

**Add and remove** is off by default. Selecting it enables automatic checks. Switching back to **Add only** retains the active check mode until you change it under **Membership**. A press checks the selected song and the complete playlist again. The extension uses the player's save menu for a missing song or the open playlist's row menu for a single match. Removal has no extra confirmation. The playlist document keeps the video ID and pre-edit state in memory to detect a list that has yet to update. The entry clears when the observed membership changes or you reload the page. After an edit the extension can refresh an untouched background tab it opened with **Keep playlist tab open**. It can carry a confirmed edit into the refreshed tab to detect stale rows. No playlist entries are written to disk.

Play sends the selected playlist ID to Music in the paired browser. Remove opens the selected playlist in the Music tab, may scroll to load more rows and checks the current song and its entry ID on the page before clicking the matching removal command. Music handles edits in the signed-in account. After a save or removal click, the extension briefly checks Music notifications for the result. Only a result code goes to the plugin. Notification text stays on the page. A removed entry ID can pass through the extension to other copies of the same playlist. It is never sent to the plugin. These controls use no separate Google authorization or YouTube Data API credentials.

## Data used

| Data | Purpose | Storage and retention |
| --- | --- | --- |
| Song title, artist, video ID, playlist ID, artwork URLs, playback, position, duration, repeat, shuffle, mute, volume and like/dislike state | Display the current track and control the player | Plugin memory and the open extension popup. Live data is replaced as state changes and cleared on plugin exit or popup close. |
| One last-observed record per paired browser with title, artist, video ID, playlist ID, cached artwork, volume, mute, repeat, shuffle, rating, position and duration, with a local hash that binds the record to the current pairing | Restore Stream Deck key and dial displays after the browser, Stream Deck or Windows restarts | Saved locally in `last-track.json` or `last-track-<browser>.json`. Each confirmed track replaces that browser’s record. Unpairing or pairing again clears only that record. |
| One last-observed title, artist, video ID, playlist ID, approved artwork URL, volume, mute, repeat, shuffle, rating and random page ID | Restore the popup and distinguish the same Music document after the extension worker restarts | Saved as one replacement record (`lastTrack`) in the current browser profile. Unpairing or removing the extension clears the record. An open player can supply a new record during standalone operation. |
| Last confirmed title, artist, song and document IDs, pending title and IDs, and up to eight song IDs with player or queue titles or conflict markers | Prevent commands from following an unconfirmed song change across a worker restart | In memory in the extension background and its isolated content script. The page copy expires with the document. If a page read or both page writes fail, browser session memory holds temporary observations or a recovery copy until recovery succeeds, the tab closes or the browser exits. |
| Random ID for each continuous confirmation of a song | Reject a delayed rating or saved command after the song changes or becomes uncertain | Held in memory by the extension, popup and paired local plugin. Excluded from both saved track records. |
| YouTube Music tab IDs, installed-app status and the latest active Music tab observation | Select a player, preferring the installed Chrome app and using the active tab to break ties between players with the same playback priority | Extension background context and plugin memory. The latest active tab ID and observation time replace the previous observation. |
| Six-digit pairing PIN | Authorize a new extension connection | Plugin memory; expires after ten minutes or successful pairing |
| A random pairing token and extension origin/ID per browser, plus the selected control target | Authenticate local requests and launch the paired browser | Plugin `auth.json` and extension-local token, retained until replaced or deleted |
| Local bridge port | Connect the two components | Plugin `config.json` and extension-local storage (`bridgePort`); retained until changed or deleted |
| Plugin/extension application versions, supported protocol ranges and compatibility result | Decide whether local communication is supported and identify required updates | Exchanged over loopback and held in plugin/extension-worker memory; cleared on process/worker restart or pairing reset |
| Artwork bytes and download errors | Show artwork and connection diagnostics | Plugin memory cache and the open extension popup; cleared on plugin exit or popup close |
| Legacy per-tab playback/rating commands | Deliver input to older peers; bind ratings to the intended current track | Plugin memory; consumed on delivery or discarded after five seconds |
| Last command failure code | Explain pairing, delivery or player readiness failures | Plugin memory until successful execution, pairing reset or process exit; bounded codes are also written to the SDK log |
| Browser launch/playback request and acknowledgment | Open or focus YouTube Music, including when no player tab exists | Plugin memory; ordered inputs expire after 45 seconds or clear on completion/pairing reset; repeated Open requests coalesce |
| Playback failure diagnostics | Distinguish dispatched controls, player readiness, site/media errors and user-activation conditions | One bounded failure per command path in background memory and a console warning. Records survive successful commands until the background context restarts. |

On Windows, pairing credentials (`auth.json`, containing the registered browsers, their tokens and extension origins, and the selected browser), bridge port configuration (`config.json`) and last-track data (`last-track.json` and browser-specific `last-track-<browser>.json` files) are stored under `%APPDATA%\MusicDeckBridge\`. The installed plugin program and resources are stored separately under `%APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin\`.

For pairing, the 1.4.1 popup detects a supported browser name locally and sends that name and an automatic detection flag to the local plugin. It does not send the user agent string.

Chromium uses restricted `chrome.storage.local`. Firefox uses extension-origin IndexedDB for the same data. Neither uses sync storage. Stream Deck separately stores action settings in its profiles, including the key artwork and group name, dial step size and display mode, song/artist visibility, text background and scrolling mode.

## Network activity

The extension reads playback, position, duration, mute, repeat and shuffle through a fixed function in the top-level page context. Media-element state can supply playback, timing and mute when the site values are unavailable. Playback control also observes the current track, queue and media readiness in page memory to confirm requested actions and constrain recovery. Queue contents used for confirmation remain in the page. Track identifiers used for comparison are excluded from failure diagnostics. The extension reports closed tab IDs and the current music-tab IDs to remove stale players.

The extension sends player state and authenticated commands to `http://127.0.0.1:<port>` (default `17864`). The bridge listens on the IPv4 loopback interface and accepts Chromium and Firefox extension origins, with token and paired-origin checks after pairing.

Firefox treats the companion plugin as an application outside the browser. The Firefox manifest declares authentication information (the local pairing PIN and bridge token), browsing activity (Music tab activity and video and playlist IDs from the Music URL or player), website content (track details and artwork URLs) and website activity (playback and rating state). The PIN and token are specific to Music Deck Bridge. They are sent only to the local plugin. The Firefox extension is disabled in private windows because it retains the last track.

The Chromium service worker restricts `chrome.storage.local` to trusted extension contexts before accessing tokens. Content scripts cannot read that storage or receive the token through the extension message API. An extension with no local token can report that absence to the bridge using `/status`; the request receives HTTP 401 and grants no state or control access. When the origin identifies a single pairing, the bridge retains its saved credentials and can mark the connection unconfirmed and cancel undelivered commands; an active authenticated browser poll takes precedence.

All paired browsers can send local state updates and retain their own last track even when another browser is selected. Only the selected browser supplies Stream Deck displays and receives Deck commands. When the Stream Deck connection is healthy, each popup reads its own browser’s selected player and cached artwork through authenticated loopback requests and uses the Stream Deck command channel. When disconnected, the extension reads and controls the selected Music player directly through browser APIs without another server or pairing token. The popup displays the saved record when there is no active player. An input from that display can reopen YouTube Music using the stored video ID and waits for a matching track before dispatch. The existing page-state synchronization updates the plugin when it reconnects.

Standalone artwork is displayed from the same approved YouTube/Google HTTPS image hosts listed below, with the popup referrer suppressed. These are browser image requests governed by browser and provider cookie policies; they can expose the requested artwork URL and IP address to the provider. Connected mode retains the plugin cache path. No new Chrome host permissions are requested.

Stream Deck controls may open `https://music.youtube.com/` in the selected browser. Functional inputs wait for the opened player and then operate its controls. Repeat and Shuffle wait for a usable player and queue control. Like/dislike inputs from a closed player act on the restored current song. YouTube Music saves rating changes to the signed-in account under its policies. The extension uses existing site permissions to locate YouTube Music tabs.

The plugin fetches album artwork over HTTPS from `i.ytimg.com`, `img.youtube.com`, `yt3.ggpht.com`, `yt3.googleusercontent.com` and numbered `lh*.googleusercontent.com` hosts. Redirect destinations must also pass this allowlist. These requests expose your IP address, the requested artwork URL, standard request metadata and a YouTube Music Referer to the image provider. Google account cookies are not supplied by the plugin. Artwork URLs may identify the track being played. **Not all network activity is local.**

No listening data is sent to the project maintainer or sold. Diagnostic logs may contain connection details, artwork URLs or errors; review logs before sharing them. The project does not define a retention policy for logs maintained by Stream Deck or your browser.

The playback failure record contains fixed action/source/phase names, bounded player/media codes, exception names, readiness and user-activation flags, and a retry count. Its fields exclude account and track identifiers, titles, URLs, PINs, tokens and raw exception messages or stacks. Choosing Copy diagnostics copies these records along with their age, the extension version, browser engine family and major version, and the current permission status for Music and the local bridge. In 1.4.1, the report includes the negotiated protocol version when available. Copy diagnostics also checks the displayed Music tab once for the player layout, control availability and supported player API methods. This snapshot uses only bounded counts, flags and predefined categories. It excludes page markup, labels and tab identifiers and is not retained in the failure records. Sharing is manual. [Diagnostic instructions](docs/troubleshooting.md#playback-diagnostics--재생-진단)

## Permissions

- Both browsers use the `storage` permission for temporary recovery in `storage.session`. Chromium also uses it to save the pairing token, port and one last-track record locally. Firefox keeps those three items in extension-origin IndexedDB.
- `scripting`: restore content scripts after updates/startup, read player state and operate playback, navigation, volume, mute, repeat and shuffle in the page's JavaScript environment. Pairing tokens remain in the extension background context.
- `alarms`: periodically restore player scripts and the browser command connection.
- `https://music.youtube.com/*`: read player metadata/rating state, locate its tabs and operate playback/rating controls on that site.
- `http://127.0.0.1/*`: connect to the configurable local bridge port.

## Delete or reset data

Select **Unpair** in a browser popup to revoke that browser’s token and clear its player state, saved track and pending commands. Other pairings and the shared port are retained. The plugin deletes `auth.json` after the last browser is unpaired.

If the bridge cannot be reached or revocation fails, the popup reports failure and retains the token so you can start Stream Deck, match the port and retry. A token already rejected by the server can be removed locally. Re-pairing the same browser replaces its previous token and origin and rejects its pending requests.

If the browser cannot delete the saved track after revocation, the popup reports the storage error and **Unpair** retries deletion locally.

For a full reset, quit Stream Deck, delete `auth.json`, `config.json`, `last-track.json` and any `last-track-<browser>.json` files from `%APPDATA%\MusicDeckBridge\`, and remove the extension in each browser’s extension manager to delete its local storage. To uninstall the plugin, delete `io.github.minjungw00.musicdeckbridge.sdPlugin` from `%APPDATA%\Elgato\StreamDeck\Plugins`. Remove associated Stream Deck actions/profiles through Stream Deck if you also want to delete their settings.

For questions use the [repository issues](https://github.com/minjungw00/music-deck-bridge/issues); for sensitive information follow [SECURITY.md](SECURITY.md).

## Chrome Web Store Limited Use Disclosure

Music Deck Bridge uses data accessed through Chrome APIs and the YouTube Music web player solely to provide its disclosed functionality: connecting YouTube Music to the companion Stream Deck plugin, displaying current-track information, and executing user-requested music controls.

Music Deck Bridge's use and transfer of user data will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

User data is not sold, used for personalized advertising, or transferred for unrelated purposes. The extension communicates with the companion plugin on the user's computer. The plugin may request album artwork from Google/YouTube image servers as necessary to display the current track.
