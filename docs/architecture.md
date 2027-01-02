# Architecture

```mermaid
flowchart LR
  SD[Stream Deck device and software] <-->|Local WebSocket events| P[Node.js plugin]
  P <-->|HTTP on 127.0.0.1| B[Extension background context]
  B <-->|Extension messages| C[YouTube Music content script]
  C <-->|DOM and Media Session| Y[YouTube Music tab or installed app]
  UI[Toolbar popup] <-->|Extension messages| B
  UI -->|Standalone artwork| CDN[Google and YouTube image servers]
  P -->|HTTPS artwork download| CDN
```

The Stream Deck manifest launches `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/bin/plugin.js` with the local WebSocket registration arguments. The bundled `@elgato/streamdeck` SDK owns registration, event routing and display/inspector output. The `SingletonAction` registrations forward events to the local bridge. The SDK handles protected manifests.

During SDK registration the adapter observes Node's `net.client.socket` channel for the loopback connection to the host's registration port. Losing that socket cancels queued commands, stops polling and display timers, flushes pending track data and closes active and retiring HTTP listeners. The process has a one-second exit fallback for outstanding I/O. Disconnecting a physical device leaves the host connection running.

The entry point is `streamdeck/src/plugin.cjs`; esbuild produces the standalone deployed bundle.

The property inspector bundles sdpi-components v4.0.1 locally for offline settings UI. Stream Deck passes its language to the plugin/settings; `property-inspector/language.js` normalizes supported host language codes for both settings and device captions. Each browser independently resolves its eight UI catalogs; the popup takes its document language from the selected catalog. The supported UI locales are `en`, `ko`, `zh_CN`, `zh_TW`, `ja`, `es`, `fr` and `de`; unsupported plugin locales fall back to English.

- [Code boundaries](#code-boundaries)
- [Playlist selection and membership](#playlist-selection-and-membership)
- [Pairing and requests](#pairing-and-requests)
- [Player selection and state](#player-selection-and-state)
- [Display behavior](#display-behavior)
- [Command delivery](#command-delivery)
- [Bridge lifecycle](#bridge-lifecycle)
- [Plugin identity](#plugin-identity)

## Code boundaries

The plugin uses ports and adapters with explicit factories. [plugin.cjs](../streamdeck/src/plugin.cjs) is the composition root: it connects services and starts the HTTP server, SDK and display timers. Importing the supporting modules starts no servers or timers.

| Layer | Responsibility |
| --- | --- |
| [Domain](../streamdeck/src/domain/) | Player normalization/selection, action identities, credential comparison and value validation; no network or file access |
| [Application](../streamdeck/src/application/) | Pairing sessions, player leases, ordered command delivery, port changes and key/dial input handling |
| [Adapters](../streamdeck/src/adapters/) | Loopback HTTP, Stream Deck SDK, atomic file persistence and artwork fetching/cache |
| [Presentation](../streamdeck/src/presentation/) | Key/dial rendering, localized captions and grapheme-aware text formatting through injected output/artwork ports |

### Plugin services

The [command service](../streamdeck/src/application/command-service.cjs) captures the [input target](../streamdeck/src/domain/command-target.cjs) before queueing. Restoration can change a delivery route while the original tab, document, song and available playlist identity stay fixed. The [command lifecycle](../streamdeck/src/application/command-lifecycle.cjs) tracks queued inputs and inputs waiting across a contact gap. A delivery can finish or detach for a late acknowledgment. It cannot re-enter the queue. Success, failure, expiry and cancellation release both timers. The [native launch](../streamdeck/src/application/browser-launch.cjs) moves from idle to scheduled, launched and consumed. Only the first delivery consumes a launch. A late native process failure cannot reject that delivery.

[Command results](../streamdeck/src/application/command-results.cjs) associates each input with its displayed action instance. Responses can arrive out of order. Only the latest queued input updates browser status on completion. [Deck history](../streamdeck/src/application/deck-history.cjs) tracks the most recent failure across browsers and confirms recovery in the originating session.

The [legacy command channel](../streamdeck/src/application/legacy-command-channel.cjs) owns the per-tab queue used by older extensions. Both use [command-poll.cjs](../streamdeck/src/application/command-poll.cjs) to release each pending poll once on reply, disconnect or timeout. Missing results leave a delivered input unreplayed. A superseded outcome cancels the request and preserves the current diagnostic state.

The [Deck controller](../streamdeck/src/application/deck-controller.cjs) manages displayed actions and routes keys, dial rotations and taps. The [inspector controller](../streamdeck/src/application/inspector-controller.cjs) handles host settings, previews, linked artwork edits and connection requests. Both resolve the selected browser at the time of the request.

The [playlist controller](../streamdeck/src/application/playlist-controller.cjs) captures the destination on press and discards late feedback if the destination changes. The [membership monitor](../streamdeck/src/application/playlist-membership.cjs) shares reads across keys targeting the same browser session, player, song and playlist. The [playlist display](../streamdeck/src/presentation/playlist-display.cjs) selects the key icon, title and dial feedback from that state. The renderer handles artwork and SDK output. The [playlist editor](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/playlist-editor.js) handles destination selection and per-key options.

The [browser session registry](../streamdeck/src/application/browser-sessions.cjs) routes authenticated requests by origin and token. Browsers may share the same Chromium extension ID and tab numbers. Each pairing owns a command service, player registry, artwork cache, protocol state and last-track record. The registry owns a single [pairing service](../streamdeck/src/application/pairing.cjs) for PIN issuance, verification and rate limiting. All browsers share the port and persisted Deck selection. Selecting another browser cancels pending Deck commands and launch timers on the old channel. Commands already delivered may finish there. The extension popup continues to address its own browser.

The [file store](../streamdeck/src/adapters/file-store.cjs) reads single-browser and multi-browser credentials into the same pairing map. Startup leaves the file untouched. The next pairing or selection change writes the map and records which browser owns the original `last-track.json`. Each session sees only its own credentials and track through the browser session adapter.

A session coordinator cancels polls/inputs and resets player/artwork state through explicit service methods. The session service publishes pairing/access flags, a browser choice and a generation number to command delivery; it does not expose the stored token or assign command error fields.

Credential writes/deletion must succeed before the active pairing is replaced/revoked. A compatible pairing candidate's protocol information is calculated without changing the active session and committed only after its credentials are saved; failed storage preserves the existing compatibility/blocking state, diagnostics and pending inputs. Player selection and command deadlines accept an injected clock for deterministic tests.

The inspector and plugin share [volume defaults and validation](../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/volume-settings.js). The editor rejects out-of-range steps. The plugin clamps integer steps from existing profiles for compatibility.

Each volume key owns a `volume-key-feedback.cjs` model. It joins the latest command result with a fresh selected-player snapshot, cancels disabled/stale feedback and returns the visible number and next expiry. The controller delivers inputs, and the renderer schedules repainting and draws the returned frame. Localized device captions live in `presentation/messages.cjs` independently of drawing.

### Extension and inspector

[background.js](../chrome-extension/background.js) is the classic MV3 worker entry point. The bridge client owns credentials and protocol state, and the browser channel owns authenticated polling and acknowledgments. [tab-commands.js](../chrome-extension/background/tab-commands.js) selects a tab, delivers the input and retrieves its result for both bridge and standalone popup commands. Management and player-sync services own pairing/port workflows and tab state/closure.

### Playlist selection and membership

The popup and Deck settings read playlist IDs and titles from Music's loaded guide. A lookup never opens the Save menu, even in a hidden tab or when the guide is empty. The guide can be incomplete and does not establish edit permission. The [page handler](../chrome-extension/player/playlist.mjs) owns the pending edit across injections. For a visible Save, the [chooser](../chrome-extension/player/playlist-chooser.mjs) checks the original dialog, destination and button again at commit.

The paired and popup executors share the [playlist command handler](../chrome-extension/background/playlist-commands.js) with separate source checks. [Playlist tab management](../chrome-extension/background/playlist-tabs.js) tracks documents and background tabs. [Menu visibility and tab selection](../chrome-extension/background/playlist-selection.js) handle covered windows and restore the previous tab only if the user has not switched tabs. A known match in any loaded copy can stop Add. Toggle needs one unambiguous, complete list and rechecks membership before editing. For ten seconds after an unconfirmed edit, the worker suppresses another click in the same direction for the same tab, document, song epoch, video and destination. Repeated inputs do not extend this window. A worker restart clears this in-memory guard.

[Playlist inspection](../chrome-extension/player/playlist-inspection.mjs) compares the visible rows with Music's page data and track count. [Membership checks](../chrome-extension/player/playlist-membership.mjs) use those observations to distinguish complete lists, partial matches and stale rows after an edit. Deck display checks can reuse a verified index for up to 30 seconds in the same document. The plugin checks every 30 seconds. Repeated inconclusive reads increase the interval to 60, 120 and then 240 seconds. A fresh observation resets it. An inconclusive read preserves the last observed icon while the same player, song, connection and preset remain active. Manual checks still report the current read. A toggle that cannot inspect the list briefly shows a question mark, then returns to the previous observation. An Add receipt of `exists` updates the panel and matching keys while preserving any more specific duplicate or partial match. Every toggle checks the live list before editing.

The [popup membership reader](../chrome-extension/background/popup-membership.js) keeps a port for each open panel, even when every row already has a result. It serializes visible-row checks, yields to manual commands and cancels on disconnect. Interrupted reads remain eligible when the command finishes. A matching Deck receipt can dismiss a stale confirmation and update the panel directly.

After an unconfirmed edit, the visible row and matching keys use the same [read-only retry schedule](../chrome-extension/command-policy.js). After a save, checks are eligible at 500 ms for an open list. The worker defers opening a closed list until two seconds after the unconfirmed receipt, since a document loaded earlier can retain the old total. This delay stays outside the scan queue and does not restart if the popup reopens. Removal checks start after two seconds. A key that initiated the edit hands its pending indicator to the membership monitor when the first check is due. An inconclusive response, including the pre-edit state, schedules one final check. For a save, the five-second interval runs from the start of the first read, with at least 500 ms between reads. For a removal it runs from completion. Reopening the panel within the ten-second guard resumes the remaining wait for the same player, document, song and list. Only completed reads advance the retry schedule. A closed panel never starts a lookup. These popup checks bypass the panel cache and leave it empty. If neither check resolves the edit, the display stays unknown until a later observation.

The optional per-key temporary tab uses the same reader. A Deck check and a popup scan for the same player, track epoch, video and list can share an overlapping fresh read. After a save, the header may count one fewer track than the matching rows and page model. A popup verifying a save starts a one-second grace period at the first mismatch, even if the Deck check arrives later. Only a matching queued check with time to load a fresh document can end the current scan early. This requires a single matching occurrence and no continuation. A queued check with no loading time left skips tab creation. A temporary tab's load event wakes the waiting worker, which rechecks ownership and the destination before inspecting it. Polling covers missed events.

A periodic poll of a known song only inspects open tabs. In a regular browser window, the keep-open option takes precedence on a toggle press. All edits still require an explicit press and a fresh inspection for the displayed direction.

Each panel can reuse up to eight complete playlist indexes for five minutes when the destination is closed. The worker invalidates affected indexes before edits. The edit path never consults these indexes.

For a Chromium app with no regular window, a key can opt into a [temporary window](../chrome-extension/background/playlist-window.js). Windows uses a dedicated minimized normal window to avoid the popup startup flash. Other platforms request an unfocused minimized popup. The worker excludes its own window from regular tab placement. It checks minimization and focus on an empty staging page before loading a playlist. Consecutive Deck checks for the same player and track can reuse the window for 350 ms between reads. Each check loads its own playlist. Edits never use the waiting window. In a newly minimized list, removal can wait up to 1.2 seconds within the original deadline for the same row’s button and command to load. The worker still checks the source song and destination before the single click.

The worker rechecks ownership, minimization, focus and authorization before navigating. User focus or restoration releases ownership. The [packager](../scripts/package.py) omits this module and its staging page from Firefox, which uses ordinary tabs.

The selected player’s authenticated `/sync` response can include destination IDs for visible automatic and toggle keys. The worker keeps these IDs out of the content-script reply. The [playlist sync service](../chrome-extension/background/playlist-sync.js) forwards fresh observations from popup reads and edit receipts, skipping the five-minute panel cache. If Music receives an edit but supplies no confirmation, the worker sends `edit-uncertain` to clear the prior observation until a fresh check. An ordinary `unknown` read cannot clear it. When exactly one matching tab is loaded, the worker checks the list on page load and when the header, model or rendered count changes. A count change alone cannot establish membership. The plugin checks the browser, player, document, song epoch, video and displayed preset before replacing the display record. A late result from an older read cannot overwrite that record. Older peers retain periodic checks.

Music can save directly when asked to open its chooser. If a toggle is still waiting for the chooser 1.2 seconds into preparation, the worker checks the same destination document once, even when another window covers the player. A complete list with exactly one matching song can settle the toggle as present without another click. The worker opens no extra tab for this check.

A new save notification naming a unique destination in the loaded guide can start read-only verification early. A covered player can report this event even when Music does not display the notification. The title alone cannot confirm membership. A timeout, song change or user input after invoking Save also leaves the original song's request unconfirmed and starts read-only checks. An interruption before invoking Save remains a failure.

After an edit the worker can reload an untouched, persistent background tab it opened for that playlist. It bypasses the cache and can retry the read with one more reload. Each replacement document receives the save request ID and confirmation state or the confirmed removal’s occurrence ID. Until a save is resolved, old rows alone cannot authorize another toggle. The worker leaves user tabs and temporary lookup tabs alone.

After a save, a user tab or a persistent tab that has finished refreshing can keep showing the old rows or a header one song out of date. If the document still has a pending save for that song, the popup or a Deck check with temporary tabs enabled can inspect a fresh, inactive copy. A match can resolve the save immediately. For the first ten seconds an absence is inconclusive.

If another client later removes the song, the original tab may never show the intervening save. When a check starts after the guard interval and the original list is complete but missing the song, two freshly loaded copies must independently show a complete list without it. They open one at a time within the original read deadline. The worker then checks the original document for the same pending save and a complete absence before clearing that guard. These reads bypass the panel cache, never refresh the user tab and never send an edit. Multiple pre-existing copies remain ambiguous.

On an explicit toggle press, a confirmed save or a displayed Remove action allows one in-app read of the same separate list if its rows still lag the save. When the header trails the saved row, the rendered rows and model must agree in order, identify one matching occurrence and have no continuation. The read waits up to 2.5 seconds within the command deadline. Focus, user input or an open menu stops recovery. Automatic checks and final edit checks never initiate this navigation. An unknown or mismatched key indication permits only an indicator update. Removal still requires one matching row and its current occurrence ID.

When another window fully covers the selected player tab, Chrome, Edge and Firefox check `document.hidden` before saving. [Covered playlist edits](../chrome-extension/player/playlist-covered.mjs) use temporary Music components with the page's own menu data. Firefox also uses this path for removal in a covered active tab. A Deck toggle also uses this path to remove a song from a hidden, inactive destination in Chrome, Edge or Firefox without selecting the tab. Add reads a fresh chooser response for the current song and requires a single matching destination with duplicate checking enabled. Remove binds the menu command to one occurrence in the destination. The worker rechecks authorization before commit. Only a preparation that could not obtain a command can fall back to the visible menu within the original deadline. The Deck can select the destination during fallback only if the key permits switching. A dispatched edit is never retried. The page can confirm a fresh Music notification even if the toast has not been painted.

Switching tabs during covered preparation cancels the edit, even if the user returns to the same tab. After a confirmed edit, the hidden destination can request one in-app read if its header counts one more song than both the rows and the page model, neither contains the song and there is no next page. Navigation, user input or a visibility change cancels the pending read. This check never issues another edit.

### Page execution and popup commands

Each tab command executor has its own [diagnostics](../chrome-extension/background/command-diagnostics.js) instance. It keeps a bounded trace and filters page observations before logging a failure. The popup resolves each button’s player once per render for availability, labels, layout notices and icons. It resolves the route again on click using [player-selection.js](../chrome-extension/popup/player-selection.js).

The worker passes a single serializable request to the self-contained `MAIN` function. The [message router](../chrome-extension/background/message-router.js) accepts popup operations only from senders without a tab. Only the main frame of a Music tab can request player actions. Each handler validates its command and copies only the relevant fields. A rating uses `identity`, a saved song or live queue guard uses `selection`, and a result lookup uses `receipt`. The standalone and periodic state readers both send `{ type: 'state' }`.

[The player entry point](../chrome-extension/player/entry.mjs) routes one injection to transport, queue, rating or volume operations. The [player build](../scripts/build-player.mjs) puts the entire implementation inside the function serialized by the browser. No second injection or page-global helper is needed. The isolated [metadata reader](../chrome-extension/player/metadata.mjs) and MAIN share [DOM selection rules](../chrome-extension/player/dom.mjs) for player controls, song labels and the compact menu. The [rating reader](../chrome-extension/player/rating-controls.mjs) captures both buttons and their starting value together. [Rating dispatch](../chrome-extension/player/rating.mjs) resolves the active controls again in MAIN and checks the original song before input. The popup snapshot and final input share [transport routing](../chrome-extension/player/state.mjs) and [volume routing](../chrome-extension/player/volume-routes.mjs). Only the [volume command](../chrome-extension/player/volume.mjs) writes a level or restores a saved percentage.

[Playback ordering](../chrome-extension/player/playback-order.mjs) owns receipts, waiting toggles and cancellation. [Transport](../chrome-extension/player/transport.mjs) prepares the player, checks the target and dispatches the input. [Confirmation](../chrome-extension/player/confirmation.mjs) interprets subsequent observations. Only transport issues playback inputs, including bounded startup recovery.

Artwork URL admission is shared by the content reader, standalone player, popup and plugin cache in `chrome-extension/artwork-policy.js`. It accepts only HTTPS Google/YouTube image hosts without credentials or a custom port. The plugin additionally bounds raster format, size and redirects. Popup fixtures and preview generation follow the HTML script order, and packaging checks cover every referenced script.

The extension worker and Stream Deck bridge share [command policy](../chrome-extension/command-policy.js) for command recognition, popup volume validation, playlist capabilities and allowed results for each playlist operation. The policy keeps standalone popup, paired popup, browser channel and legacy tab capabilities distinct. Sender authorization and command delivery stay in their existing layers.

The extension background context, isolated content scripts and Stream Deck bridge share track identity in `chrome-extension/track-identity.js`. They use a valid YouTube video ID when available and a key derived from the normalized title and artist otherwise.

Only the worker loads [track memory](../chrome-extension/background/track-memory.js). It orders observations from the popup and periodic sync, applies the song confirmation rules and persists the decision. Only a confirmed selection carries a live command epoch. Losing that selection discards its authority even when the same title and ID return. Pending writes require acknowledgement from the page. Recovery also requires clearing the temporary session copy. Until both succeed, the worker withholds ratings and restores while retaining title evidence. The isolated page receives the decision and validates it at dispatch.

The worker and plugin share volume, rating, repeat and shuffle normalization in [player-fields.js](../chrome-extension/player-fields.js). An unknown live volume stays `null` through the bridge. The popup and dial display a dash until the player reports a percentage, including zero. Saved tracks can retain the last confirmed percentage. [player-priority.js](../chrome-extension/player-priority.js) supplies the common lease duration and selection rules.

The isolated-world content entry point composes metadata, command execution and runtime/lifecycle modules under `content/`. A bound document can return its page ID and the current playlist epoch from the existing reader. The worker loads the full ordered script list for a new tab or missing reader. Both paths check the binding before delivery.

The inspector keeps its translations and volume editing model separate from DOM/host wiring, preserving pending edits against delayed saved-setting notifications.

The management service serializes pairing, unpairing and port changes through both HTTP completion and local persistence. Status/port reads share that queue so they observe preceding operations; failure releases the queue for subsequent requests. Browser command polling remains independent. [The popup connection controller](../chrome-extension/popup/connection.js) applies status/version results only for its latest action and uses a separate port edit revision to protect newer input from delayed reads/save responses.

After the plugin accepts a sync that changes controls, the worker sends only the tab ID to open toolbar popups. A visible popup displaying that bridge tab requests an updated status. Concurrent notifications coalesce into one follow-up read. A command in progress refreshes on completion. The one-second poll also recovers lost connections and refreshes local players.

Popup controls wait for preceding credential writes, then release the management queue before awaiting `/control` execution. The plugin validates the displayed player/track and reuses `commands.request`; long navigation confirmation does not block later Pause, status or unpair. Playback/rating/volume/mute indicators follow observed snapshots. In 1.5.0-dev, playback controls use inline SVGs. The popup reserves space beside Mute for a native volume slider. Hover or keyboard focus reveals it, and it stays visible on devices without hover. During adjustment the percentage replaces the speaker icon. Song actions stay usable and the playlist panel stays in place. Connected mode loads artwork through `/artwork` only when the selected ready cover changes, discards stale replies and accepts bounded PNG/JPEG/WebP data URLs. Connected mode reuses the plugin cache. Standalone mode embeds allowlisted HTTPS cover images with no referrer; no new host permissions are added. Stream Deck connection settings can collapse when either playback or the bridge is available, unless the user has already opened them. The absolute volume slider preserves edits through polling and coalesces queued targets; stale player identity discards pending edits. `popup/volume-controller.js` owns slider edits and closure cleanup. `popup/player-selection.js` tracks bridge and standalone snapshots, schedules local reads and selects the displayed player and per-command route. `popup.js` renders the result and wires management actions and command feedback.

The empty popup exposes Open YouTube Music through the popup-only `open-player` message. The local-player service coalesces concurrent open requests and reuses the existing browser channel's Open path: prefer the selected player, focus an existing Music tab/app or create the fixed Music URL. Opening needs no token/server and sends no playback input. Content scripts cannot request this operation.

The local-player service reads metadata in the isolated world and the same scalar playback state in MAIN, prioritizes the installed app, and invokes the shared browser dispatch/confirmation engine. It opens no server and reads no token. The popup prefers a healthy bridge snapshot for the next command and otherwise uses the local snapshot; it never retries a failed action in the other path. Local execution leases are limited to the selected tab and released on completion/error. Existing content synchronization remains the source of plugin state after recovery.

### Display output

The [paint scheduler](../streamdeck/src/presentation/paint-scheduler.cjs) groups ordinary updates for 120 ms. A change to playback, volume, mute, rating, Repeat or Shuffle can advance the next paint to 30 ms. Subsequent updates keep the earliest pending deadline.

Image/title output caches record a value only when the SDK output promise succeeds. Pending writes serialize per field and coalesce newer values; rejection or a skipped output permits retry on the next repaint. The [current-track dial frame](../streamdeck/src/presentation/current-track-dial.cjs) calculates the layout and payload. The renderer sends the layout first and coalesces pending dial frames. These confirmations cover SDK submission.

Each Current Track Dial retains one in-flight feedback frame and one replaceable pending frame. Unsent intermediate state changes coalesce into the latest frame, including display-mode and artwork changes. Each submitted frame applies its layout before its content. Successful frames are cached; failure permits retry without invalidating a newer successful frame. Disappearing actions discard pending content.

### Shared rendering and fixtures

Rendering tests and the offline preview import the presentation API directly. The preview bundles that API for the browser with local artwork/output adapters. Worker fixtures follow the actual `importScripts` graph, and packaging checks require every imported worker file in the Chrome ZIP.

## Pairing and requests

1. The Stream Deck settings request a six-digit PIN from the registry. The PIN is valid for ten minutes.
2. The extension background context posts the PIN and detected browser to `/pair`. The [pairing rules](protocol.md#wire-contract) cover overrides and conflicts. The plugin requires a Chromium extension origin matching `chrome-extension://[a-p]{32}` or a `moz-extension://` origin with a canonical lowercase UUID and limits failed PIN attempts to five per minute.
3. A successful pairing creates a random 32-byte token. The plugin persists the token, extension origin and launch choice. The extension stores the token locally. Re-pairing the same browser revokes only its previous token, rejects its command polls with HTTP 401 and clears its state and queued commands. The new auth file is written through an atomic replacement.
4. All subsequent routes require both the saved origin and token to access data or controls. A credential-free `/status` request still receives HTTP 401; when the origin matches exactly one paired browser, it can mark an absent extension credential record and cancel undelivered inputs when no authenticated browser poll is active. It cannot delete credentials, read state, execute commands or displace a live authenticated browser poll. Normal website origins are rejected. This boundary does not protect against malicious software already running as the same OS user.

### Compatibility

The [shared protocol contract](protocol.md) reports `pluginVersion` and `extensionVersion` separately from the wire range (`minProtocolVersion` through `protocolVersion`, currently 1–1). Application-version differences are allowed. Missing negotiation fields mean the known legacy-v1 contract; malformed explicit fields are rejected. An incompatible candidate gets HTTP 409 without disrupting existing sessions. An authenticated protocol mismatch blocks delivery and discards pending inputs for the affected browser while retaining its credentials and settings. Compatible replacement restores communication without a new PIN; explicit unpair remains available. Both UIs identify the component that needs updating.

### HTTP routes

| Route | Purpose |
| --- | --- |
| `/pair` | Exchange a PIN for a token |
| `/unpair` | Revoke only the authenticated browser and reject its polls. Delete `auth.json` when no pairings remain. |
| `/status` | Show connection/player/artwork status |
| `/sync` | Submit a tab's current state and receive queued commands |
| `/listen` | Wait up to 12 seconds for player commands |
| `/browser-listen` | Wait for a launch/playback request even when no player tab exists |
| `/browser-result` | Acknowledge a delivered browser request |
| `/playlist-membership` | Update a matching visible key from a paired browser observation without issuing an edit |
| `/player-closed` | Remove a closed tab's player state and end its legacy polls |
| `/configure-port` | Change the shared port while preserving authentication |

### Command dispatch and confirmation

An extension can opt into `/browser-listen` with `concurrent: true`. The plugin then delivers queued requests in order with at most eight awaiting final results; each still settles only through its own `/browser-result`. Peers that omit the flag retain one request at a time. An older plugin ignores the optional flag and remains serial.

Within a tab, one content runtime record per request ID holds a document-local receipt from the fixed `MAIN` function and a separate result promise. Duplicate messages share that record. A result confirms actual completion. The worker resumes polling after receipt, allowing later controls to reach the same document while verification is pending. Lost receivers are retried only before receipt. An ambiguous lost result after receipt leaves the navigation input unreplayed.

The tab command queue orders related rating, volume and playlist inputs independently so a pending rating cannot delay Pause. The worker binds commands to their tab during preparation and to the top-frame document on injection. Saved ratings queued together share that binding even if the first tab is still opening. Closure, replacement, discard or navigation outside Music releases affected requests and leaves other tabs alone. A failed injection or missing receiver also triggers a tab check in case the notification was missed. Inputs canceled before delivery report `player-changed`. A lost tab during delivery reports `delivery-uncertain` and the worker never repeats the input.

When a command targets a specific track, the content script checks the track identity again when it receives the command. This covers a track change that the bridge has yet to receive through synchronization.

The document serializes preparation/clicks, then verifies outcomes independently. A later Play/Pause can interrupt undispatched navigation initialization. Once a newer playback control is dispatched, older verification stops and cannot issue a late Play request. Previous/Next playback recovery does not depend on receiving a seek event, but navigation success still requires observed track/index/restart evidence. The wire protocol remains 1; use both updated components for concurrent delivery.

A relative Play/Pause toggle waits for the preceding playback result in the same document. It can acknowledge receipt immediately, and joins the input queue after the previous result is confirmed. On a ready player the held toggle chooses `playVideo()` or `pauseVideo()` from the observed state when the relevant method is available. The site button remains the fallback. A disabled button before dispatch keeps the original receipt alive until readiness or expiry, leaving the dispatch queue free between attempts. The hold leaves startup recovery and other controls available. Explicit Play and navigation supersede older held inputs. Failure, expiry or a changed player or track ends the hold without dispatching the relative input. A playback transition is confirmed against the dispatched player and track when known.

The player can confirm an initially unknown video ID if the API, queue position when known, and original media source match. The worker compares known video IDs when combining isolated metadata with MAIN playback state. A mismatched read is skipped for the live bridge and popup. If the tab closes before the IDs agree, the bridge receives the latest confirmed visible track metadata before the close notification. That update includes the track identity and artwork metadata. Playback time and control state wait for a matching observation.

Controls skip hidden or disabled duplicates. Missing timing, mute and queue-index observations do not veto playback. An empty or unreadable queue blocks navigation and initial cueing. A loaded track can still pause or resume. If Music reports UNSTARTED, Play and Toggle can start the loaded track once when the API is ready, the track ID is valid, the response supplies no conflicting ID and the media is paused with data available. Ads, ended media and media errors block this exception. The popup uses the same readiness check. Rating commands click once and check the expected state on the same track for up to 1.2 seconds.

A usable Play control can precede loaded media or a track ID in a cued player. This startup path requires a ready API in CUED state (`5`) and no known empty/unreadable queue. API readiness, UNSTARTED (`-1`) or an enabled button alone do not authorize it. Play/Toggle may start a cued player directly; Previous/Next first start it through the site's Play control, then wait for actual readiness before navigating. Loaded-track/media readiness continues to permit ordinary controls, including Play in UNSTARTED. Disabled controls and explicit unplayable responses still block startup. Initialization expiry reports `player-not-ready`; a dispatched control whose outcome is not observed reports `playback-unconfirmed`.

For Play/Toggle in UNSTARTED with an available track ID but no ready media, dispatch an explicit `playVideo()` request when the selected API supports it. A restored ID can precede media initialization, and the first request can be ineffective there. If the same ready API, valid track ID and queue position remain UNSTARTED with no ready media, allow at most three additional explicit Play requests, spaced by one, two and three seconds, within the original deadline. The same recovery applies while initializing Previous/Next before their one navigation click. Any observed progress, selection/API change, disabled control, error or superseding playback input permanently stops this recovery. Confirmation still requires observed playback; Toggle/navigation are never replayed.

If the player is already BUFFERING (`3`), explicit Play waits for observed playback. A Toggle issued during buffering uses `pauseVideo()` when a valid track ID and the selected API support it. If playback then starts on the same API, track and queue position, the explicit Pause can be retried once. A later playback input cancels that retry. Completion requires an observed paused state within the original deadline. Commands on loaded media and buffering players without an eligible Pause API keep the site-button path.

Pause confirmation normally requires PAUSED (`2`). Some loaded players report UNSTARTED (`-1`) even when paused. In that case the same loaded media source must have been playing at input time and must remain paused across observations spanning at least 240 ms. This exception never applies to a buffering input. A media-only player must report paused without having ended. ENDED and CUED do not confirm Pause.

After observed navigation, its first eligible UNSTARTED destination can start one such recovery sequence. A later target change cannot rearm destination retries. Replacing the player bar or API cancels navigation recovery. Before and after navigation, recovery stops if observed playback or buffering is followed by PAUSED. UNSTARTED also stops recovery when the same loaded media source on the same track is paused and has not ended. Each phase tracks its own observations. A destination initially observed as paused can still receive its initial Play if buffering after the click was on the original selection and a different track ID or queue position is now confirmed. Without navigation/restart evidence, recovery does not add retries or invent a successful navigation result.

### Extension credentials and page access

The background context adds the token to loopback requests. Firefox uses extension-origin IndexedDB for the token, port and last track. The Chromium service worker restricts local storage to `TRUSTED_CONTEXTS` on every start and waits for that restriction before reading tokens or making authenticated requests. The content script does not receive the bearer token.

Unpair removes the browser token only after server revocation or an HTTP 401 indicating it is already invalid; a network/server failure retains credentials for retry. The extension operates only on `music.youtube.com`; no Google login credentials or remote debugging port are needed.

### Volume and mute

Volume and mute commands use the site's own controls. The service worker executes a fixed function in the sending tab's top-level `MAIN` world to access the site's slider properties, set its value and dispatch its `change` event, or click its mute button. This lets YouTube Music apply its own volume curve and saved state.

Both desktop and compact sliders use a one-point step when controlled by the dial. Commands run in order, and the dial reads the site's displayed percentage through `aria-valuenow`, so manual site adjustments are also reflected. Missing controls leave playback volume unchanged. The existing `scripting` permission is used; no pairing token is passed into the page.

The bridge sends each adjustment once. It checks the active slider property and displayed percentage after 100 ms to catch delayed rollback. An intermediate step can be checked after 16 ms when the next adjustment is queued. If the next step arrives during confirmation, a per-write event on the same document can shorten the wait. A missed hint leaves the full wait in place. A nonzero target on an unmuted player also requires that neither the media nor the player API report mute. A pre-existing mute may remain in effect. The bridge never clicks mute to correct a failed adjustment.

Background tabs can delay even short timers by a second. While a volume command is outstanding, the worker can prompt the bound document to recheck elapsed time for up to one second. A timer prompt cannot shorten the settling interval, trigger a new command or bypass confirmation. Each operation removes its page listeners and stops the worker timer on completion.

An ignored unmute keeps the remembered percentage for an explicit retry only while the same media, track and gain remain muted. A rejected slider write preserves that percentage under the same conditions if the displayed value also remains unchanged. A confirmed adjustment discards it. If the muted slider already shows zero, another zero target completes without writing or discarding the original percentage. Restoration can use the remaining dispatch time up to one second, including a replacement slider and a second rounding. The sender’s earlier deadline still applies. The bridge watches for a second rounded render for 500 ms after the first confirmed value and allows at most two correction writes. Manual input cancels restoration. No correction runs after the command returns.

Chrome documents the separation between [isolated content scripts and the page's JavaScript environment](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#work_in_isolated_worlds).

Test-only `/__test/*` routes and deterministic PIN/port overrides are enabled only with `MUSIC_DECK_BRIDGE_DEV_TEST=1`. Do not set that environment variable for ordinary Stream Deck use.

## Player selection and state

The [responsive player controls](responsive-controls.md) select one visible player bar within the chosen Music document. A layout change triggers observation and can change which actions are available. Only an explicit command may open the compact menu.

### Player lifecycle

The plugin and the extension last-track cache prefer the installed Music app, then a playing candidate, then the active Music tab in the last-focused Chrome window. If those criteria tie, the previously selected eligible player remains selected. Periodic updates refresh its lease without changing the tie-break. The plugin uses a 90-second lease to accommodate idle throttling. Tab-close notifications remove the closed player, and authenticated browser polls reconcile tab IDs after browser or worker restart.

The worker waits for a closing tab's submitted HTTP request to settle before sending its close notification. A new selection in another tab can trigger that notification before unfinished page reads return. Each tab shares a single retirement operation and stops publishing when it begins. The worker retries a transient close failure once. If both attempts fail, the next publication carries the outstanding removals so the plugin retires old players before selecting a successor. A close notification can also recover the selected tab's last failed snapshot while the pairing and selection still match. See [protocol 1](protocol.md) for acknowledgement and compatibility. The content runtime stops observation and timers on page hide and resumes synchronization when the browser restores a cached page.

Legacy commands target the selected client, expire after five seconds and are delivered once through long polling or a sync response. Startup/update/alarm handlers reinject the guarded content script into open player tabs.

The last-track store keeps one confirmed title, artist, track ID, optional playlist ID, matching admitted raster, volume, mute, rating, Repeat, Shuffle and playback time under the local pairing. A title observed in the player bar can replace the record before playback. The store writes atomically, checkpoints position-only changes every ten seconds during playback and flushes on pause or disconnect. Late cover downloads update only their matching record. The renderer uses saved metadata when current track details are unavailable and saved control states when there is no live player.

The extension captures a visible player-bar title before checking the pairing or enriching the snapshot in the page context. The worker serializes bridge updates per tab and drops superseded snapshots that have yet to be sent. Closing a tab removes it from local selection immediately. If the selected tab's final read is pending, the popup keeps only display metadata until the result is known. A completed read can still confirm the saved song without returning the closed tab to the live list. Another selection or a cleared cache invalidates the closed tab's pending result and any queued publication.

The extension replaces one local profile record after each selected track change. The popup uses that record when live bridge and standalone players are unavailable. Every saved popup command includes the displayed song ID, either as the URL key or as a separate API ID. The worker checks the saved record before opening Music, then checks the live selection before delivery. The page checks the song again at dispatch. An unopposed startup URL may keep a restore waiting for confirmation. Only a confirmed ID can start a new restore or a Deck rating without a live player.

The popup and sync use one decision per tab and document. The isolated content script keeps a copy across worker suspension. The page ID protects replacement documents, and ordered writes prevent older observations from replacing newer ones.

The player must supply a video ID and a title associated with that ID. The visible bar title must match, as must any URL video ID. A bar label and a matching pair of IDs cannot prove the association on their own. Two songs can share a name and a later label can appear while the player still reports the preceding ID.

The page compares titles from `getVideoData()`, `getPlayerResponse().videoDetails` and every available queue row carrying the exact player ID. It ignores empty titles and unrelated IDs. After whitespace normalization the two player sources must agree with each other, as must all matching queue rows. If the player omits a trailing featured artist credit such as `(feat. Guest)`, the full queue title is accepted only when the primary bar title matches it exactly and the response ID does not conflict. For a queue title of the form `Prefix - Title`, both player sources must report the same short title and video ID. The selected row and its watch endpoint must share that ID, its full title must match the primary bar title, and its channel must match the player response. The artist must agree across both player sources, the bar and the first queue credit. Other differences between the player and queue block confirmation. The same lookup runs immediately before a rating or saved input without additional network requests.

Each document caches up to eight ID-specific titles or conflict markers, prioritizing the current song and unresolved corrections. A missing title can reuse an independent observation for that ID in the same document. A disagreement between sources invalidates the old title. An evicted ID needs new evidence. The cache stays out of persistent storage and bridge messages.

Only the matching document can report an empty record. A missing or failed read suspends ratings and restores without overwriting the page copy. The worker retains new title evidence and whether a player ID appeared in `storage.session` for this tab and page. Even after a restart it must read the original guard and merge those observations before confirming a song with a new rating epoch. If the missed evidence exceeded the cache limit, recovery discards older cached titles to avoid reviving an evicted correction.

If the isolated script fails to acknowledge a write, the worker sends the same record to the top-frame content script. Only an active receiver in the original document accepts this extension message. The worker withholds ratings and restores until a write succeeds and retries on the next observation. Both paths use the same in-memory page copy.

If both writes fail, the session holds the complete latest constraints without a rating epoch. This record supersedes the older page copy. During recovery it updates the session copy first, writes the page, then deletes the session copy. Ratings and restores wait for all three steps. Closing the tab also removes pending records. The session ends with the browser.

| Observation | Decision |
| --- | --- |
| No title or ID | Empty. Keep any prior confirmation as a comparison point. |
| First incomplete observation | Observe until the player bar and API supply the missing fields. |
| URL and API IDs disagree, or the known title for this ID contradicts the visible title | Block the disputed song. Consult only the current API ID's title, even after gaps, URL changes or intervening IDs. |
| No independent title for the current ID | Hold ratings and restores. Repetition, elapsed time and the number of label or ID changes cannot authorize a song. |
| Visible title matches the independently identified song and any URL ID agrees | Confirm the song and allow fresh rating requests. |

An unresolved observation immediately withdraws the rating and saved-song target. The same player can still handle transport, volume and available queue controls. The stores may show the title, cover and measured volume. A queue ready before the first song can also supply its observed Repeat and Shuffle values. These records cannot start a new saved command.

New tabs can identify the song by a watch URL, the player API or both. Saved popup commands wait up to ten seconds for the original selection. Saved Deck ratings use the browser command deadline. New tabs must retain their first continuous confirmation. On an already open tab a saved popup input starts with the confirmation observed at selection. Earlier song changes do not disqualify a fresh input. An observed conflict, a different ID or a lost confirmation cancels that restore even if the original song returns between retries. A provisional record cannot start a new restore.

The Deck and popup capture the saved artist when the user acts. Queued ratings share the first known credit, so a newer browser record cannot retarget a waiting request. The first credit may arrive late, including across a change in URL format. This renews the live epoch and preserves its direct predecessor for pending restores only. Losing or changing an observed credit cancels the restore.

The popup drops queued saved volume edits when the displayed artist changes. Standalone commands check the selection initially and again before activation and delivery. Intermediate deadline polls do not rescan every player.

Once the live song is confirmed, each saved popup command carries that selection's `trackEpoch` inside the extension. The page requires the live ID, visible title and continuous confirmation before applying the command. A stale URL cannot substitute for a missing player ID. Saved playback waits for completion in the original request so the isolated listener can check the selection throughout preparation. Previous and Next release the original song check at the navigation click so the intended destination can start.

The extension's observation model selects a candidate independently of profile storage. A repeated provisional observation can select the remaining player after a tab closes while retaining that player's richer confirmed fields.

## Display behavior

### Key feedback

The Play / Pause key displays a Pause image while the selected player is playing or buffering, otherwise a Play image. A fixed `MAIN`-world function reads the site player's playback/mute state before metadata sync; media-element state is the fallback. This avoids treating an inactive media element as the active player.

The Volume Dial uses confirmed volume and mute state, including the saved values while the player is unavailable. Its output cache sends changed frames and keeps the latest pending frame while a send is in progress.

The page reads optional controls independently. For example, when Music exposes a Repeat property that throws during rendering, the snapshot marks Repeat as unavailable and can still report playback and Shuffle. A failed readiness or playability check still blocks input. No failed click or write is retried by this fallback.

Repeat and Shuffle read the player's state in the page's main world. The worker advertises support and preserves delivery order. Confirmation requires an observed mode change or, for shuffle variants without a persistent toggle, an observed queue reorder. [Repeat and Shuffle capabilities](protocol.md#optional-repeat-and-shuffle-controls)

Without an eligible player the Play / Pause key displays Play. Play/Pause, Like, Dislike and Open keys hide default titles and clear previously pushed runtime text. Image updates are cached per visible key and reset when the key reappears; all instances follow the same selected player. The action retains its existing single manifest state and toggle command behavior.

### Current Track Dial

The Current Track Dial retains the `.trackdial` action UUID. Rotation moves to the previous or next song, and pressing or tapping toggles playback. The per-action `dialDisplay` setting selects `title`, `info` (default) or `artwork`. The `title` mode uses a wide text layout. The `info` mode uses the same YouTube Music heading and icon geometry as the Volume Dial's built-in `$B1` layout. Both text modes show the heading and include playback time when known. The `infoTitleMode` setting selects `truncate` (default) or `scroll` for both.

Artwork uses a 200 × 100 pixmap containing a raster-backed SVG: `artworkFit: height` (default) scales the original height to 100 px, while `width` scales the width to 200 px. The bundled `image-size` header reader supplies PNG/JPEG/WebP dimensions; the SVG explicitly sets the centered image geometry with the original aspect ratio and a fixed viewport for cropping. Text overlay settings are stored per action:

| Setting | Values and defaults |
| --- | --- |
| `artworkShowTitle` | Bottom native text overlay; default `false` |
| `artworkShowArtist` | Include artist; default `false` |
| `artworkArtistPosition` | `inline` (default) or `below` with two full-width rows |
| `artworkTitleBackground` | Black text backdrop; default `false` |
| `artworkTitleMode` | Native ellipsis (`truncate`, default) or grapheme-aware left scrolling (`scroll`) |

Scrolling uses the Now Playing key's 380 ms cadence and initial pause. The dial layouts receive a cyclic string and clip it to the text field width. Text, track identity and display mode changes reset the scroll position.

A separate centered 100 × 100 playback icon handles missing/pending artwork. Layout changes precede content updates through a per-instance queue. Cached images are resent only when the source, fit or layout changes; title changes update text independently. Volume Dial push and touch both toggle mute.

### Now Playing key

The Now Playing key keeps its native bottom-aligned title layer and existing `titleMode` setting. Per-key `showTitle` and `showArtist` default to true; `artistPosition` defaults to `below`, with `inline` combining both into one line. `titleBackground` defaults to false.

When enabled, a cached 144 × 144 SVG composites a black lower band behind the native text, using the cached album cover or bundled key image. One- and two-line variants are cached independently; hiding all text removes the band, and scroll frames update only the title. No browser permissions or extra metadata are needed.

Album artwork uses its measured aspect ratio, centered within the 144 × 144 key with black margins where needed. The same fitted geometry is used with and without the text backdrop; non-square artwork is not stretched into a square. The native key title remains a separate layer.

### Linked key artwork

All plugin keys can select individual or linked artwork. The SDK adapter supplies a device ID and key coordinates for visible physical keys. Automatic groups use eight-way adjacency. Keys with the same group name join across gaps on the same device. Each group shares a proportional width or height fit. A fixed 144 × 144 viewport clips each key's part. Empty cells retain their positions and produce no output. The SDK supplies row and column counts without physical spacing. Optional horizontal and vertical gap percentages increase the pitch between viewports. Key removal, device disconnection and settings changes schedule another paint. [Elgato device events](https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin/#devicedidconnect)

The inspector's linked artwork editor owns fit and gap inputs and their pending edits. The controller retains the latest group values changed through those inputs for each displayed action. Host settings events can still update unrelated fields.

Artwork modes clear the native title and show the cover on its own by default. A transparent action icon can be placed in any of nine positions. Key presses retain their original commands. Cover and geometry variants are cached so unchanged settings do not rebuild or resend the same image.

## Command delivery

### Browser command delivery

The extension service worker maintains one authenticated browser-wide long poll independently of player tabs. Modern connections suppress per-tab HTTP long polls so they cannot consume the browser connection pool and delay authentication checks or command acknowledgments. A 404 from an older plugin enables legacy per-tab polling; metadata continues through periodic sync in both cases. Transient browser-channel failures retry after one second; authentication rejection requires pairing recovery.

Open focuses a selected window or creates a Music tab. Other commands require an exact match or a permitted restoration. Without an identified target, multiple candidates produce `target-ambiguous` before focus, injection or input. With no tabs, Deck transport and volume can open Music even if the previous tab's close notification is late. A changed bound document produces `player-changed`. The worker allows up to 30 seconds for startup within the original request lifetime. A newly opened playback request means Play, keeping an already resumed track playing. Existing selected players retain their normal toggle/control behavior. The existing host permission allows querying matching tabs without a broader `tabs` permission; see the [Chrome Tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#permissions).

Browser inputs remain in an ordered, bounded queue for at most 45 seconds, including browser startup. Only duplicate Open requests coalesce. After two seconds, an undelivered paired request can launch the selected browser from a fixed Windows installation path without a shell. Legacy credentials and unpaired Open use Chrome. With stored pairing credentials, native startup passes no URL: the extension selects an existing player or creates the missing music tab after authentication. Without stored credentials, native opening uses the fixed music URL and cannot execute functional inputs. A reported missing extension credential record suppresses automatic launching until authenticated communication resumes.

Local dispatch budgets, contact grace, player freshness and startup delay use elapsed time. At delivery the plugin sends the remaining budget and the elapsed time it held the current poll. If the wall clock changes during that poll, the worker charges both network legs and local delay after subtracting the measured hold. The original input age still counts. The worker then anchors the deadline to the bound document's elapsed clock. The isolated reader and MAIN share that clock through dispatch and confirmation. Poll and document wall gaps of 30 seconds or more expire the request. Older senders and readers without timing samples retain absolute cutoffs. Launch and delivery still check expiry when a timer callback runs late.

Each concurrent poll can include an ephemeral worker ID. A worker change or an interrupted poll isolates outstanding deliveries. Older listeners use a gap in authenticated contact, even if status or sync arrives before the first new poll. The service keeps one disconnected batch until its original deadlines for late replies by ID. Those deliveries occupy no active slots, cannot absorb a new Open and cannot change error history.

The three-second contact grace period counts from the latest authenticated contact or command delivery. Inputs waiting for the same poll share one launch decision even if a previous command's result arrives between them. A final acknowledgment, status check or player update can renew each wait only within its original live dispatch window (one second for volume or mute, two seconds for other controls). When several timers are due, the service checks all waiting inputs against one snapshot of the latest contact and the current time. This keeps callback order from deciding which input can cross the gap. A 250 ms timer tolerance accommodates scheduling delay. The oldest remaining fresh input determines how much of the launch delay has elapsed. Repeated Open inputs share the original result while contact continues.

When a new worker reports exactly one restored Music tab, queued Deck transport and volume controls can bind to that tab even before the native launch timer fires. If the browser reuses a tab ID, this also covers inputs arriving while the registry still holds the previous worker's snapshot. Player updates include the ephemeral worker ID so a publication that precedes the first poll keeps its document binding. When the worker reconnects on its own and the first delivery is Toggle, the extension compares the injected document ID with `resumeFromPageId`. A different document receives Play. The same document keeps Toggle.

Chromium can replace a tab when discarding it to reclaim memory. The worker retires the old player on `tabs.onReplaced` and remembers up to 64 replacement pairs. For up to 45 seconds, a Deck transport or volume command targeting the old ID can wake the exact replacement if it is still discarded and matches the Music URL. The same wake path works for a discarded tab that retained its ID. The extension pins the document returned by injection for retries. An unrelated tab cannot substitute for a missing target. Popup actions, ratings and queue controls keep their existing targeting rules.

While the first startup input awaits a receipt and no track is available, subsequent Deck inputs keep their startup window. During injection retries the worker rechecks authorization about every 1.5 seconds so the bridge can distinguish a loading tab from a disconnected browser.

Delivered requests never trigger native fallback. The content script acknowledges execution by request ID, caches completed IDs and explicitly distinguishes not-ready from failed/ambiguous execution. Not-ready responses and Chrome's definite missing-receiver errors are retried; the latter can occur when navigation replaces the document after script injection. Ambiguous lost execution replies are never replayed. Pairing changes clear the queue; the worker rechecks credentials before executing after a wait. Old extensions retain their player-queue controls. Without paired extension credentials, native opening cannot complete functional inputs.

### Playback confirmation

The fixed top-frame `MAIN` function implements the [dispatch/confirmation policy](#command-dispatch-and-confirmation). A restored title or enabled button alone does not establish readiness. After dispatch, confirmation waits up to ten seconds within the original deadline; ambiguous results do not replay a click. Browser autoplay restrictions are not overridden.

Previous may restart the same song. At its beginning, an unchanged ID/position with no seek event provides no navigation evidence even while playback remains healthy. The result stays `playback-unconfirmed`; neither queue/history absence nor successful movement is invented. See the [comparison procedure](troubleshooting.md#command-warnings--버튼-경고) and [scoped evidence](verification/runtime.md#previous-at-the-beginning-of-a-restored-selection).

### Song ratings

Like and Dislike capture the confirmed song and its live `trackEpoch`. The epoch changes when a confirmation is lost and regained, even on a return to the same song. It stays out of saved records. The content script checks the epoch, ID and labels before dispatch. With no live player the Deck may capture the saved confirmed song ID. It cannot borrow that ID for an unresolved live player.

Before opening or activating a tab, the extension compares a saved Deck rating or playlist-bound startup request with its local saved ID or playlist. A missing, display-only or mismatched record blocks delivery. Once the document is pinned, a rating awaiting evidence allows transport and volume commands through while maintaining rating order on that tab.

A URL-less player carries its API ID alongside the title and artist key. Saved popup controls and Deck ratings may switch between the two key formats on restoration. The saved ID must match the confirmed player and any current URL ID. A title match alone cannot authorize a rating. Live inputs keep their original key and selection constraints.

In the same task as the click, the top-frame `MAIN` function checks the live API ID, current URL ID when present, visible title and any API title. Without a fresh title the click requires a synchronous confirmation from the isolated script for the original selection. A missing API ID permits a bounded retry only before the click.

For ratings, saved inputs, Repeat and Shuffle the content script registers a listener with a random event name for the duration of the request. Before dispatch, `MAIN` checks that selection synchronously using the cancelable event. Only the active listener for the original epoch calls `preventDefault()`. An unanswered event stops the click. The event has no song data or epoch, triggers no command, and the content script removes the listener when the request settles.

After the expected change, a read-only check confirms that the ID still matches. An absent ID leaves the result unconfirmed. A different ID rejects it. Neither outcome repeats the click. Music can render the next rating before the next title. A Dislike in the same mutation batch must precede a change of song labels and still pass the ID check. An immediate skip can therefore leave a real Dislike unconfirmed. After Previous, Next or Dislike, popup ratings wait for a fresh snapshot from the displayed source.

If neither source supplied an ID at capture, the popup disables both rating buttons and the Deck rejects the input. An ID learned later can authorize only a fresh input. The site handles rating persistence and cancelling a repeated rating.

### Queue targets

The popup and Deck keep the observed playlist ID with the saved song and carry it through delivery. The popup reopens the saved video using its URL or API ID and includes its playlist when known. An API-only song can acquire a URL key on reopening. The popup verifies the ID before dispatching with that live key. A change of playlist clears inherited Repeat and Shuffle values.

Live Repeat and Shuffle follow the selected player across song changes when both the playlist ID and its document-local epoch match. Each observed loss or replacement of a known playlist changes the epoch, including a departure followed by a return. Without both fields, the displayed track key and any available song confirmation constrain the input. Ratings and saved commands always keep their own song checks.

Navigation events and direct reads sample the playlist from the URL. DOM changes schedule a fresh snapshot. A temporary title change, album redraw or hidden control carries no independent evidence of a playlist change. A change that occurs and reverses between observations can go undetected.

A cold input may acquire its first playlist while Music loads. For a newly created tab, the Deck and saved popup use the document's first selection. On an existing tab, injection captures the current selection and page ID before the first startup message. An earlier binding from the sender takes precedence across delivery and readiness retries.

After opening a menu, the first readiness check runs on the next animation frame or after an 80 ms timer if rendering is suspended. The page rechecks the selection and player while waiting for a menu, immediately before dispatch, during confirmation and before cleanup. A switch after dispatch returns `player-changed` without repeating the click or closing a replacement menu.

A short gap between polls preserves the original tab binding for Repeat and Shuffle. If that tab vanishes during the gap, the plugin reports `player-changed` even when a different tab shows the same playlist. A reconciled restart with one replacement tab can bind to that tab only with a captured playlist ID, checked again on the destination. A cold input with no previous player or a restart with no Music tab can still start Music. When the URL supplies no playlist ID, a cold input cannot verify queue identity across a restart.

## Bridge lifecycle

### Connection status

The session distinguishes unpaired, missing credentials, protocol blocked, offline, listening and contact grace. Only an active poll or the three-second grace period counts as online. The inspector refreshes each second. Failed browser inputs provide bounded reason codes in the inspector and SDK log, without recording tokens or page contents. An expired input waiting for the next poll reports `command-timeout`. A matching recovery clears the active warning and preserves the recent error record.

### Port lifecycle

Port `17864` is the default and both components accept integers 1024–65535. Startup and live changes share one serialized listener lifecycle. Repeated startup reuses an active listener. On a live change the plugin binds the new port, persists it and notifies clients. A shared retirement path gives old listeners a two-minute grace period, including after a failed attempt to reuse one. Chrome saves an explicit port response in the management operation and follows passive port announcements in the bridge client. Either component can be configured manually when its peer is offline. The listener is bound to loopback.

### Artwork downloads

Artwork downloads validate the HTTPS host, each redirect, content type and a 2 MB limit. The artwork store tracks in-flight promises per source URL, deduplicates overlapping requests and only updates the selected cover when its download completes. `/status` returns a `coverStatus` code: `missing`, `blocked`, `ready`, `downloading`, `waiting` or `failed`. The Chrome popup translates these codes using its selected UI catalog; unknown codes use the localized waiting message. See [privacy](../PRIVACY.md) for the allowlist and data lifecycle.

## Plugin identity

The plugin UUID is `io.github.minjungw00.musicdeckbridge`; action UUIDs append an action name, such as `.nowplaying` or `.volume`. The package folder is `io.github.minjungw00.musicdeckbridge.sdPlugin`. Authentication and port configuration are stored under `%APPDATA%\MusicDeckBridge`.

See [release checks](development.md#release-checklist) for distribution requirements.
