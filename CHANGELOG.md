# Changelog

## 1.4.0-dev

- Allow Play and Play/Pause to start an already loaded, identified track when Music reports it as unstarted and the queue is empty or unreadable. Previous and Next still wait for the queue.
- Show hidden player controls before input and use the restriction observed at dispatch when the layout changes during a Deck command.
- Prevent duplicate Music tabs when the browser withholds site access. The popup and Deck settings explain how to grant access without pairing again. Once the browser confirms access, the warning clears and the recent error stays marked as recovered.
- Report Music and local server permissions separately in copied diagnostics. When a connection fails and the browser reports no local server grant, the popup suggests checking access to `127.0.0.1`.
- Require an independent title for the current song ID before allowing Like, Dislike or saved-song restores. Playback and volume remain available even if Music never supplies a matching title.
- Withhold ratings and saved controls if the player, response or queue disagree on the title for a song ID. Handle delayed queue selection, repeated titles and rapid skips without inferring song identity from the number of changes.
- Recover interrupted reads and writes after a background restart using temporary browser session storage. Check the selection again immediately before a rating click, even when Music returns to the original song.
- Allow a saved popup command to wait for a delayed player ID or title. Cancel if the confirmed song changes before dispatch, even if the address bar still shows the original song.
- Keep the popup and Stream Deck in agreement when a tab closes during a song change. Withhold saved controls until the last check confirms the song, and discard late results after another tab takes over.
- Retire a closed player before saving the next tab's song, even when the old tab's final read is delayed. Allow a saved Deck rating when the same verified song reopens with or without its ID in the URL.
- Check the displayed song before reopening Music and again before applying saved commands. Leave the last track visible when its ID is uncertain and keep Open YouTube Music available.

- Wait for a fresh popup selection after Previous, Next or Dislike before enabling ratings.
- Check the player ID before and after Like or Dislike, even if the address bar omits it. Keep the previous ID for comparison during a metadata gap. A Dislike shown before the next title still needs to match the song ID.
- Reopen a saved track with its playlist even if only the player API supplied the song ID. Cancel Repeat and Shuffle if the playlist changes during restore or while the compact menu opens.
- Refuse ambiguous Music tabs. Keep Repeat and Shuffle from moving to an unrelated tab when the original closes between polls.
- Apply the last contact to all eligible inputs when multiple reconnect timers run late.
- Separate reconnects and native launches from command completion. Report expired waiting inputs, keep disabled-control diagnostics and ignore late launch failures after delivery.
- Measure local command time with a monotonic clock and check expiry before launching or delivering after sleep.
- Wake a discarded Music tab on the first Deck playback, navigation or volume input when Chromium replaces its tab ID.
- Keep Deck inputs working when the browser reuses a tab ID and the extension reconnects before the first player update. Keep the document binding when the new worker has already published the player.
- Stop Previous and Next recovery when the site pauses during buffering, including when the same loaded track reports an unstarted state. A new track can still start if the previous track was buffering. Confirm Pause across temporary startup states.
- Detect unexpected mute and delayed slider rollback after volume changes. Check the intermediate steps of a queued dial rotation without delaying every step for a second render.
- Release local ports and pending commands when the Stream Deck host disconnects. Release pending command slots when the browser reconnects first, including when an earlier Open lost its reply.
- Keep fresh Deck inputs in order when the last command result or player update arrives between presses during browser shutdown. Discard expired inputs and request at most one browser launch for the remaining inputs.
- Recognize a single restored Music tab even if the browser reconnects before the launch timer fires. The first Play/Pause press resumes a newly restored page without pausing music that already started.
- Restore the exact slider value after a bridge mute and unmute when the player and gain are unchanged, including across layout switches and delayed slider updates. A new manual adjustment cancels restoration.
- Keep the original level when the site ignores unmute, rejects an adjustment or already displays zero during mute. Wait for late rounding before applying the next dial step.
- Report rejected volume changes and use the displayed percentage for subsequent adjustments and mute cycles.
- Verify that the media actually changed mute state even when track or volume information is unavailable.
- Support mute and unmute while the compact player menu is closed.
- Recheck the original tab, page and song before sending popup, Repeat or Shuffle commands when background updates are delayed.
- Require the browser to acknowledge Stream Deck commands even when a new extension reports player state before its first command poll.
- Use an explicit Pause when the player and media agree playback has started. Distinguish Pause and Play button clicks in diagnostics.
- Clear redeemed PINs while another browser is offline. Clear related key and dial warnings on recovery, allow buffering before playback confirmation and distinguish volume directions.

- Show the most recent Stream Deck failure across all paired browsers in every key and dial's settings, with the browser, time, action, error code and recovery steps.
- Mark the record as recovered after a relevant successful command in the same browser. Autoplay errors require confirmed playback. The record can also be cleared manually.
- Keep the setup selector the same width across browsers and show PIN instructions for every browser, including Firefox.
- Keep one pairing and last track per browser. Switch the control target for all Stream Deck keys and dials without entering another PIN.
- Start browsers in their own installation directories so they do not hold the Stream Deck plugin folder open during removal or updates.
- Open the Chrome Web Store listing in the Chromium browser selected in Stream Deck's setup guide, independently of the paired browser.
- Show the paired browser in Stream Deck, distinguish an idle connection from lost credentials, and explain installation, browser switching and Firefox autoplay permissions.
- Add local Firefox submission checks and an explicit unlisted signing command. Regular development builds still produce an unsigned ZIP.
- Remove the large empty space on the right side of the Firefox toolbar popup.
- Allow Pause and Resume on loaded tracks when queue or optional player reads fail. Skip inactive duplicates and verify the resulting Like or Dislike state without a second click.
- Add localized diagnostic copying with separate bridge and standalone failures.
- Add Windows launch paths for Edge, Brave, Vivaldi, Opera and Firefox and an unsigned Firefox development package.
- Respect a pause in YouTube Music while confirming an ambiguous Previous or Next. Wait for an available navigation button before starting playback and keep accepted retries in the original document.
- Record button availability, queue readiness and retry counts for playback failures when available. Keep command errors on the Stream Deck action that sent them.

## v1.3.0 — 2026-11-29

- Add Repeat and Shuffle to Stream Deck and the Chrome popup. The popup supports both paired and standalone control, and the buttons reflect the player's confirmed modes.
- Add a Song name mode to the Current Track Dial alongside Icon + song name and Album artwork. Its text modes use the Volume Dial's YouTube Music heading style, and the playback icon matches the volume icon's size and position. Both text modes support truncation and scrolling.
- Use transparent icon backgrounds on the Volume and Current Track touch-strip displays.
- Add individual and linked album artwork for all plugin keys. Artwork is displayed on its own by default, with an optional transparent action icon in nine positions. Linked layouts preserve diagonal positions and empty cells, offer proportional width or height fitting, and can compensate for measured gaps between physical keys.
- Let the Now Playing key show the song title and artist with its Icon, Album artwork, or Linked album artwork display. Existing profiles retain their display choices.
- Arrange the Chrome popup in three edge-aligned rows for transport, ratings and queue controls, and volume.
- Keep Open YouTube Music below the volume row in the Chrome popup. Style the connection settings toggle as a matching button with a distinct expanded state, and add icon buttons for Marketplace installation and opening Stream Deck.
- Keep the latest track confirmed by the YouTube Music player, including restored selections before playback. Stream Deck retains artwork, volume, mute, Repeat, Shuffle, rating and the last observed playback time for display. The Chrome popup retains one track in its profile and can reopen YouTube Music and control the same track after its tab closes.
- Place Chrome connection and port settings first while Chrome is disconnected.
- Recognize the installed YouTube Music window in `minimal-ui` mode and prefer it over regular browser tabs.
- Send an explicit Pause during initial buffering when supported, with one retry if the same track starts playing. Explicit Play waits for confirmed playback during buffering, and diagnostics distinguish missing results from player confirmation failures.
- Confirm each Play/Pause result before applying the next queued toggle. Use explicit Play or Pause when the player supports it, and keep volume and queue controls available during the wait.
- Keep queued playback inputs during safe readiness retries and verify that playback results and synchronized state belong to the captured track.
- Confirm resumed playback when the original media acquires its video ID. Preserve the visible track when a tab closes during a player transition.
- Keep failure alerts on the original Stream Deck action and skip scrolling updates when both track text lines are hidden.
- Refresh Chrome's last track when a remaining tab becomes selected. Preserve linked artwork fit and gap edits across delayed host settings updates, and save explicit Chrome port changes once.
- Keep the selected YouTube Music tab steady during background updates. Prefer the foreground tab when the players have equal playback priority.

## v1.2.0 — 2026-11-14

- Add Open YouTube Music to the empty Chrome popup. Open a missing tab or focus an existing tab/app without PIN pairing; coalesce repeated requests and report failures in all supported UI languages.
- Separate popup volume editing/coalescing from connection and player wiring; retain captured command routes and discard queued edits on popup closure.
- Encapsulate per-key volume feedback timing/confirmation and separate localized device captions from rendering, retaining existing command and display behavior.
- Share artwork URL admission across metadata extraction, standalone/popup display and plugin downloads; apply the existing credential/port restrictions consistently at extraction. Verify popup dependencies from the actual HTML script graph.
- Retarget the unreleased 1.1.4 development work to 1.2.0 at maintainer request.
- Add a popup player with cached album artwork, track/artist, observed play/pause and like/dislike state, Previous/Next, rating, mute/unmute and an absolute 0–100 volume slider. Connected control uses the existing authenticated command channel. Bind requests to the displayed player/track; keep Pause available during pending navigation.
- Remove baked corner rounding from device key/state backgrounds; retain the brand/store marks and circular popup presentation.
- Match the Mute key to the Volume Dial: show the volume icon while unmuted and the mute icon only for confirmed mute state.
- Add Volume Up / Down keys with matching speaker +/− artwork and independent 1–5 percentage-point steps (default: 4), reusing the existing volume command channel and immediate settings preview.
- Add per-key volume-number and percent-sign settings with a 0–3 second duration slider in 0.1-second steps (default: numbers on, percent sign off, 2 seconds). Wait for command success and a fresh player snapshot, then briefly replace the pressed key's symbol with the reported number. Zero keeps the icon; repeated inputs renew the interval and live settings retain concurrent volume-step edits.
- Reuse the exact Stream Deck PNG icons, including playback, rating and mute states; show only their circular area and give rating buttons the same layout as transport buttons.
- Group connection settings in a collapsible section, align PIN/port guidance under matching headers and add explicit Stream Deck connection headers. Place the optional plugin guidance above PIN pairing.
- Preserve popup bottom spacing when expanded connection settings exceed the popup height.
- Give the popup root an explicit dark background and width, remove the redundant height constraint and use a narrow dark scrollbar. Remove the final paragraph's extra bottom margin to match the outer padding.
- Show pending feedback only on the selected popup control and retain unchanged rating/mute icon sources during refreshes.
- Support standalone popup control through the same Chrome playback/volume engine without another server or token; keep the healthy paired bridge path and normal state synchronization after reconnection. Do not automatically resend failed commands through another path.
- Add companion-component store installation links to the Stream Deck property inspector and Chrome extension popup, with English and Korean setup guidance for Stream Deck control.
- Group the extension installation and PIN buttons under Connection in the Stream Deck inspector, with the generated PIN below its button.
- Refresh translated inspector labels on first open, including checkboxes with no saved value; opening settings no longer needs an input before Korean descriptions appear.
- Refresh cached dropdown options after translating the inspector, retaining their saved/default selections.
- Add UI catalogs for all eight official Stream Deck languages: English, Korean, Simplified/Traditional Chinese, Japanese, Spanish, French and German. Cover inspector options, action descriptions, device captions and Chrome popup/status UI; keep customer-support and legal-notice language commitments separate.
- Refresh the extension popup's track and connection status every second while visible. Keep action feedback separate, skip overlapping polls and pending management actions, and stop polling when the popup closes.
- Tag the links with `utm_source=streamdeck_plugin` or `chrome_extension`, `utm_medium=referral` and `utm_campaign=companion_setup`. Chrome store attribution is supported; Elgato UTM reporting remains unverified.

## v1.1.3 — 2026-10-29

- Fit non-square Current Track key artwork proportionally with centered black margins, including title-backdrop variants.
- Confirm track movement or a same-track restart and destination playback before acknowledging Previous/Next. Preserve restart evidence through delayed playback and observe state without waiting for an unsettled site promise.
- Recover an ignored Play request during restored-player startup or an observed UNSTARTED navigation destination. Retry explicit Play at most four times per sequence within the deadline; stop on progress, selection/player changes, errors or superseding playback intent. Never replay Toggle/navigation.
- Separate ordered dispatch from outcome confirmation, with optional bounded concurrent delivery, so an older Previous result cannot block later controls or resume after Pause. Legacy peers retain serial behavior.
- Distinguish initialization failures, ambiguous outcomes, autoplay blocking and site/media/script errors. Retain only bounded diagnostic phases/codes, input/failure state, action/API source, activation flags and retry count.
- Separate playback from volume controls and organize observation, diagnostics, event lifecycle, recovery, dispatch and confirmation into helpers inside the serialized MAIN entry point.
- Update SDK to 3.0.3 and CLI to 1.10.3 while retaining Node.js 24. Scope a Zod 4.6.7 override to utils 0.6.1 for GHSA-mrhx-c7xc-m3w5, with option-schema and bounded-array regressions. Update the CLI's locked fast-uri from 3.1.8 to 3.1.9 within its existing range.

## v1.1.2 — 2026-10-18

- Serialize extension pairing, unpairing, port changes and management reads through server responses and local persistence; failed operations allow subsequent requests to continue.
- Ignore superseded popup responses and retain newer port edits when startup reads or save responses arrive late.
- Preserve compatibility diagnostics, protocol blocking and pending commands when saving replacement pairing credentials fails.
- Coalesce unsent dial feedback into the latest frame while preserving layout-before-content order; retry failed/skipped frames and discard pending content when an action disappears.
- Wait for every overlapping tab-state request before sending its close notification, including when individual requests fail.
- Serialize bridge startup and port changes; reuse an active listener on repeated startup and retain the port-change grace period after persistence failures.
- Reattach player DOM observation after each cached-page restoration, alongside periodic synchronization and command listening.
- Retry failed/skipped SDK image/title outputs on the next repaint and serialize pending field updates so older sends cannot replace the latest state.
- Deduplicate overlapping album artwork downloads by source URL and retain independent pending status when tracks change.
- Separate the plugin into domain policies, application services, transport/storage adapters and presentation modules. Model browser command delivery with explicit states and preserve ordered one-shot delivery.
- Split the Chrome worker into bridge-client, browser-channel, management, player-sync, message-router and page-control modules. Use the real worker import graph in fixtures and include its modules in packaging checks.
- Separate content metadata/execution/lifecycle and inspector translations/volume editing state; load every content module through the same manifest list during reinjection.
- Isolate integration tests with temporary ports and bounded child cleanup, allowing four test processes.
- Reuse the presentation API directly in rendering tests and offline previews, replacing source-text extraction.

## v1.1.1 — 2026-10-18

- Keep the English/Korean popup action buttons on one line with equal widths, explicit typography and consistent heights; shorten the English status button to “Status”.
- Show the existing main icon beside the Music Deck Bridge popup heading.
- Add an offline rendering-preview generator for the English/Korean popup and Stream Deck + layout with sample track metadata and selectable display states.
- Select the English/Korean popup images and actual Stream Deck capture as official product media; balance the capture's outer margins without changing its UI pixels.
- Publish source/Chrome version 1.1.1 and Stream Deck version 1.1.1.0; retain protocol 1, existing permissions, pairing and profile settings. See the [installation investigation](docs/verification/installation.md) for the Explorer-handle failure and successful retry; no installer code fix is claimed.

## v1.1.0 — 2026-10-18

- Add Open YouTube Music, Like and Dislike keys. All controls can open a missing player and complete the original input after readiness; reuse existing tabs/apps and preserve command order.
- Recover Chrome connections after extension updates/reinstallation and distinguish retained credentials from a currently connected extension. Keep authentication, ports, UUIDs and profile settings intact.
- Reflect confirmed browser playback in separate Play/Pause icons, and confirmed mute state on the Volume Dial. Wait for actual player readiness and observable playback/track effects before acknowledging commands.
- Rename Track Dial to Current Track Dial without changing its UUID. Rotate for previous/next; press or touch for play/pause. Volume Dial press and touch both toggle mute.
- Add per-dial information/artwork modes, proportional width/height fitting and full-width scrolling. Offer title visibility, optional artist below/inline placement and optional text background.
- Add matching song/artist visibility, artist placement, background and text-mode options to the Now Playing key.
- Introduce explicit protocol range negotiation with separate plugin/extension identities, legacy-v1 support, precise update guidance and recovery using existing credentials.
- Refresh action artwork and popup colors to match the main magenta icon, and include the supplied project thumbnail in README. Hide default titles on Play/Pause, Like, Dislike and Open keys.
- Separate development build identities from release numbers, add browser/Qt/SDK compatibility regressions and retain dated verification records.
- Publish source/Chrome version 1.1.0 and Stream Deck version 1.1.0.0; retain protocol 1 and existing permissions/storage paths. The unpublished 1.0.2 candidate is superseded by this release.
- Record [maintainer-completed device, Chrome and retention/rollback checks](docs/verification/runtime.md#earlier-behavior-confirmation). The installation conflict was not reproduced at that sign-off; no cause fix was claimed. Protocol behavior passed local automated/Chromium fixtures; DRM and store approval remained separate.

## Historical v1.0.2 candidate — not published, superseded by v1.1.0

- Show Play when paused and Pause while playing, following confirmed player state, including changes made in Chrome. Show Play with an offline title when no player is available.
- Align all seven action families and the popup palette with the magenta play-disc identity; retain monochrome action-list icons. Add the supplied project thumbnail to README. Candidate assets remain separate from fixed public/submitted v1.0.1 packages.
- Align source/Chrome at 1.0.2 and Stream Deck at 1.0.2.0. Preserve UUIDs, authentication, shared port, protocol and configuration paths.
- Record failed root-rename updates and later successful developer/normal-mode retries. No installer code fix, universal developer-mode requirement or universal manual-stop requirement was established. Controlled comparisons and installed-file checks are consolidated in the [installation investigation](docs/verification/installation.md).
- Record maintainer-confirmed operation of plugin 1.0.2 with Chrome extension 1.0.1 after a successful retry. Chrome 1.0.2 operation and detailed retention/rollback were outside that report; later evidence is recorded separately in [runtime verification](docs/verification/runtime.md#maintainer-confirmation).

## v1.0.1 — 2026-10-17

- Introduce the reference-inspired magenta disc, rounded white play triangle and paired sound waves, shared by Stream Deck and Chrome. Use gradients in large icons and flat, simplified toolbar artwork; keep the existing seven action icon families.
- Validate brand PNG sizes, RGBA/transparency, palette, small-size play triangles, manifest references and packaged icon bytes.
- Document the brand palette, icon history and reproducible generation; record the maintainer-reported v1.0.0 Release installation and manual verification. The 0.5.1.0 → 1.0.0.0 transition succeeded after removing the old plugin files and reinstalling, rather than installing over them.
- Document recovery and plugin-folder replacement when Stream Deck rejects a package install over existing files. The first 1.0.1 candidate was rejected by the host installer; restarting restored the old version. No runtime change is attributed to this installation failure.
- Align package/Chrome versions at 1.0.1 and Stream Deck at 1.0.1.0. Preserve plugin/action UUIDs, playback and local protocol code, PIN authentication, ports and settings formats.
- Record the maintainer's normal-operation confirmation for the revised 1.0.1 draft after the corrected installation guidance; preserve the failed install-over-existing result and distinguish unreported detailed retention/device checks in release readiness.

## v1.0.0 — 2026-10-17

- Publish the first GitHub Release with prebuilt Stream Deck and Chrome packages; align source/Chrome versions at 1.0.0 and the Stream Deck manifest at 1.0.0.0.
- Generate SHA256SUMS.txt for the two release assets, reject missing/empty/stale or unexpected assets, and verify downloaded checksums again before attaching only the intended files to a draft release.
- Identify development artifacts by platform and full commit SHA; include source/run metadata, SHA-256 checksums and download guidance while retaining both OS and PR checks.
- Document Releases, Actions, source and future store installation in English/Korean, including package-only setup, updates, source switching and separate store availability.
- Replace the SDK integration test's manual WebSocket framing with a pinned `ws` server, verify normal closure before stopping the plugin, and include socket/process diagnostics on failure.
- Return album art status codes from the bridge and translate them in the Chrome popup's English/Korean catalogs.
- Honor multiple Track Dial ticks in both directions, capped at five skips per event; ignore invalid tick counts.
- Move Stream Deck registration, seven action handlers and rendering to the official SDK 3.0.2, bundled into a standalone executable.
- Validate and package Stream Deck installers in Linux/Windows CI using the pinned CLI; upload both component packages.
- Revoke server authentication on Unpair, reject old command polls on unpair/re-pair, and clear previous player state/commands.
- Restrict Chrome local storage to trusted extension contexts before token access; preserve credentials for retry if server revocation fails.
- Use Music Deck Bridge consistently in the popup, with localized service descriptions.
- Replace unverified artwork with reproducible geometric project icons and include SDK/runtime license notices.
- Add English/Korean store copy and a manual release evidence checklist. Store approval and device/DRM verification remain tracked separately from the GitHub release.
- Organize the Stream Deck plugin and Chrome extension in one repository.
- Adopt the Music Deck Bridge name and `io.github.minjungw00.musicdeckbridge` plugin/action UUID prefix.
- Align component versions and move Chrome popup translations into en/ko message catalogs.
- Add project documentation, licensing, CI and packaging tools.

## v0.5.1

- Replace the volume slider with a native HTML `input type="range"`, styled to match the SDPI layout, following the approach used by Elgato's Discord plugin. Keep the 1–5% range.
- Read `event.target.value` directly on `input` and immediately send the selected value to the plugin.
- Explicitly save the value through `streamDeckClient.setSettings` on `change`, preserving other action settings.
- Prevent delayed `didReceiveSettings` messages from overwriting the slider value being edited.
- Adjust volume and mute through YouTube Music's own controls, keeping the site's desktop/compact sliders and saved volume in sync. Preserve exact 1–5 point dial steps and command order during rapid input.
- Display the site's volume-slider percentage on Stream Deck and reflect manual volume changes made on the site.
- Show the volume percentage without a Volume label on the volume dial display.
- Use **YouTube Music × Stream Deck** in the extension popup without restricting its heading to the + model.
- Store authentication and port configuration in `%APPDATA%\MusicDeckBridge`.
- Remove automatic data migration, the dedicated Pairing PIN action and its assets, and outdated internal identifiers.

## v0.5.0

- Send volume slider changes to the plugin immediately and prevent delayed settings messages from replacing the most recently selected value. Keep 1–5% per tick, defaulting to 4%, with persistence handled by the SDPI component.
- Add a shared, configurable local server port to every key/dial action and the Chrome popup. The default is `17864`; accepted values are integers from `1024` to `65535`. The bind address remains `127.0.0.1`.
- When paired, changing the port in Chrome updates both the plugin server and extension. All Stream Deck actions share the same port.
- Persist the port in `%APPDATA%\YTMPWADeckBridge\config.json`, keeping authentication separately in `auth.json`.
- Retain the existing port if the new port is occupied or the configuration cannot be saved, and display the error.
- Keep the previous listener for up to two minutes and notify connected extensions of the new port. Stopped or sleeping Chrome instances may need their port matched manually.
- Reuse the extension's `http://127.0.0.1/*` permission without requesting new browser permissions for each port.

## v0.4.0

- Scroll both the song title and artist independently when **Scroll left** is selected. Short text stays fixed; **Truncate** applies to both fields.
- Apply an explicit dark theme to fix unreadable settings text. Bundle Elgato's sdpi-components v4.0.1 locally, sourced from the provided Elgato ChatGPT/Codex plugin, using `sdpi-item`, `sdpi-select`, `sdpi-range` and `sdpi-button` without a CDN.
- Follow the Stream Deck application language for settings and action names, and the Chrome display language for the popup: Korean for Korean, English otherwise. Preserve existing action settings and volume values.
- Distinguish saved authentication, extension communication, active player and idle/delayed player states. Recheck settings connection status about every five seconds.
- Enlarge the white shapes in key/dial images while keeping their 72×72 and 144×144 (@2x) sizes. Keep the separate 20×20 action-list icons at their designated size.
- Use the `scripting` permission to reinject into existing YouTube Music tabs/app windows after extension updates, Chrome startup and one-minute recovery checks. Add a versioned guard against duplicate controllers; protected or discarded tabs may still require a manual refresh.
- Extend player liveness from 3.5 to 90 seconds and treat an active waiting command channel as a heartbeat, reducing false offline status during Chrome timer throttling. Discarded tabs still require recovery; Memory Saver exceptions can help prevent discarding.

## v0.3.0

- Request artwork at up to 512px when supported Google/YouTube image URLs specify smaller `w60-h60`, `w120-h120` or `s120` dimensions. Inspect `srcset` and Media Session candidates, and retry the original URL if the upgraded URL fails. Source/CDN quality and the Stream Deck + display resolution still limit the result.
- Add **Truncate** and **Scroll left** settings to Now Playing. Scroll long titles left through an 11-character display window while keeping artist names truncated. A manually fixed Stream Deck key title can prevent dynamic titles from appearing.
- Unify key/dial settings into a shared, compact layout using standard controls. Remove custom red buttons, decorative panels and themes; load no extra UI library from the internet.
- Allow PIN generation from every key/dial's settings. Hide the legacy Pairing PIN action from the new action list while preserving existing instances. PINs remain valid for ten minutes.
- Replace the volume-step setting with a 1–5% slider, defaulting to 4%, stored per dial. Clamp previously saved values above 5 to 5 in the settings UI.
- Enlarge key/dial shapes while keeping them inside the red circular border.

## v0.2.0

- Expand DOM thumbnail selectors and add Media Session artwork fallback. Support numbered `lh*.googleusercontent.com` hosts and `image/webp`; strictly validate Google/YouTube image hosts and download up to 2 MB. Show download failures under **Check status → Album art** in the extension popup.
- Redraw all eight action icons with vector-based shapes and safe margins inside the red circular border to prevent clipping.
- Add a per-dial volume-step setting of 1–20%, defaulting to 4%, configured through the Volume Dial settings and Apply button.
- Add a separate local long-polling request so dial events can deliver commands immediately. Keep the regular 550 ms state sync as a fallback for network or extension restarts.
