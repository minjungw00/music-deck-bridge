# Bridge protocol compatibility

**Compatibility depends on supported wire-version ranges.** `pluginVersion` and `extensionVersion` identify the installed applications; their release numbers can differ.

## Wire contract

Protocol 1 accepts an optional `browser` on `/pair`. Chromium clients can select `chrome` (legacy default), `edge`, `brave`, `vivaldi` or `opera`. Firefox extension origins select `firefox`. The authenticated `/status` response includes the saved choice. Older plugins ignore this field and retain Chrome startup behavior. The field never accepts paths, flags or URLs.

Starting with 1.4.1, the popup sends `autoBrowser: true` with the detected browser. The updated plugin returns HTTP 409 (`browser-conflict`) if that slot is occupied. **Specify browser** binds one new PIN to the chosen slot and explicitly allows replacement of that slot on successful pairing. A PIN cannot override the Firefox/Chromium origin boundary (HTTP 400, `pin-browser-mismatch`). Generating another PIN discards the previous binding. Older plugins ignore `autoBrowser` and older extensions omit it, so mixed installations can still replace a matching registration automatically.

The packaged `chrome-extension/protocol.js` is the single negotiation implementation. The classic MV3 worker uses `importScripts`. The Firefox event page loads the shared modules in the same order, omitting the Chromium-only temporary window module. The plugin bundles the code through esbuild.

Each extension HTTP request adds these fields. The application version below is illustrative; the extension reports its installed version.

```json
{
  "extensionVersion": "1.5.0-dev",
  "protocolVersion": 1,
  "minProtocolVersion": 1
}
```

Plugin response envelopes include `pluginVersion` and the same two protocol fields, including errors.

| Field | Meaning |
| --- | --- |
| `pluginVersion` / `extensionVersion` | Component application identity |
| `protocolVersion` | Highest implemented wire version |
| `minProtocolVersion` | Lowest implemented wire version; defaults to the advertised maximum if omitted |

Protocol bounds are integers from 1 to 65535, with minimum no greater than maximum. Negotiation selects the highest common version. A component must implement every version it advertises; application-version changes alone do not change the wire contract.

### Current and legacy peers

The current implementation supports **protocol 1 only**. It preserves existing endpoints, token/origin authentication and command representations. Old components that omit both protocol fields use the known implicit **legacy protocol 1**. No application-version heuristic infers compatibility or feature availability. A legacy connection preserves the old command contract; it does not promise that older components implement newer optional actions.

An authenticated `/sync` request can include `foreground` with the active Music `tabId` and the local observation time `observedAt`. A null `tabId` indicates that the active tab in the last-focused Chrome window is outside Music. The plugin ignores older foreground observations. When app and playback priorities tie, it prefers the observed foreground tab and retains its previous choice when there is no eligible foreground tab. Older peers can omit or ignore the hint under protocol 1.

An authenticated `/sync` or `/player-closed` can include `closedClientIds` for unacknowledged closures. The plugin validates the full list first (up to 1024 numeric tab IDs, excluding the sender). It removes those players and ends their legacy polls before applying the snapshot. The response includes `retired: true` to acknowledge that list. Repeated removals are safe. The worker bounds outstanding IDs to the last 1024 removals.

If the selected tab's final publication failed, `/player-closed` may include its `state` and `foreground` under the original pairing. The plugin processes the snapshot and removes the sender in one operation without dispatching commands. Older plugins can ignore these optional fields. The extension independently checks saved command targets and the authenticated browser poll still reconciles live tab IDs.

The popup capability introduced in 1.2.0 is advertised by `/status` with `popupControls: true` and a `player` snapshot (`id`, `key`, title/artist, playing/rating/volume/mute state and `coverKey`). The absolute volume slider is advertised separately with `popupVolume: true`. Without a healthy bridge supporting these capabilities, the popup can use its independent Chrome-only path; bridge compatibility and credential rules are unchanged. This additive capability keeps protocol 1.

`/control` accepts `toggle`, `prev`, `next`, `like`, `dislike`, `mute`, `volume_delta`, `volume_set`, `repeat` or `shuffle` with the displayed `playerId` and `trackKey`. The popup sends a nonzero integer `amount` from -100 to 100 for `volume_delta` or an integer from 0 to 100 for the `volume_set` slider. The response follows the command result.

The selected player must match. The track key uses the URL video ID when available and otherwise the normalized title/artist pair. The key must match except for [live playlist controls](#optional-repeat-and-shuffle-controls). Optional `playerKey` carries the binding to dispatch and prevents fallback to another tab. `/artwork` always requires the matching player, track and `coverKey` and returns only cached raster data. Both endpoints check the paired origin, token and protocol.

The popup echoes optional target fields from `/status`. Ratings use `playerTrackId` and `trackEpoch`. The latter identifies a continuous song confirmation and is checked again in the isolated document. Older peers may omit it. A retained `playerTrackId` from earlier clients constrains a rating while the API recovers. The optional `retainedPlayerId: true` flag on a sync observation prevents the plugin from using that ID for a new rating after the player closes. The extension must check the live ID before clicking.

Standalone popup messages (`player-status`, `local-control`, `saved-control`) remain inside the extension and are denied to content-script senders. They do not use the wire protocol, loopback server or pairing token. A tab-scoped execution lease permits their internal playback calls even if the bridge protocol is blocked; this does not unblock bridge commands or metadata synchronization.

| Combination | Result |
| --- | --- |
| Explicit 1 ↔ explicit 1 | Compatible, negotiated 1 |
| Different application versions, common wire range | Compatible |
| Current plugin ↔ extension without protocol metadata | Compatible legacy 1 |
| Current extension ↔ plugin without protocol metadata | Compatible legacy 1; older-plugin routing retained |
| Peer minimum exceeds local maximum | Update the local component |
| Peer maximum is below local minimum | Update the peer component |
| Malformed explicit metadata | Invalid compatibility information; no legacy fallback |

### Music site access

When the worker cannot confirm access to `https://music.youtube.com/*`, it sends `siteAccess: false` on the authenticated `/browser-listen` poll and omits `clientIds`. An unreadable tab list cannot retire players or authorize opening a tab. The plugin keeps the connection, sets `siteAccessRequired: true` on `/status` and reports `site-access-required` for commands while this poll is attached. A permission change wakes the poll with `refreshAccess: true` on `/status`. The next poll checks access again. An explicit `siteAccess: true` clears only that browser’s site access warnings and marks its matching recent failure as recovered. A disconnected poll or an omitted flag cannot confirm recovery. Older peers can omit or ignore both fields. The worker independently checks access before opening or controlling Music.

### Optional channel announcement and player refresh

The worker and plugin share the list of browser capabilities in [protocol.js](../chrome-extension/protocol.js). Each flag requires an explicit boolean `true`. A peer can advertise a subset. Intermediate development builds follow the same rules as released peers.

On a concurrent channel, the plugin compares the worker ID across polls. For peers that omit the ID, the plugin tracks gaps in contact, including when a status or sync request precedes the next poll. A change between these identity sources also starts a new connection. A tab number alone cannot establish that the same document survived a restart.

With protocol 1, `browserCommands: true` on `/sync` tells the plugin to wait for the first browser poll and its final command result. The poll still determines which controls are supported. Without an announcement or poll the legacy tab queue remains available.

`refreshPlayer: true` on `/browser-listen` lets the plugin request a fresh observation for a bound popup or queue command after 35 seconds without a media update. The plugin reports this ability as `canRefreshPlayer` on `/status`. A command marked `refreshPlayer` requires the original document to publish a confirmed track before the extension rechecks the selected tab and song. Missing, changed or expired targets fail without input.

The optional `playerIdle` field in `/status` controls the warning. A paused player with refresh support can go 75 seconds between media updates before the warning appears. Other players use 35 seconds. The separate `playerStale` flag still takes effect after 35 seconds for selection and command validation. A poll alone never updates the media timestamp. Extensions receiving no `playerIdle` field use `playerStale` for the warning.

### Optional concurrent command delivery

`/browser-listen` accepts optional `concurrent: true` to allow up to eight delivered requests awaiting separate final acknowledgments. The default remains serial, and older plugins can ignore the flag. Request IDs, final `/browser-result` semantics and authentication are unchanged; a local extension/page receipt is not a successful final result. See [dispatch and confirmation](architecture.md#command-dispatch-and-confirmation) for ordering, cancellation and mixed-component behavior.

### Target checks and elapsed time in 1.4.0

A live or closing tab can send `displayOnly: true` on `/sync` while song identity is unresolved. The bridge must not infer a rating target or a saved playlist. Live transport, volume and playlist-bound controls remain available. Optional `queueOnly: true` allows observed startup Repeat and Shuffle modes to be displayed after closing without restoring a song.

A worker advertising `strictTargets: true` on `/browser-listen` checks a supplied rating `trackKey` on the destination player, including after startup. For saved Deck ratings with a URL key, the optional `savedArtist` carries the artist known at input time (up to 180 characters). An API-only key already contains the artist. The extension rejects a conflicting credit and waits for a missing one. When the URL lacks a video ID, `/sync` can supply the player API's 11-character video ID as `playerTrackId`. Updated clients carry it alongside the rating key and require the live API to confirm it before clicking. A rating with neither an ID in the key nor a captured `playerTrackId` fails with `player-not-ready`. A queue request can include the `playlistId` observed on `/sync` from the Music URL's `list` parameter. The plugin accepts 1–180 ASCII letters, digits, underscores or hyphens. A mismatched selection returns `player-changed`. Multiple candidates without a usable target return `target-ambiguous`. On the browser channel, Deck ratings and commands carrying a playlist ID require this capability or fail with `target-update-required`. Older per-tab queues retain their own rating key checks.

The plugin stamps `issuedAt` and `expiresAt` in epoch milliseconds at delivery, preserving the elapsed input age. Optional `remainingMs` caps the receiver's remaining lifetime across a backward clock correction. The worker still accounts for time in transit and time waiting behind earlier inputs. Older peers can continue using the epoch fields alone. No clock origin, stored token or protocol version changes.

### Optional playlist membership check

A browser advertising `playlistMembership: true`, `playlist: true` and `strictTargets: true` accepts the read-only `membership` mode of a Deck `playlist` command. It requires the preset browser and playlist ID and the original live song binding. The browser rechecks the selected song around the read. The playlist tab may differ from the player tab. The response carries a `playlist.status` of `present`, `absent`, `duplicate` or `unknown`. No response authorizes an edit. Older workers receive no membership request.

An `unknown` membership receipt may include `playlist.issue` for the inspector. `closed` means no matching open tab, `multiple` means more than one, and `incomplete` means the full list could not be verified. These optional hints do not change the key state or authorize edits. Unrecognized hints are ignored.

For membership and toggle reads, `unknown` with `playlist.partialMatch: true` means one verified occurrence in the loaded portion. Two or more distinct verified occurrences yield `duplicate`. Neither result permits a toggle edit. The key sends `expected: "unknown"` for both, so the next press only reads even if loading has finished. Older plugins ignore the optional hint. Occurrence IDs stay in the extension.

For subscribed keys, `/playlist-membership` may include `before` with `edit-uncertain` (`absent` for a save, `present` for a removal). A matching pre-edit observation cannot settle the pending check. With `present`, the optional `alreadyListed: true` marks an Add warning that cannot resolve a partial or duplicate match. Older peers may omit both hints.

### Optional playlist toggle

A Deck `playlist` command with `mode: "toggle"` requires `guardedPlaylistToggle: true`, `playlist: true`, strict targets and a live song. The former `playlistToggle` capability is insufficient. The key supplies `expected` from the displayed state for the captured song and destination. Only `absent` permits adding and only `present` permits removal. An `unknown` expectation permits a read only. The worker scans the single matching playlist document independently of the display cache and requires agreement before preparing one operation. It verifies the list, pairing and source player again before committing. It never redirects a toggle to a different document or retries the edit.

The receipt is `saved`, `removed`, `exists` or `requested` for the normal edit paths. The page reports delivery of its click separately from the observed outcome. If observation stalls after delivery, the worker returns `requested` without repeating the click. A mismatched `present` or `absent` refreshes the key without an edit. A `duplicate` or `unknown` status also means no edit was attempted. A change during preparation can fail the command.

A key with `temporaryTab: true` can open a missing playlist for a membership check or a toggle press and release the untouched tab afterward. For a Chromium app without a normal browser window, a Deck key can additionally opt into `temporaryWindow: true`. In that case the worker uses a dedicated minimized temporary window for missing lists even with `manageTab: true`.

In a regular window, `manageTab: true` takes priority during a toggle press. It keeps the tab open, and opening it ends that press without editing. The worker may refresh that tab after a delivered edit or confirmed duplicate until the user activates it, navigation changes its URL or the worker loses ownership. If a complete scan still reports the pre-edit membership, the worker may reload once more without repeating the edit.

With `restoreWindow: true`, a preset save, remove or toggle may restore the minimized edit window once. With restoration off, Chromium can prepare a toggle removal in a hidden playlist tab of a minimized window. It requires a complete list and Music's exact removal command for that occurrence. If the command is unavailable, the worker waits for manual restoration within the original deadline before trying the menu. It never retries a dispatched edit.

With `switchTab: true`, a remove key or a toggle showing present may temporarily select the destination tab within its window if Music stalls opening the row menu. The command keeps the same pending menu and revalidates before committing. The worker restores the previous tab unless the user changes tabs or the destination moves or navigates. The temporary tab, temporary window, keep-open, restore and switch options all default to false per key.

The bridge reports `playlistConflict: true` on `/status` if a paused PWA outranks a playing tab with a different or unidentified song. The worker blocks current-song playlist edits and membership checks during that conflict. This flag does not change transport selection.

### Optional Repeat and Shuffle controls

The extension advertises `repeat: true` and `shuffle: true` on `/browser-listen` and reports `repeatMode` (`NONE`, `ALL`, `ONE` or `null`) and `shuffleEnabled` (boolean or `null`) in player metadata. Confirmation requires a mode change or a queue reorder for shuffle variants without a persistent toggle.

Live requests can follow a song change on the same player when the nonempty `playlistId` and `playlistEpoch` match. The optional epoch UUID travels through `/sync`, `/status`, `/control` and delivered commands. It changes on an observed loss or replacement of a known playlist. Without a complete playlist binding, the track key must still match. An input with no playlist ID carries any available `trackEpoch`. A mismatch returns `player-changed`. Only the playlist ID persists as a queue target across browser restarts. Saved-song commands also require song confirmation.

`queueStartup: true` on `/browser-listen` advertises support for Repeat and Shuffle before a player is available. The plugin can queue these inputs while the paired browser starts. The extension reuses a music tab or opens YouTube Music and waits for a current track and an enabled control. The first playlist may arrive during this wait. An existing playlist binding still applies.

`/status` advertises `popupQueueControls: true` and includes both modes in the player snapshot. The popup can control the matching player locally when a paired older plugin lacks this capability. Both capabilities are additive under protocol 1.

### Live control availability

Starting in 1.4.0, `/sync` state, the `/status` player and standalone popup snapshots may include `controlIssues`. This map replaces the previous observation. Allowed keys are `prev`, `next`, `toggle`, `mute`, `volume`, `like`, `dislike`, `repeat` and `shuffle`. Values are `hidden`, `disabled`, `missing` or `ambiguous`. Ignore unknown entries. Omitted entries preserve the older behavior. Last-track storage excludes the map. The plugin can keep a single issue with a failed Deck input to explain it after a browser switch.

A usable compact menu action reports the same Repeat or Shuffle value as its desktop counterpart. A rating may be known when just one of the two buttons is available. Check each button separately. The [layout rules](responsive-controls.md) preserve the existing command types, failure codes and protocol version.

## Authentication and failure behavior

For `/pair`, the PIN is verified before compatibility. Incompatible pairing returns HTTP 409 without consuming the PIN or saving a new token. Authenticated routes verify origin/token before negotiation; an unrelated request cannot overwrite the active pair's compatibility state. Explicit `/unpair` remains available even for incompatible components.

On incompatible or invalid metadata, the plugin returns a bounded `errorCode` and `compatibility` object, stops dispatch/launch, closes pending polls with HTTP 409 and discards pending inputs/player state. Auth files, custom port and Stream Deck profiles/settings remain intact. The extension independently validates response ranges, suppresses control delivery during incompatibility and retains its token/port. Compatible replacement restores communication without a new PIN. Discarded inputs are not replayed.

### Recovery

Transient network/server failures remain distinct. The browser listener retries protocol rechecks every five seconds while its worker is alive; existing startup/maintenance-alarm paths can restart it after suspension. A manual status check can recover immediately. Per-tab sync requests are suppressed during a known mismatch. Rechecks do not automatically update software.

The popup and action inspector show both application versions and negotiated protocol (or a legacy label). English/Korean incompatibility guidance names the component requiring update. Invalid metadata gets separate guidance. PIN re-registration is reserved for credential issues.

### Identity and storage

Plugin identity comes from its bundled source package version, so opaque/DRM manifests are not read for it. The Firefox background page reads a packaged build label. Chromium extension identity comes from `chrome.runtime.getManifest().version_name` or `.version`. Compatibility metadata is held in memory and exchanged only over the existing loopback connection; authentication tokens are not exposed in either UI.

See the [verification record](verification/runtime.md#protocol-compatibility) for coverage and remaining release/device checks.
