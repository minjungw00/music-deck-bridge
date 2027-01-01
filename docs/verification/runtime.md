# Runtime verification

Evidence through January 1, 2027 (Asia/Seoul). [Release verification](releases.md) holds published source, CI and package hashes. This record separates local models, maintainer reports and independently observed operation.

## Current evidence

| Evidence | Observed result | Scope |
| --- | --- | --- |
| [Rapid presses and track changes](#windows-playlist-and-control-checks) | On `a690fd5`, Chrome PWA, Edge and Firefox restored Add after an interrupted attempt and the check after a successful save. | Signed-in Windows, Virtual Stream Deck and independent playlist reads. Rapid double presses were checked on `b762ddf`. |
| [Standalone app checks](#january-1-standalone-playlist-edits-and-extended-playback) | On `44db4e3`, both the Chrome PWA and Edge app added and removed a track with no regular window in the target browser. Temporary windows can still flash. | Signed-in Windows and Virtual Stream Deck. A second browser verified each change. |
| [Unmute on a paused song](#windows-playlist-and-control-checks) | Music restored 25% in both browsers. The extension popup restored 27% in Edge and 26% in Firefox. | Signed-in Windows, same song, extension loaded for both controls. |
| [1.4.1 upgrade](#january-1-mixed-version-upgrade) | Both upgrade orders retained pairing and a custom port. The volume key and dial respected their existing settings in each version combination. | Isolated Chromium profiles, packaged plugin and extension, local player and simulated Deck events. |
| [External playlist removal](#windows-playlist-and-control-checks) | On `90774c0`, reopening the Chrome panel after a removal in Edge restored Add on both controls. After re-adding, the first virtual key press removed the song while Edge covered Chrome. | One signed-in Windows Chrome PWA run with an inactive playlist tab. Edge independently verified the result. |
| [Repeated playlist toggles](#windows-playlist-and-control-checks) | On `90774c0`, Chrome, Edge and Firefox each completed two save and removal cycles. A second browser verified the matching entry and the original count after every removal. | Signed-in Windows Virtual Stream Deck with a paused song, covered Firefox and one minimized Edge removal. |
| [Background work](#background-work-during-playback) | With 20 style changes per second, an eight-second sample went from 99 syncs to 10. Unchanged rows in a partial playlist needed two full scans instead of five. | Local Chromium fixtures and simulated players. |
| [Waiting Deck inputs](#contact-deadline-during-command-recovery) | On `2fa2395`, crossing the contact deadline during a session read preserved one waiting Toggle without replaying the previous input. | Simulated clock and local bridge tests. No Windows installation change. |
| [Playlist synchronization](#playlist-synchronization-and-extension-popup) | On `3b343ac`, closing and reopening the toolbar resumed checks after a delayed save or removal. Each edit was sent once. | Local Chromium with simulated Music and Deck inputs. A separate SDK fixture checked the pending icon and read-only request. |
| [Extension popup](#playlist-synchronization-and-extension-popup) | On `0bc8dbb`, the slider opened beside Mute without moving Like, Dislike, Playlists or the playlist rows. The speaker showed the percentage during adjustment. | Chromium toolbar and local sample players. All three Windows installations matched the packages. Edge reload unconfirmed. |
| [Long playlists](#long-playlists) | On `d638161`, a list with 1,079 of 1,131 tracks loaded distinguished a match, a duplicate and an unresolved lookup even when fully covered. | Read-only checks in signed-in Firefox. Automated tests covered the key display and toggle safeguards. |
| [Cross-browser playlist keys](#cross-browser-playlist-keys) | On `fb9720c`, all three browsers played, paused, toggled and completed Add → repeat Add → Remove with counts of 1 → 1 → 0. One additional Edge toggle failed the track check. Three later attempts did not reproduce the failure. | Signed-in Windows Chrome PWA, Edge and temporary Firefox extension with Virtual Stream Deck. [Field comparisons](#edge-track-check) were tested locally on `50e576f`. |
| [Consecutive playlist toggles](#consecutive-playlist-toggles) | On `fb9720c`, one press recovered a stale count after removal. The next press saved the song. | Signed-in Windows Chrome PWA and Virtual Stream Deck. |
| [Remove after re-adding](#december-29-signed-in-playlist-toggle) | On `8ec137d` a single Remove press about 2.3 seconds after re-adding restored the empty list in both windows. | Windows Virtual Stream Deck and signed-in Chrome. Only the local fixture counted in-app navigations. |
| [Playlist keys in Edge and Firefox](#separate-playlist-windows-and-firefox-menu-visibility) | Both browsers edited the list after a separate window refreshed on `75e7fa6`. On `75d9d2a` Firefox completed Add, repeat Add and Remove while fully covered. | Windows Virtual Stream Deck and signed-in Music windows. Firefox showed the duplicate warning on `8ec137d`. |
| [Covered Firefox toggle](#separate-playlist-windows-and-firefox-menu-visibility) | On `6b212e1` the same key added and removed the song. The covered destination still showed one song at five seconds and zero at eight seconds. | Signed-in Firefox, Virtual Stream Deck. The Music tab was selected in each covered window. |
| [Playlist dial](#december-29-edge-and-firefox-playlist-keys) | The maintainer confirmed rotation changed selection without playback and pressing played the selected list. | Physical Stream Deck + with Chrome. [Automated coverage](#december-29-playlist-feedback) also covers playback with the Music tab closed. |
| [Playlist saving](#december-29-signed-in-playlist-toggle) | Music blocked a repeat through the same player menu. On `3fd308d`, Add restored a removed song across two windows and another press left one entry. | Signed-in Windows Chrome. An [earlier mixed-menu trial](#december-28-playlist-saving) produced two entries for the same video. |
| [Volume dial follow-up](#december-28-volume-dial-follow-up) | All 24 reported single ticks produced one delivery and one successful result each. Four runs returned to 19% without correction. | Windows Chrome app and physical Stream Deck +. The earlier seven-command sequence had no tick data. |
| [Installed Windows build](#december-28-installed-windows-build) | All 34 traced commands succeeded. No automatic restart was observed for over a minute after pause in each browser. | Chrome app, minimized signed Firefox, Edge tab and a temporary Firefox miniplayer preview. The preview lacked rating buttons. |
| [Background dial and clock corrections](#december-28-background-dial-and-clock-corrections) | All 13 physical dial adjustments succeeded after the fix. The Chrome app previously lost the third step in both directions. | Signed-in Chrome app and minimized Firefox tab. Clock steps and timer throttling reproduced separately in fixtures. |
| [Control response times](#december-28-control-response-times) | Popup Play/Pause refreshed in 82 ms at the median. Dial steps spaced 25 ms apart reached the player in 17 ms. | Local Chromium player model and simulated Deck events. Three earlier inputs timed out during clock jumps. |
| [Long idle and Shuffle](#december-28-long-idle-and-shuffle) | After 16 minutes minimized, a Chrome tab completed five mode changes. A separate fix confirmed one-time reorders on the miniplayer. | Windows Virtual Stream Deck and a two-song queue. Twelve-item reorder tests ran offline in Chromium and Firefox. |
| [Development upgrades](#december-28-development-upgrades) | Stream Deck updated, removed and reinstalled the plugin. Firefox retained the original extension identity through signed builds 1.4.0.3 and 1.4.0.4. | Local Windows installs. Firefox used a separate profile. |
| [Minimized windows](#december-27-minimized-windows) | Physical playback worked after 16 minutes on the earlier build. The follow-up passed Repeat and Shuffle on the minimized Chrome app, folded Firefox tab and Firefox preview. | Windows, signed-in players. The follow-up used Virtual Stream Deck with playback paused. |
| [Signed-in ratings](#december-27-signed-in-ratings) | Like, Dislike and both removals returned HTTP 200 in each browser. Both songs ended unrated. | Classic bar in Windows Chrome and Firefox. Direct page code from `a4751ce`. |
| [Compact controls](#december-27-compact-controls) | Previous, Repeat, Shuffle, Mute and volume worked on both compact layouts. CSS-folded rating tests covered apply and undo. | Offline Music client and browser fixtures. These changes postdate the 1.4.0.2 XPI. |
| [Signed Firefox upgrade](#december-27-signed-firefox-upgrade) | Firefox accepted the public 1.4.0 XPI and its 1.4.0.2 development upgrade. Restart, removal and reinstallation passed. | Separate Windows Firefox 162.0.2 profile, local XPI files, no pairing or Music login. |
| [Installed volume retest](#december-27-installed-volume-retest) | 14 physical Stream Deck + inputs and four Firefox popup inputs succeeded. Both browsers returned to 19% at 0.04 through the layout change. | Development build `6b02d75`, installed plugin, unpacked Chrome extension and temporary Firefox extension. |
| [UI dependency checks](#december-27-ui-dependency-checks) | Both layouts retained 19% at 0.04 after mute and unmute in Chrome and Firefox. | Direct development page code on paused signed-in Windows pages. Compact controller and changed markup checks used local players. |
| [Installed controls](#december-27-installed-miniplayer-preview) | Physical playback and site pause held on both previews. A classic mute cycle at 19% changed gain and could lead to a rejected miniplayer unmute. | Installed `3c55df7`, signed-in Windows Chrome and Firefox, maintainer-operated Stream Deck + and Virtual Stream Deck. Only the saved site UI exercised a completely absent classic bar. |
| [Playback retries](#december-27-playback-retries) | 1.3.0 restarted the current track during navigation retries, including across an early reload. No restart followed a pause after expiry. | Paired Chromium with a simulated Deck and a local miniplayer without media sources. |
| [Delayed controls and Chrome restore](#december-27-delayed-controls-and-chrome-restore) | Both bar models now cancel delayed toggles after a site change. Neither inspected Chrome document showed a playback dispatch marker. | Paired Chromium fixtures, local pages in Windows Chrome and Firefox, and read-only checks of two restored Windows pages. |
| [Signed-in preview](#december-2627-signed-in-miniplayer-preview) | Both browsers rendered the new bar. The account supplied only classic rating data. Chrome resumed playback on reload and restart. | Separate Windows Music windows, temporary view changes and read-only control probes. |
| [Miniplayer](#december-26-miniplayer) | The published 1.4.0 control script reproduced the reported missing button on both modeled layouts. The development script paused once on each. | Reporter DOM screenshot, read-only Windows comparison and local browser fixtures. |
| [Volume follow-up](#volume-follow-up) | After a failed narrow-window unmute, both players stayed muted through three volume steps. An explicit retry restored the original level. | Installed `1a1086b`, signed-in Windows Chrome and signed Firefox 1.3.0.6, Virtual Stream Deck and a physical Chrome check. Disabled controls and conflicting API readings used fixtures. |
| [Signed Firefox 1.3.0.5 and Chrome](#signed-firefox-1305-and-chrome) | Both players stayed paused for over a minute. One unexpected Chrome volume result remains unexplained. | Installed `b7607b5`, signed-in Windows Music tabs, toolbar popups, Virtual Stream Deck and maintainer-operated Stream Deck +. |
| [Signed Firefox 1.3.0.4](#signed-firefox-1304-and-site-access-recovery) | Granting access cleared the active warning before the next input and kept the failure in history. Physical Mute restored 26%. | Signed-in Windows Firefox and Chrome, Virtual Stream Deck and maintainer-operated Stream Deck +. |
| [December 25 signed-in checks](#december-25-signed-in-checks) | Both players stayed paused for over a minute. Firefox recognized the open tab and accepted Repeat, Shuffle and Like after site access was granted. | Windows Chrome and Firefox, real toolbar popups and Virtual Stream Deck, maintainer-operated Stream Deck +. |
| [Target and delivery checks](#december-25-target-and-delivery-checks) | Late volume rounding preserved the next step. Losing a confirmed song revoked its command epoch. Live Repeat and Shuffle followed the playlist. | Local players, simulated Deck input and browser checks detailed below. |
| [Pause, volume and disconnects](#december-25-pause-volume-and-disconnects) | Site Pause stopped navigation recovery. Rejected adjustments preserved the muted level. Lost replies no longer blocked fresh launches after disconnect. Losing the SDK host released the HTTP port. | Local player models and a temporary plugin on the Windows Stream Deck runtime. |
| [Responsive controls](#responsive-controls-in-140-dev) | The fallback track key stayed stable across two collapses. The popup and dial distinguish unknown volume from zero. | Signed-in Windows Chrome for identity. Local player fixtures for the new volume displays. |
| [Fresh profiles](#fresh-profiles-and-signed-firefox-1302) | Signed Firefox restored 26% after mute. Both browsers lost Repeat and Shuffle in narrow windows and recovered when widened. | New Windows browser and Virtual Stream Deck profiles, signed-in Music tabs, signed Firefox 1.3.0.2 and unpacked Chrome. |
| [Windows Virtual Stream Deck](#december-24-windows-virtual-stream-deck) | Switching between Chrome and Firefox isolated playback. A Firefox autoplay warning cleared after recovery on a different key. | Signed-in Music tabs, real toolbar popups and virtual keys. Firefox used a temporary build and a signed baseline. |
| [Multiple browsers](#december-24-multiple-browsers) | Switching the Deck target isolated playback, mute, navigation and shuffle. | Temporary Chromium and Firefox profiles, local player fixtures and simulated Deck events. |
| [Windows Chrome and Firefox](#december-23-signed-in-chrome-and-firefox) | The popup explained Firefox's autoplay block. Dislike, undo, Shuffle and track navigation passed on both browsers. | Signed-in site, actual toolbar popups and simulated Deck key events. |
| [Delayed controls and reloads](#december-23-delayed-controls-and-reloads) | A blocked Like no longer delayed Next or applied to the replacement page. | Development packages, simulated Deck input and a local player. |
| [Browser compatibility](#december-23-browser-compatibility) | Chromium, Edge, Brave, Opera, Vivaldi and Firefox ran paired controls on a modeled player. | Temporary profiles. Firefox was instrumented and Vivaldi required a second tab navigation. |
| [Virtual Stream Deck](#december-23-virtual-stream-deck-and-site-pause) | On 1.3.1-dev a direct site Pause held through the confirmation window after Previous at zero. | Live Windows app and a separate Windows Chromium player fixture. |
| [1.3.0 tagged release CI](releases.md#v130) | Windows and Ubuntu passed. Both package payloads and the public downloads matched the release source. | Automated fixtures and package verification. |
| [Physical Stream Deck](#130-dev-physical-stream-deck) and [PC reboot](#130-dev-pc-reboot) | The maintainer completed the requested hardware check and confirmed that saved state returned after reboot. | The reboot report covers display restoration. YouTube Music supplies the position when a new player opens. |
| [Startup Play/Pause](#three-or-more-presses-during-startup) and [track handoff](#live-youtube-music-checks-for-130-dev) | The maintainer confirmed normal operation after the fix for three or more startup presses and saw a track imported from another device become the saved track. | Separate reports during development. |
| [Tab selection](#november-29-two-tab-player-selection) and [settings](#november-29-track-selection-linked-artwork-and-port-review) | The maintainer confirmed stable tab selection, port-change continuity, and shared fit and gap settings across linked keys. | The delayed settings and storage failure cases used fixtures. |
| [Live Windows playback](#november-28-final-130-dev-validation) | The installed Music app and a fully loaded Chrome tab passed Play/Pause, Repeat and Shuffle. | Early Play/Pause in the regular tab was unconfirmed in that run. |
| [Repeat and Shuffle from closed Chrome](#repeat-and-shuffle-after-chrome-exits) and [mixed versions](#november-27-windows-mixed-version-upgrade) | Chromium applied each queued control once after restart. Both plugin/extension upgrade orders retained pairing and the port. | Separate tests with a local player model, including an isolated native Windows run for mixed versions. |

The dated sections below describe earlier builds and test conditions. See [Marketplace DRM](marketplace-drm.md) for work on store-processed installers.

### Background work during playback

**December 31, 1.5.0-dev.** Compared `527eece` with the optimization series through `ce761df` using isolated Chromium, a local bridge and simulated Music pages. Counts are sample observations. They do not measure total CPU, battery use or performance on signed-in accounts.

| Scenario | Before | After |
| --- | ---: | ---: |
| One tab, eight seconds, 0 / 4 / 20 player-bar style changes per second, sync messages | 10 / 42 / 99 | 10 / 10 / 10 |
| Three tabs, eight seconds after browser channel confirmation, tab-to-worker listen messages | 80 | 0 |
| Three tabs, six seconds with the toolbar open, additional MAIN player reads beyond sync | 18 | 3 |
| 3,000 rows displayed, 3,001 declared, full passes before reporting a match | 5 | 2 |
| Same rows, unrecognized total, full passes before reporting unknown | 21 | 7 |
| 30 volume steps spaced 100 ms apart after the initial save, storage calls including final flush | 30 | 4 |

An idle browser still polled per tab until its first browser-level reply. Neither build made legacy HTTP polls in that sample. The unrecognized total still took about six seconds. Lightweight probes continued during that wait. A count alone never established membership. The volume comparison used a simulated clock and counted writes of the track record with embedded artwork. Live changes remained immediate.

The browser counts above repeated on `ce761df`. Static checks, 829 Node tests, 16 Python tests, 229 Chromium suite cases, a separate Chromium large-list case and nine focused Firefox cases passed. Firefox package validation and development checksums passed. The changed runtime files in both extension packages and the plugin bundle matched the tested files. These tests ran without changing the Windows installation or account.

**December 31, Windows installation.** A later update backed up all 308 package files from the `5bc7e30` plugin and `d250b30` extensions. All 309 installed files matched `ce761df` after restart. Developer mode was off, so Stream Deck rejected a plugin-only restart. Restarting the host normally produced a new plugin listener. Chrome, Edge and temporary Firefox each opened a new local connection after invoking Reload on Music Deck Bridge. Edge showed the extension enabled. Its accessibility tree contained an empty load-error dialog with no visible content. No playback, playlist edits or physical inputs were tested during installation.

### Windows playlist and control checks

**December 31, 1.5.0-dev `ce761df`.** Windows UI Automation drove the installed toolbar popups, Stream Deck inspector and Virtual Stream Deck. The players were signed in. Firefox used the temporary development extension after startup.

**Unintended save.** After mixed-browser list lookups, Edge displayed Music's duplicate notice and a fresh Chrome read showed two rows. To isolate the input, the tester removed the test track directly in Music, refreshed the list and verified one unrelated row. In Chrome alone, the tester checked the pointer target (`lists`, Playlists) and clicked it once. The popup showed the menu error. Refreshing the separate playlist window showed two rows, with the second link matching the current video ID and title. No destination, Add or force-add button was pressed in this trial. The tester removed that row directly in Music and verified one original row on repeated reloads. No further popup list requests were made. The specific site command responsible was not traced.

**Stale membership.** On Edge and fully covered Firefox, the first toggle press with automatic tab management opened the closed list. A second press saved the song. A separate refreshed Chrome view showed two songs while the destination tab still showed one and the key showed Add. Refreshing the destination changed its count to two and the key to a check. A subsequent removal returned the list to one. Chrome also showed stale rows after a minimized PWA save. Popup removal cancellation retained the track and confirmation removed it. The earlier Edge removal message alone did not establish persistent removal.

**Controls and restoration.** All three popups played, paused, muted, unmuted and reversed a one-step slider change. On first play Firefox reported autoplay blocking and Edge reported an unconfirmed result. Both worked after a direct site play. Minimized Chrome PWA, Edge and Firefox accepted virtual play and pause. Minimized Edge and Firefox also completed mute and repeat cycles. The tester restored the Chrome target, original profiles, unassigned hotkey, volumes, pause and repeat settings and closed the test windows. Chrome displayed 0:04 again. The temporary profile and its archive were removed. Physical inputs, rating changes, queue navigation, playlist playback and resource usage were outside this run. Edge and Firefox had no live player before launch and may retain updated recent-track data.

**December 31, read-only follow-up.** A temporary diagnostic in signed-in Windows Chrome found two Music guides with four ordinary playlist entries in total. Both test names were present twice. The diagnostic read page models without invoking a menu. The tester removed the diagnostic and returned to the original window. This did not identify the exact command responsible for the earlier write.

**December 31, 1.5.0-dev `4c9c54d`.** Isolated Windows Chrome 159.0.8154.113 and Edge 159.0.4402.78 ran the packaged player script on an offline page. Each reported two distinct destinations with two copies of the guide, zero without guide entries and zero clicks across visible and simulated hidden states. Chromium and Firefox fixtures rejected conflicting copies and stale rows after a managed reload. The popup test distinguished unconfirmed Play from Pause without sending another command. The clean development build passed checksum verification, 830 Node tests, 231 Chromium tests, 29 focused Firefox tests and 16 Python tests. No installed extension was replaced and no signed-in save, removal or playback retest was performed.

**December 31, signed-in retest of `4c9c54d`.** All 146 installed extension files matched the local build after backup and replacement of 39 files. Chrome and Edge reloaded the unpacked extensions. Firefox loaded the temporary build for this session. The plugin remained at `ce761df`. The temporary Firefox extension was unloaded on exit. The updated source directory remains available for the next temporary load.

- **Lookup.** Chrome with a paused PWA, Edge and Firefox each showed both test names in the actual toolbar popup. After each lookup the tester refreshed a separate Chrome window on test2. It consistently showed one unrelated song. The prior unintended save did not recur in these trials. The tester did not audit the entire account or test a long sidebar.
- **Edits.** Each browser’s virtual toggle added the same song to test2 once. The second row in a separate refreshed Chrome window matched the video ID and title. All three keys changed to a check and returned to Add after removal. Chrome's preexisting list window still showed one row until refreshed. The Chrome popup’s removal prompt was cancelled, reopened and confirmed. Edge and Firefox first opened the missing managed tab without editing, then saved on the next press. Edge removed the song while minimized. Each removal returned the independently refreshed test list to one unrelated song.
- **Remaining Firefox issue.** After the save, a removal press with the Firefox window fully covered left two tracks and a check. The tester verified window coverage by bounds and nine sampled points. Selecting the Firefox destination revealed two track rows including the newly added song but a header count of one. A manual refresh changed the header to two. After returning to the player and covering Firefox again, a new removal press succeeded. Selecting the tab also relinquished extension ownership. The comparison does not isolate the cause. Full coverage was verified for both removal attempts, not for the save.
- **Controls and cleanup.** Edge showed the unconfirmed Play hint and Firefox reported autoplay blocking. Edge’s native play button initially lay below the display boundary. Invoking it through accessibility started playback. After direct site playback where needed, all three popups passed Play, Pause, Mute, Unmute and a one-step volume change and reversal. Slider and speaker centers aligned. All three minimized players passed virtual Play, Pause, Mute, Unmute and a full repeat cycle while minimized. The tester restored the Chrome target, original profiles, unassigned hotkey, test list, volumes, pause, repeat and original foreground window. Chrome displayed 0:04 again. Temporary windows, profile and archive were removed. Edge and Firefox may retain test history. Physical controls, rating changes, queue navigation and playlist playback were outside this retest.

**December 31, `a9a22bd` count recovery.** Windows Firefox 162.0.2 opened two local pages in a temporary profile. The playlist tab reported hidden and unfocused. A fixture supplied a confirmed save from a managed reload, two rows and a header showing one track. The packaged `4c9c54d` player returned unknown without a read. The `a9a22bd` player requested one browse. When the fixture corrected the count and replaced the occurrence ID, only the new occurrence received a removal. Repeating commit sent no second edit. With the count held at one, a single browse ended in unknown without removal.

The Chromium bridge fixture also reproduced the failure before the change and passed afterward. All eight targeted Chromium tests, 31 Firefox tests and 830 Node tests passed. The local development packages passed checksum verification. No installed files or signed-in playlists were changed in this follow-up. Whether Music refreshes its header in time in the affected account remains unverified.

**December 31, signed-in retest of `a9a22bd`.** The tester backed up all 146 extension files, replaced only `background/page-controls.js` in each browser and verified both sets. Chrome and Edge reloaded the unpacked builds. Firefox used a temporary load that ended on exit. The updated files remain on disk. The plugin stayed at `ce761df`.

- **Lookup and save.** Each toolbar popup listed test1 and test2. After each lookup, a separate refreshed Chrome window showed the original single unrelated track in test2. Edge and Firefox opened a missing managed tab on the first press without editing. Each browser's virtual key then saved one copy and showed a check. The new row matched the playing track's ID and title. Chrome's already open list still showed one track until refreshed.
- **Covered Firefox.** Edge covered the Firefox window during save and removal, verified by bounds and nine sampled points. The first removal press left two tracks and a check. On inspection, the Firefox header and both rows already agreed. Returning to the player, covering Firefox again and retrying left both tracks in place. After a manual playlist refresh, the same covered operation restored one track and the Add icon. The test could not establish the header count at dispatch or whether the automatic browse ran.
- **Other removals.** Edge stayed minimized and removed on the first attempt. Cancelling Chrome's popup prompt preserved both tracks. Reopening and confirming removed the saved track. Each removal returned the key to Add and the independently refreshed test2 to one unrelated track.
- **Playback and cleanup.** After direct playback in Edge and Firefox, all three popups played, paused, toggled mute and reversed a one-step volume change. With each player minimized, the virtual keys played, paused, toggled mute and cycled repeat through All, One and Off. The tester restored the original volumes, paused Chrome PWA at 0:04, restored the Deck target, device, profile and foreground window, and removed the temporary hotkey, profile, archive and test windows. Browser history may retain test visits. Physical controls, rating changes, queue navigation and playlist playback were outside this run.

**December 31, covered Firefox trace on `a9a22bd`.** A temporary copy recorded phase timings, visibility, counts and match flags during signed-in Virtual Stream Deck toggles. Edge covered Firefox by bounds and nine sampled points. The managed test2 tab started inactive with tab switching enabled.

- **Failed removal.** After a confirmed save, the header, rendered rows and model all counted two tracks. One row matched the current song and exactly one menu command matched its occurrence. The worker requested tab activation. The document remained hidden at the end of preparation, with no visible menu after 9,833 ms. No removal commit ran. Chrome still showed the matching second track. The menu was visible when the tester exposed and selected the Firefox tab.
- **Comparison.** After dismissing the menu and covering the selected tab again without reloading, Firefox reported the document visible. The ordinary menu was ready in 48 ms and removal succeeded. In another trial, a hidden tab produced a menu after activation in 2,611 ms and also succeeded. These observations isolate one failure to menu preparation. They do not establish why rendering differed or verify the dedicated covered path for an inactive tab.
- **Separate timing observations.** One covered save timed out in preparation after 9,127 ms with no recorded commit. Both browsers showed the matching second track after refresh. The trace cannot attribute that change to a specific site action. Following a manual refresh, the removal result returned in 1,919 ms, after the worker had reported requested at its 1,900 ms limit. The track was gone. In another trial a Chrome reference window initially showed one song after a confirmed save, then agreed with a newly opened window at two without another save.
- **Restoration.** Both browsers again showed the original single unrelated track. The tester restored the Deck profile, target, hotkey and foreground window, verified Chrome remained paused at 0:04 and removed the temporary files and windows. All 146 installed extension files still matched the development build.

**December 31, `7d760d6` inactive Firefox removal and save timeout.** A temporary copy of the development package reported worker phases in the Firefox toolbar. The packaged player code was unchanged. With Edge covering Firefox by bounds and nine sampled points, the first virtual toggle opened test2 in the background and left one unrelated track. The next press saved once. A refreshed Chrome window showed two tracks with the new row matching the song ID and title. The key changed to a check. Without selecting or manually refreshing the Firefox list, the first removal press produced one covered commit and a removed receipt. The trace showed no tab switch. The key returned to Add and both browsers showed one unrelated track.

The tester restored the foreground window, Deck target, device, profile and hotkey, removed the temporary extension copy and test windows, and verified the paused Chrome PWA at 0:04 and 20% volume. All 146 installed extension files still matched `a9a22bd`. The live save returned a receipt. Only fixtures exercised a chooser timeout. Firefox distinguished timeouts before and after the chooser action and rejected a late commit. The paired Chromium fixture showed a pending result, suppressed another Add and observed a late matching row without another click. Static checks, 831 Node tests, 33 focused Firefox tests, four Chromium integration tests and development package checksums passed.

**December 31, `1.5.0-dev` refactoring through `a570e28`.** The same 831 Node tests and 42 focused browser cases passed before and after separating chooser handling, sharing playlist timing and read rules, and isolating delivery errors from lost replies. The final browser runs covered 27 Chromium and 33 Firefox cases including those 42. Direct comparison against `3205945` matched all 51 deadline and read scheduling cases. Static checks, 16 Python tests and development checksums passed. The seven affected runtime files in each extension and the plugin bundle matched the tested files. This run used local fixtures and left the Windows installations and signed-in account unchanged.

**December 31, signed-in Windows integration on `a570e28`.** After backup, 23 files changed across three unpacked extensions and the plugin. Both sets of 309 files matched their respective packages. Stream Deck restarted and reconnected without another PIN. Chrome and Edge reloaded the extensions. Firefox used a temporary load of the uninstrumented development build. The test toggle enabled managed tabs, background checks and tab switching.

- **Lookup and editing.** All three popups listed test1 and test2. With test2 open twice in Chrome, its row stayed unresolved. Closing the extra test window yielded Add. Further checks used a different browser to refresh test2. Each save changed one unrelated track to two tracks with one match by ID and title. Each removal restored the original count.
- **Firefox and Edge.** The first press in each opened an inactive destination without editing. With Edge covering Firefox by window bounds and nine sampled points, two saves and two first-press removals completed without manual activation or refresh of the Firefox list. The second save showed a clock before the check appeared. Edge saved once and stayed minimized during removal. Each removal returned the key to Add.
- **Chrome PWA.** With one inactive test2 tab in Chrome, the first save showed a check on the virtual key but the popup required a manual membership check. That check found the song. Cancelling removal preserved both tracks. Reopening and confirming removed the match and restored Add on the key. After the second save, the key changed from a clock to a question mark. The popup remained unresolved after manual lookup and reopening. The tester cancelled the duplicate-risk prompt without sending another Add. Edge still showed exactly one matching row. Removing it through the Edge popup restored the original single track in both Edge and Firefox. The test did not establish why the automatic checks failed.
- **Controls and cleanup.** After starting playback directly in Edge and Firefox, all three popups played, paused, toggled mute and reversed a one-step volume change. Each minimized player responded to virtual play, pause, mute, unmute and repeat through All, One and Off. The tester restored volumes, the paused PWA at 0:04, Chrome targeting, Stream Deck +, the original profile and foreground window. Temporary windows, profile, hotkey and test files were removed. Updated files remain installed locally. The Firefox temporary load ended on exit. Test visits may remain in history. Physical controls, rating changes, queue navigation and playlist playback were outside this run.

**December 31, stale open playlists on `9217d2d`.** In local Chromium, keeping the original tab at its pre-save rows reproduced a popup timeout after a confirmed save and an inconclusive Deck read after a missing notification. Both cases passed with one save, one temporary read and a later removal checked against the original document. A second absence did not publish or cache an Add result. The test suite passed 833 Node tests, 107 focused Chromium cases and 39 Firefox cases. Static checks and development checksums passed.

- **Installation and baseline.** The tester backed up all three extension directories, changed three files per browser and compared both sets of 146 files to their packages. Chrome reloaded. The plugin stayed at `a570e28`. Before any new save, Chrome showed unknown although both browsers showed one unrelated track after the previous cross-browser cleanup. Refreshing the existing Chrome test2 once restored Add. During foreground contention, two screen-coordinate attempts produced no observed addition. Delivery of those inputs was unconfirmed.
- **Signed-in Chrome PWA.** Windows UI Automation invoked the Chrome Virtual Stream Deck button directly. Twice, a refreshed Edge window showed one new row matching the song ID and title. Both times the virtual key reached a check and the reopened toolbar offered removal without a manual lookup. On the second save the clock changed to a check before the popup opened. The first removal used the popup, the second the key with the popup open. Both restored Add on both surfaces and the original single track in Edge. The Chrome destination stayed unselected at the checks and the tester did not refresh it during either cycle. No worker trace established which read resolved each save.
- **Cleanup and scope.** The tester removed temporary windows, the virtual profile, shortcut and test files. Chrome targeting, Stream Deck +, the default profile, the paused PWA at 0:04 and the foreground game were verified. Test visits can remain in history. This run did not exercise physical keys or the updated Edge and Firefox extensions as edit clients.

**January 1, 2027, external removal on `bfa347f`.** In local Chromium the original tab never displayed a song saved through the paired key. A fresh document confirmed the save. The fixture then removed the song from newly loaded documents. Before the fix the popup timed out waiting for absence. After the ten-second guard interval, the updated reader compared two fresh copies and rechecked the original. The popup and Deck observation returned to absent. Reopening required no further temporary tab. The player received one save and the original list received no navigation or edit. Separate tests checked early absence, a late match, partial rows, expiry and replacement of the original guard. The run passed 834 Node tests, 27 focused Chromium cases, 40 Firefox cases, static checks and development package checksums. The fixture models another client changing the list. It does not establish propagation times on a signed-in account.

**Signed-in Windows follow-up on January 1.** The tester backed up the three extension directories, updated four files per browser and verified all 146 files in both sets against their respective packages. Chrome reloaded the extension. The test used a temporary Virtual Stream Deck toggle for test2 with temporary checks, managed tabs and tab switching enabled. The Chrome playlist tab was already open and inactive.

- **External removal.** The first save increased the independently refreshed Edge list from one unrelated song to two tracks. The new row matched the current ID and title. The Chrome popup and virtual key showed a match. Removing just that row through the native Music menu in Edge restored one track. The key still showed a check before the panel reopened. With no manual Chrome refresh, the number of Chrome tabs titled test2 went from 1 to 2 to 1 to 2 to 1 within 2.8 seconds of sampling. Both controls returned to Add. Another opening showed Add with no additional test2 tab observed.
- **Re-add and removal.** One key press added the song once. The pending clock changed to a check. After the first removal press the key showed a question mark. The selected Chrome list showed one track while repeated fresh Edge reads still showed two, including the matching row. After bringing Chrome forward, the list tab was no longer selected, the check returned and the panel offered removal. A second key press restored one unrelated track in Edge and Add on both controls. No phase trace established whether the first removal reached Music or what restored the key.
- **Cleanup.** The original playlist count, paused PWA at 0:04, volume 20, Chrome target, Stream Deck + default profile and foreground editor were verified. Temporary windows, profile, hotkey and test files were removed. The updated extension files remain on disk. The run did not test the Edge or Firefox extensions as edit clients or use physical keys.

**January 1, 2027, inactive destination on `90774c0`.** A Chromium fixture kept the newly saved row out of the original list until a fresh in-app read and prevented the row menu from opening. Before the change, the removal timed out. Afterward, one press removed the new occurrence once without opening the menu or activating the tab. The run passed 835 Node tests, 25 focused Chromium cases, 89 Firefox page cases, static checks and development package checksums.

- **Signed-in Chrome PWA.** With the same test2 key options as above, the first save added one matching track. The native Edge menu removed it. The virtual key still showed a check until the Chrome panel reopened and both controls showed Add. One more save added a single row matching the song ID and title. After the check appeared, Edge covered the Chrome playlist window by bounds. One virtual removal press restored Add on the key and the reopened panel. Two Edge reloads showed only the original unrelated track. All 46 samples over ten seconds found the Chrome playlist tab unselected. No live command trace established the precise path or the cause of the prior failure.
- **Installation and cleanup.** The tester backed up all three extension directories, changed one file per browser and verified both sets of 146 files against their packages. Chrome reloaded. Edge and Firefox extensions were not tested as edit clients. The original screen, Chrome target, Stream Deck + default profile and paused PWA at 0:04 with volume 20 were verified. The temporary Edge window, virtual profile, shortcut and test files were removed. Test visits may remain in history.

**January 1, cross-browser follow-up on `90774c0`.** The tester reloaded Edge and temporarily loaded Firefox alongside the updated Chrome PWA. Each browser used its own Virtual Stream Deck toggle for test2 with temporary checks, managed tabs and tab switching enabled. All three players had the same paused song. The first press in Firefox and Edge opened a missing list in an inactive tab without editing it. Chrome already had an inactive list.

- **Six cycles.** Each browser completed 1 → 2 → 1 tracks twice. A fresh Edge read checked Chrome and Firefox after each edit. A fresh Firefox read checked Edge. Every save added exactly one row matching the song ID and title. Every removal took one press after the check appeared and restored the original unrelated track and Add icon. The tester waited for each result before proceeding.
- **Visibility and delay.** Edge covered Firefox by bounds and nine sampled points during both cycles. On the second save the matching row appeared while the key still showed a clock. The check appeared without another press. Chrome used its existing background playlist tab. Edge stayed minimized at the checks before and after the second removal. No physical key presses, rapid repeated inputs or track changes were tested.
- **Cleanup.** The tester verified Chrome targeting, Stream Deck + default profile, the foreground editor, the original inactive Chrome list and the paused PWA at 0:04 with volume 20. Temporary windows, profile, shortcut and test files were removed. The temporary Firefox load ended on exit. The 146 installed extension files still matched the development packages.

**January 1, rapid input and track changes on `90774c0`.** Windows UI Automation invoked the paired Edge Virtual Stream Deck toggle for test2. The extension had opened the inactive playlist tab. The key enabled temporary checks, managed tabs and tab switching. Firefox independently reloaded the playlist. The test measured intervals between invocations, without tracing individual site requests.

- **Rapid input.** Two Add invocations 101 ms apart added one matching row to the original single track. Two removal invocations 92 ms apart restored the original track. In six separate local Chromium runs with a delayed receipt, two key events 2–700 ms apart each produced one simulated save click.
- **Stale list.** Next was invoked 55 ms after Add during playback. Only the departing song was added. A press on the first observed return to that song left the two tracks intact. The popup and key showed Add beyond one minute, including after reopening the popup. Two Firefox reloads showed the saved song by ID and title. Selecting the Edge list showed only the original track. Refreshing it showed both tracks and restored the check and removal prompt. No further live Add was attempted. No trace established whether the save notification reached the extension.
- **Controlled local comparison.** A temporary Chromium fixture withheld the save notification and served the pre-save rows on both automatic reloads of a managed tab. The popup offered Add after the guard interval, with or without a track change. A separate explicit press clicked the mock save button again. When the second reload showed the saved row, the popup recognized it. With a confirmed save and two stale reloads the popup stayed unresolved. These results show a repeat-request risk. They do not establish duplicate storage on Music.
- **Continuous playback after refresh.** Across 667 seconds of muted Edge playback, 147 samples covered five songs and four automatic transitions. Both the popup label and virtual key icon agreed with the two Firefox playlist IDs at every sample. The first song was present and the others absent. A separate simulated 12-hour Deck session covered 240 song intervals, four keys sharing three destinations and 4,320 reads, including 514 inconclusive periodic reads. Displayed results matched the fixture after each read. The existing 39 Node playlist and 21 focused Chromium tests passed.
- **Cleanup.** Two Firefox reloads verified the original single track by ID. Edge returned to volume 27 unmuted, and the Chrome PWA remained paused at 0:04 with volume 20. The tester restored the original foreground editor, Chrome target and Stream Deck + default profile and removed the temporary windows, profile, shortcut and Windows test files. Playback and browsing history may remain.

**January 1, interrupted save follow-up.** On `b762ddf`, the local Chromium regression preserved uncertainty across two stale reloads and a track change. An open-tabs-only key did not repeat the save or open a tab. The popup verified the song in one temporary copy and updated the Deck. An earlier comparison fixture expected every new document to show the saved row but only supplied it on a later reload. A separate run recorded the rows served to each fresh copy. A fresh match restored the check. Two complete negative copies after the guard interval and a matching original allowed Add, as designed.

- **Remaining failure on Edge.** Pairs of virtual key presses 103 ms and 102 ms apart added and removed one track respectively. Next 55 ms after a new save again left Add on the returning song despite two tracks in Firefox. Diagnostics showed `player-changed` during preparation after about 80 ms. The original Edge list showed one track until reloaded. The tester removed the verified test entry before the next run.
- **Interruption during preparation on `4cf25d8`.** In local Chromium, clicking Next after invoking the site save action without receiving a chooser previously returned `player-changed`. After the change the request remained unconfirmed for the original song, the next song was unaffected and pressing again on return did not send another save. Static checks, package checksums, 835 Node tests, 65 focused Chromium tests and 32 Firefox page tests passed.
- **Signed-in Edge.** Next 55 ms after the first Add left the chooser open and Firefox showed no new row. After dismissing the chooser and returning to the song, two sequential temporary checks restored Add. Following a normal save and removal, Next 56 ms after Add saved only the departing song. On return the virtual key showed a check before opening the popup. The popup offered removal. No manual refresh of the Edge playlist or second Add was needed. Firefox confirmed the ID and title, then the original single track after one removal. These observations do not guarantee that a save interrupted by Next will complete.
- **Installation and cleanup.** The tester backed up all three extension directories and verified all 146 installed files against the final packages. Chrome and Edge reloaded. Firefox served as an independent playlist viewer. The original screen, Chrome target, Stream Deck + default profile, paused Chrome PWA at 0:04 with volume 20 and Edge volume 27 unmuted were verified. Temporary windows, profile, shortcut and Windows test files were removed. Browsing and playback history may remain.

**January 1, signed-in Firefox and Chrome PWA on `4cf25d8`.** The tester compared the Virtual Stream Deck toggle with an independent Edge reload of test2. Timings measure the interval from invoking the key to requesting Next. They do not establish a safe delay.

- **Firefox.** A normal save and removal changed the count from one to two and back. Next after 47 ms left the list unchanged and the returning key showed Add. Next after 195 ms saved only the departing song. Returning to it restored the check before opening the popup, which offered removal. One removal restored the original list.
- **Chrome PWA.** Next after 148 ms left the chooser open and saved nothing. The tester dismissed it. Next after 313 ms saved only the departing song. Both returns started with a single inactive test2 tab. A second tab appeared and remained selected, the key showed a question mark and the popup offered to check membership. In the saved case the new tab was already selected about 1.1 seconds into observation, before the popup was opened. After closing only the new tab and reopening the popup, Add and Remove respectively agreed with Edge. One removal restored the original list.
- **Scope.** The extension declines to choose between two copies and relinquishes a temporary tab when activated. The source of activation remains unknown. In isolated headless Chromium, blank tabs requested with `active: false` stayed inactive with a normal window or popup focused, with and without an explicit normal window ID. The 39 playlist window and membership tests passed. Neither check reproduced the installed PWA environment.
- **Cleanup.** Edge verified the single original track by ID. The original Chrome playlist tab remained inactive. The PWA was paused on the original song at 0:04 with volume 20 and Firefox returned to volume 26 before closing. Both were unmuted. The Chrome target, Stream Deck + default profile and foreground editor were restored. The test windows, temporary profile, shortcut and test files were removed. Firefox used a temporary extension. Browsing and playback history may remain.

**January 1, Chrome PWA window selection on `a690fd5`.** A temporary diagnostic extension opened the same test2 URL with the PWA focused. Without a window ID, Chrome returned an active tab despite the request for an inactive one and fired an activation event. Specifying either the original list window or the last focused normal window kept the new tab inactive through cleanup. All three requests reached the same normal window. The diagnostic extension was removed.

- **Signed-in retest.** With the updated extension and an existing inactive playlist tab, Next 147 ms after Add left the chooser open. After dismissal and return to the song, two consecutive temporary checks restored Add at about 3 seconds. Next 315 ms after Add saved the departing song once. On return, one temporary check restored the check mark at about 2.1 seconds. Both virtual key readings preceded opening the toolbar. The popup agreed in both cases. Each temporary tab was observed inactive and closed automatically. The original tab remained inactive.
- **Restoration and scope.** Edge independently confirmed the added song by ID and title and the original single entry after removal. Chrome returned to the original song paused at 0:04, volume 20, unmuted. The Chrome target, default Stream Deck + profile and foreground editor were restored. The temporary profile, shortcut, test files and Edge window were removed. History may remain. All 146 development extension files and their backups matched their respective packages. Chrome reloaded. Edge served as the viewer. Firefox was not run.
- **Automated checks.** Static checks, package checksums and 838 Node tests passed. The initial Chromium run stopped after 36 passes. Three smaller runs passed all 41 distinct focused tests, including the 36 already observed. No suitable window and a window closing before tab creation were simulated.

**January 1, Edge and Firefox on `a690fd5`.** The tester reloaded the unpacked Edge extension and temporarily loaded the Firefox build under the existing extension ID. Each signed-in browser served as the independent viewer for the other. The Virtual Stream Deck toggle targeted test2 with a single inactive playlist tab.

- **Edge.** Next 142 ms after the save request left the chooser open. After dismissal and return to the song, two temporary checks restored Add. Another attempt at 335 ms also left the list unchanged. At 692 ms only the departing song was saved.
- **Firefox.** Next at 49 ms left the list unchanged. At 480 ms only the departing song was saved. The timings describe individual trials and do not predict whether a save will complete.
- **Both browsers.** On return the key showed Add when unsaved and a check when saved before the popup was opened. The popup agreed in both states. The independent viewer matched the added ID and title, then verified the single original entry after one removal. No manual refresh of the target playlist was needed.
- **Volume and cleanup.** After muted track changes and unmuting with the site's controls, the bridge reported 25 in each browser. The cause is undetermined. The tester restored and verified Edge at 27 and Firefox at 26 before closing both. Chrome remained paused at 0:04 with volume 20. The original screen, Chrome target and Stream Deck + default profile were restored. The temporary Firefox session ended and the test profile, shortcut and captures were removed. Browsing and playback history may remain.

**January 1, app-only Chromium on `a690fd5`.** A temporary Chromium 159.0.8154.6 profile installed the local player fixture as a standalone PWA. The extension saw one app window and no normal window. With temporary checks enabled, a simulated Deck toggle received `unknown` with issue `closed` on appearance. Pressing the key returned `unknown` without opening a window, selecting a tab or saving a song.

After opening a regular window and refocusing the PWA, a key press checked the playlist and returned `absent` without a save. In a separate run with no key press, the automatic retry returned `absent` about 30 seconds after the regular window opened. In each case the temporary tab closed. This used a real Chromium app window with a local site and simulated Deck events. The signed-in Windows Chrome session retained its regular window throughout.

**January 1, follow-up checks.**

- **Standalone PWA, `360b216`.** In the isolated Chromium setup above, the default opened nothing. Enabling the key option resolved an absent or present track without a press. The toggle then sent one save or one removal respectively. The app was the only remaining window after each operation. Chromium sometimes restored a newly created popup during startup. The extension now checks minimization on a staging page before navigating. This test cannot establish whether a Windows user sees a brief flash or focus change.
- **Interrupted Save, `9480e85`.** Before the fix, a Chromium fixture timed out waiting for a delayed chooser to close after Next. With the fix it closed after the original song ID arrived. The original edit remained uncertain and no playlist option was clicked. Chromium and Firefox fixtures also kept unrelated, ambiguous and user-controlled dialogs open. The signed-in Edge interruption has not been repeated on this build.
- **Volume, `a690fd5`.** With the same song paused, the site mute button produced 27 → 0 → 25 in Edge and 26 → 0 → 25 in Firefox. After resetting the starting value, the extension popup produced 27 → 0 → 27 and 26 → 0 → 26 respectively. The Music slider agreed with the bridge. The extension was loaded in both comparisons. This reproduces the 25% result without a track change and leaves the underlying cause open. The original volumes, paused state and foreground were restored.

**January 1, signed-in integration on `92e796e`.** The Windows run used the unpacked Chrome and Edge extensions, a temporary Firefox extension with the existing ID and a six-key Virtual Stream Deck profile. An independent browser reloaded test2 after each edit, checked the added ID and title, then verified the single original entry by ID after removal.

- **Chrome and Firefox.** The Chrome key added and removed the paused PWA track with the playlist tab inactive. The popup agreed with both key states. Saving from the Firefox popup changed its key from Add to a check. The key removed the entry with the Firefox list tab inactive. Edge verified both cycles.
- **Edge app alone.** With temporary windows allowed and no regular Edge window, the key resolved to Add. One press saved and the next removed the track. Firefox confirmed both edits. No temporary window remained. During a separate automatic check, Windows reported a visible, non-minimized Edge window in three samples spanning 56 ms. The window never held focus or covered the center point of its bounds in those samples. A brief flash remains possible. The installed Chrome PWA retained a regular window throughout.
- **Rapid Next in Edge.** With a regular playlist window open, Next was invoked 161 ms and 69 ms after the virtual key in separate trials. Only the departing song was saved each time. No lingering chooser was observed. Both saves completed, leaving the interrupted-save cleanup path unconfirmed on the live site. Each popup removal returned the key to Add.
- **Audio.** Popup mute and unmute restored Chrome to 20%, Firefox to 26% and Edge to 27%. The Edge slider moved 27 → 28 → 27. Virtual keys started and paused muted Edge playback and restored 27%.
- **Restoration.** Test2 retained its original track. Chrome kept all nine tabs and the paused PWA at 0:04. The Chrome target, Stream Deck + default profile and foreground window were restored. The temporary profile, shortcut, captures and Firefox session were removed. The updated unpacked files remain on disk. The 312 installed package files and 309 backed-up files matched their respective builds. Browsing and playback history may remain.

**January 1, temporary windows and repeated checks.** On signed-in Windows Edge with `92e796e`, five automatic test2 checks produced five visible, non-minimized sample spans of 75–105 ms. Windows hit testing at a 5 × 5 grid inside the window returned the popup in three trials. No sample showed it taking focus. The tester removed the temporary profile and app window, restored the Chrome target, default profile and foreground, and verified the nine Chrome tabs and paused position. No playlist edits were issued.

- **Window timing.** A separate Edge app profile alternated the original and `9d75446` window code five times each against local HTML. All ten reads completed and cleaned up. The median span from first to last visible, non-minimized sample fell from 90 to 16 ms. Two revised trials had only one such sample. Each version registered hits in two trials and neither took focus in the samples. This measures window state, not rendered pixels. An initial extensionless fixture triggered a download and was excluded. Its file and both test profiles were removed.
- **Standalone Chromium model.** Each 177-second run used four simulated keys sharing three lists and 15 song intervals. Both versions resolved all 45 lookups, with at most one temporary page open, none left and no additional opens during two routine refresh rounds. All revised navigations began minimized and unfocused. Plugin CPU time was 0.50 s before and 0.47 s after. Plugin RSS rose from 62 to about 75 MiB in both runs. Summed browser RSS, including shared pages, rose from 791 to 893 MiB and 795 to 889 MiB respectively. These short runs cannot establish long-term memory behavior. An earlier fixture supplied the wrong list IDs and triggered retries. A corrected ten-minute run was interrupted and excluded.
- **Simulated time.** Over 12 simulated hours with mixed window permissions, 240 song intervals produced 4,320 reads including 720 initial lookups. The four keys retained the expected icons through 514 inconclusive periodic reads. Static checks and 841 Node tests passed. The revised extension was tested in isolation and was not installed in the signed-in profiles.

**January 1, installed `44db4e3` follow-up.** Package checksums passed. All 312 installed files matched the clean build and all 312 backup files matched `92e796e`. Only `background/playlist-tabs.js` changed in each extension. Chrome and Edge reloaded the unpacked extensions. Firefox temporarily loaded the same-ID development extension, connected and verified the original test2 entry. Closing Firefox ended the temporary load. The plugin bytes were unchanged.

- **Edge app alone.** Muted playback covered six songs in 902 seconds. None matched the one test2 ID verified in Chrome and Firefox. Of 305 virtual key samples about three seconds apart, 302 showed Add and three showed Checking at transitions. Each resolved to Add by the next sample. A separate paused app session on the actual test2 entry showed the Removable pattern. The sampled key masks for Add, Checking, Unknown and Removable matched distinct packaged icons at the observed rendering size. No playlist edits were issued.
- **Resources and windows.** Logged plugin private memory ranged from 77 to 81 MiB. This run cannot establish stability over hours. The transition monitor detected five temporary windows. Four registered at least one hit inside their bounds. The initial Edge lookup and the Chrome lookup also registered hits. No sampled temporary window held focus. Brief exposure remains possible.
- **Installed Chrome PWA alone.** With the regular window closed, the key resolved to Add and the temporary window closed. Chrome restored nine tabs, the same selection, test2 position and window bounds. Eight tab titles matched in place. The remaining title and in-page state were unverified. The PWA stayed paused at 0:04 and 20%. A separate temporary Chrome profile produced no diagnostic result and was excluded.
- **Restoration and fixtures.** Edge's native unmute returned 25%. The tester reset it to 27% before closing the app. The Chrome target, Stream Deck + default profile and original foreground were restored. Test profiles and import files were removed. Browsing and playback history may remain. Static checks and 24 focused Chromium tests passed. In a separate packaged Chromium fixture, all 45 app-only lookups started playlist navigation minimized and unfocused, with at most one temporary page open and none left.

### January 1 standalone playlist edits and extended playback

**Installed `44db4e3`, signed-in Windows.** With the temporary window option enabled, the Virtual Stream Deck key resolved to Add in each standalone app. One press saved the current track and the next removed it. The other browser independently verified the exact test2 entries through 1 → 2 → 1 in each trial.

- **Chrome windows.** During lookup, save and removal, the temporary window registered hit tests without sampled focus. The first two trials each had a single visible, non-minimized sample. The third spanned 21 ms. All three windows closed. Chrome restored all nine tab titles in order, the same selection and window bounds. In-page state was unverified.
- **Interrupted input.** With a regular playlist window open in Edge, Next was invoked 23 ms after the virtual key. Neither the departing nor the incoming song was added. No chooser remained. The live observation could not establish whether the chooser had opened. Five targeted Chromium fixture tests covered interruption, delayed or missing choosers and stale selections.
- **Edge app playback.** Two muted observation periods covered 6,498 seconds (37 track intervals) and 1,230 seconds (eight intervals). The maintainer attributed the pause signal that ended the first period to switching screens. Playback was active again when the first cleanup checked it. The gap is excluded. Of 2,606 virtual key samples, 22 showed Checking and all resolved to Add at the following sample three seconds later. The other 2,584 showed Add. None of the sampled track IDs matched test2. Logged plugin private memory ranged from 78 to 87 MiB.
- **Restoration.** Edge unmuted to 25%. The first slider focus check failed. The tester restored 27% and verified pause before closing the app. Chrome remained paused at 0:04 and 20%. The Chrome target, Stream Deck + default profile and foreground application were restored. The temporary shortcut, profile and import file were removed. Playback and browsing history may remain.

**Development build `6a18f36`.** The inspector test expected 12 checkboxes where 13 were present. The revised test checks control IDs and temporary window settings. All 67 locale, action and settings combinations passed with real SDPI components and a simulated host. Firefox validation initially reported two references to the unsupported Chromium window bounds event. Excluding the Chromium-only module and staging page from Firefox brought errors, warnings and notices to zero across 50 packaged files.

Static checks, 841 Node tests, 16 Python tests, 243 Chromium tests, 31 Firefox page tests and development package checksums passed. With the development extension temporarily loaded in signed-in Windows Firefox, the popup offered Add for an unrelated track and removal for the original test2 track. No edit was requested. Closing Firefox ended the temporary load. The installed files stayed on `44db4e3`. All 312 installed files and 312 backup files matched their respective builds.

**Isolated Chromium, local player and simulated keys.** Each build ran for two hours with four keys sharing three lists. All 144 alternating track intervals returned the expected membership for all three lists. Each run opened and closed 432 temporary pages, one at a time. All playlist navigations began minimized and unfocused. Routine checks reported the lists closed without opening more pages. A separate 50-minute control with automatic checks and toggling disabled opened none.

| Build | Median time for three results | Plugin RSS at start and end | Summed browser RSS at start and end |
| --- | ---: | ---: | ---: |
| `44db4e3` | 2.63 s | 62.2 → 84.1 MiB | 790 → 954 MiB |
| `6a18f36` | 2.82 s | 62.2 → 83.8 MiB | 789 → 974 MiB |

At minutes 40–50, median plugin RSS was 79.5, 80.0 and 78.8 MiB for the two builds and the control respectively. Median summed browser RSS was 886, 904 and 890 MiB. Browser totals include shared pages. The shorter control and single runs cannot establish a leak or attribute the timing difference to the change.

### January 1 mixed-version upgrade

The local 1.4.1 (`648d770`) and 1.5.0-dev (`4cf25d8`) package sets passed their checksum checks. Each upgrade order used its own temporary Chromium profile, fixed unpacked extension path and isolated plugin data directory. A single PIN pairing on 1.4.1 survived upgrading either component first and then both. The extension ID, token, plugin authentication file bytes and custom port remained unchanged across restarts.

An initial probe read only the legacy sync queue and saw no commands after a plugin restart. A second test observed the local player directly with the browser listener running. In all six stages the packaged plugin processed simulated Deck settings and events. The volume-up key moved 50 to 52 and two negative dial ticks moved 52 to 46. This checks compatibility with existing settings supplied by the host. Actual profile migration by the Stream Deck installer and signed store updates remain untested in this comparison.

### Contact deadline during command recovery

**December 31, 1.4.2-dev `2fa2395`.** A simulated clock crossed the renewed contact deadline while the plugin read the session. With the same test, `4ac78b2` failed to launch and `2fa2395` scheduled one launch, sent the waiting Toggle to the restored tab and retired the earlier volume input without replay. The initial real-timer sync test had timed out once and passed unchanged on rerun before the fix. Its exact cause remains unconfirmed.

The final local build passed 816 Node tests, 16 Python tests and four focused browser checks covering cold startup, concurrent workers, clock changes and popup input. Package checksums matched. No signed-in window or installation was changed.

### Playlist synchronization and extension popup

**December 31, 1.5.0-dev, covered player lookup.** On Windows Chrome with `bc98327`, the connected popup showed the menu error when the Music app was behind other windows. No Music menu was visible at the start. The player menu appeared after revealing the app, and a second lookup failed with that menu open. The same installed bundle timed out in a Chromium fixture that deferred menu rendering. The fixture modeled the delay. The live document's visibility flag and internal timeout were not measured.

On `d250b30`, with the previous menu dismissed and the app covered again, the real Chrome popup displayed Add and Play for test1 and test2 by the 615 ms sample. No menu was visible afterward. No edit or playback command was requested. All 146 extension files matched the backups before replacement and the new packages afterward. Chrome, Edge and temporary Firefox reloaded and connected. Only Chrome received the live popup check.

The new Chromium and Firefox fixture checked equal names, duplicate IDs, a conflicting song, a malformed response and a song change without a menu or edit. Static checks, 823 Node tests, 49 focused Chromium tests, five Firefox tests and local Firefox package validation passed.

**December 31, 1.5.0-dev.** Both Chrome toggle keys had temporary tabs enabled. At a natural song change, the Windows plugin on `5bc7e30` recorded display-only metadata for 181 seconds until the next song. The selected queue row and bar showed `Prefix - Title`. Both player sources reported `Title`. Video IDs, channel and artist credits agreed. A temporary read-only probe ran the previous and revised title checks back to back on the same live player. The former returned a conflict and the latter returned the full bar title. The probe was removed without changing playback or editing playlists.

The prior Chromium bundle withheld the title and timed out waiting for the next membership receipt. The revised fixture observed a change from present to absent without a press. Chromium and Firefox fixtures rejected a different selected row, watch target, response ID, channel, artist, bar title or conflicting queue title. The live probe verified title resolution only.

**Windows update to `bc98327`.** All 146 Chrome, Edge and temporary Firefox extension files were backed up and compared with the packages. Each installation changed only the page controls bundle and privacy notice. All three extensions reloaded and had local bridge connections. The Stream Deck plugin remained on `5bc7e30`. After the update, a natural Chrome transition between two prefixed titles supplied a track ID at the start of the new song and again 11 seconds later. The original failing song was not replayed. No playlist edits or playback commands were issued.

Static checks, 822 Node tests, seven focused Chromium tests, four focused Firefox tests, local Firefox package validation and package checksums passed. The Chromium automatic membership case passed three further runs.

**December 31, 1.4.2-dev `4ac78b2`.** Compared with the pre-refactor code, all 1,920 popup state combinations and 4,032 Deck image, title and dial combinations matched. Repeated sample captures in Chromium showed minor pixel variation during a drag even within one build. Both versions showed 50% at the midpoint. Firefox matched across all six captured states. The 226 headless browser tests passed. The subsequent contact deadline fix changed only the packaged plugin script.

**December 31, 1.4.2-dev `0bc8dbb`.** The Chromium toolbar fixture kept song buttons clickable and an open playlist stationary during mouse and keyboard edits. All eight catalogs fit. With sample data in Chromium and Firefox, the slider stayed open during a drag beyond the row. The icon returned on release or 700 ms after keyboard input. Reverse Tab and emulated touch also passed. Headless Windows Edge and Chrome showed the same 6 px and 12 px slider insets, unchanged button positions and an unclipped 100% with simulated input.

All 814 Node, 226 browser and 16 Python tests passed, along with static checks and Firefox package validation. All 308 installed files matched after backup and replacement of three popup files per browser. Chrome and temporary Firefox were reloaded. Foreground focus changed before the Edge reload, so the active Edge extension and signed-in popup interactions remain unverified.

**Background verification on the same build.** Separate headless Chromium profiles loaded copies of the Chrome and Edge installations. With a local Music fixture, both toolbar popups muted and unmuted, changed volume from 50 to 51 and back, and retained the restored state after polling. The playlist stayed open with no row clicks. Headless Windows Edge and Chrome ran the installed popup code with a sample player and simulated input (65 → 49 → 65). Headless Firefox used the sample player with pointer and keyboard input (65 → 50 → 65). An initial Firefox probe landed 7 px left of center at 37%. Repeating at the measured midpoint returned 50%. The signed-in browser windows were left untouched.

**December 31, 1.4.2-dev `7f6b4da`.** With sample data in Chromium and Firefox, Tab focus followed the 36 px backgrounds of Mute, the volume percentage, Like and Dislike. It previously followed the 44 px hit targets. Pointer probes at the horizontal center still registered clicks 2 px inside the top and bottom edges of each target and missed 2 px outside. The playlist confirmation ring stayed inside its row. Four focused Chromium toolbar cases, static checks and Firefox package validation passed. Only `popup.html` changed in each browser. All three Windows extensions were backed up and reloaded, and 308 installed files matched the packages. Pixel measurements used local fixtures.

**December 31, 1.4.2-dev `e693f5e`.** On Windows Chrome, the four test playlist controls stayed at the same height before, during and after expanding the slider. Esc restored the song buttons. In the temporary Firefox toolbar popup, Esc dismissed the entire popup, consistent with [Mozilla issue 1443758](https://bugzilla.mozilla.org/show_bug.cgi?id=1443758). Shift+Tab from the slider followed by Enter restored the buttons without closing the popup. Both browsers retained the displayed volume. No live audio, playlist or rating changes were requested. All three browser installations were backed up and reloaded. Only the six popup HTML and JavaScript files changed. All 308 files matched the packages afterward. Edge did not receive a live input test.

The local Chromium toolbar fixture changed volume by one step with a playlist open and preserved the playlist on Escape. All eight catalogs fit. With sample data in Chromium and Firefox, hovering over mute or volume highlighted only the corresponding part. The slider supported dragging and both directions of the transition. At 100% scale, the 65% text, rail, thumb and arrow shared a center line. Across 0%, 65% and 100% volume at 1×, 1.25×, 1.5× and 2× with two font configurations, the maximum measured offset from the rail was 0.67 CSS pixels.

Static checks, 226 Chromium cases, 16 Python tests, Firefox package validation and package checksums passed. One Node run timed out in the bridge startup case with a sync and one restored tab. Two isolated repeats and all 814 Node tests passed unchanged on rerun. The timeout cause remains unconfirmed.

**December 31, 1.4.2-dev `27a935b`.** The Chrome Music app showed a trailing `(feat. …)` credit in the bar and the queue row for the current video ID. Both player titles omitted it. On `3b343ac`, playback controls were available while Like, Dislike and Playlists were disabled. After reloading the extension, all three were enabled in a separate Chrome window and again in the original window. Both checks showed Add for test1 and test2. Playback stayed paused. No live rating or playlist edit was requested.

Both new Chromium fixtures failed before the change. Afterward the simulated rating reached the button and the toolbar saved once. A conflicting response ID, inconsistent queue rows, a different bar label and a remix suffix still blocked the exception. Static checks, 814 Node tests, 225 Chromium cases, four focused Firefox cases, 16 Python tests, local Firefox package validation and development package checksums passed.

All 308 Windows files were backed up. Only `background/page-controls.js` changed in Chrome, Edge and temporary Firefox. All three extensions were reloaded and installed files matched the packages. The signed-in song comparison covered Chrome only.

**December 31, 1.4.2-dev `3b343ac`.** Before the fix, reopening the Chromium toolbar dropped the pending state on both save and removal. A simulated change remained invisible for 8.3 seconds until the list was opened again. After the fix, the first read still showed the old count. The second read resolved each change without another edit, including after closing and reopening again during the second wait. The temporary tabs closed.

No lookup ran during 10.2 seconds with the popup closed. Reopening then checked normally. The song-change fixture initially kept the previous song in its save menu and timed out. With the menu bound to the new song, the popup looked up the new song without inheriting the earlier request.

A separate simulated Deck Add resolved in a newly opened toolbar after two reads and one save click. The SDK host received the pending icon and a read-only request. Static checks, 814 Node tests, 223 Chromium cases, 16 Python tests, local Firefox package validation and package checksums passed. Physical key input and the hardware display were not independently verified on this build.

On Windows, all 308 files were backed up before changing 13. The restarted plugin listened on port 17864 and all three extensions were reloaded. After an Add in the signed-in Chrome popup, closing and reopening showed test2 as present. Repeating this after removal showed the original absence. Edge and temporary Firefox showed test1 present and test2 absent. The temporary Edge tab closed. All 308 installed files matched the packages. These checks did not force a missing notification or delayed response on the live service.

**December 31, 1.4.2-dev `3febd8e`.** In local Chromium, two Add inputs for the same destination had previously made two clicks without a confirmation. The worker now delivered one click across sibling keys or a popup followed by a Deck key. A different list remained available immediately. A manual press after ten seconds succeeded. A closed list showed the old count on the first check and the new row on the second, with one save click. When neither check showed a change, the popup stayed unresolved. A Deck Add warning preserved both partial and duplicate indications. Controller fixtures covered stale reads and pushes in both directions.

The first Node run exposed an unavailable clock in two test contexts. The worker now uses the shared clock. An earlier Chromium test expected the immediate repeat to save again. It now checks both suppression and a later manual retry. Static checks, 814 Node tests, 221 Chromium cases, 16 Python tests, local Firefox package validation and package checksums passed. A separate focused run covered the combined popup and Deck inputs.

On Windows, all 296 files of `f524b77` matched before backup. All 308 packaged files matched after installation and after testing. The plugin-only restart required developer mode, so Stream Deck was restarted normally and the new bridge listened on port 17864. All three development extensions were reloaded. Edge initially had no player. Its management page exposed an empty load-error element, but the toolbar authenticated and connected after opening Music in a separate window.

Each signed-in popup started with playback paused and showed test1 present and test2 absent. Each added the current song to test2 once, showed a removal option, removed it with confirmation and returned to Add after closing and reopening the list. Chrome and Firefox returned to their original windows and tab counts. The temporary Edge window was closed. Firefox used the existing temporary extension. No signing or submission took place. The live checks did not force a lost receipt, duplicate save or delayed row, or exercise physical Deck hardware.

**December 31, 1.4.2-dev `8af32bd`.** In local Chromium, the opt-in Deck key checked a closed playlist, saved once on press and checked the next song. Each operation released its temporary tab. Separate simulated visible-menu and hidden-menu removals each targeted the sole matching entry once. An unconfirmed popup save resolved after the row appeared without another press. A confirmed Deck removal reached the popup before the simulated list changed.

The SDK fixture received the removable, inconclusive, restored and pending icons followed by a read-only membership command. The settings fixture covered 67 locale, action and settings combinations. Controller fixtures checked shared lookups, the two retry delays and backoff up to four minutes.

The initial Chromium run stopped early and the inspector assertion still counted 14 checkboxes. After including the new default-off checkbox, all 218 Chromium tests passed. Static checks, 812 Node tests, 16 Python tests, Firefox package validation and development checksums passed. No Windows installation, physical Deck, signed-in account or live Firefox check was performed on this build.

**December 31, 1.4.2-dev `ced51da`.** Two temporary lists closed after the popup reported one match and one absence. Only the second list received a save request without confirmation. After the next 30-second poll and two presses per key, the first key still expected a match and the second expected unknown. The simulated Music page recorded one save click. A separate unconfirmed removal with stale rows recorded one removal even after a toggle press.

The SDK fixture showed a check after an ordinary Add found the song, a question mark for two seconds after an inconclusive toggle, then the check again. A duplicate warning during those two seconds had previously allowed a quick toggle to remove the song in the local fixture. The same press now only checks membership. Controller tests preserved partial and duplicate indications.

Static checks, 809 Node tests, 216 Chromium cases, 16 Python tests and Firefox package validation passed. Earlier popup bridge and SDK fixture timeouts did not recur in the final runs. Package checksums passed and the packaged plugin and changed extension scripts matched the tested files. No signed-in, Windows installation or physical key check was performed on this revision.

**December 31, 1.4.2-dev `478e91d`.** After a popup reported a match, the first inconclusive poll changed the SDK image from a check to a question mark on `afe422b`. The same poll kept the check on `478e91d`. In local Chromium, two temporary lists closed after reporting one match and one absence. Both periodic reads returned unknown. The next two simulated toggle presses retained the respective expectations and made no edits with the lists closed. Static checks, 805 Node tests, six focused Chromium cases and package checksums passed. Only the plugin bundle changed from `afe422b`. Windows and physical keys were not tested on this build.

**December 30–31, 1.4.2-dev `afe422b`.** The shared policy matched `a31f0d1` on 7,366 destination inputs and 3,800 result combinations. A worker fixture rejected late observations after a document change or player closure. Chromium reported each temporary lookup once and retained periodic checks without the new subscription. The SDK fixture received all four membership icons. Firefox resumed an interrupted popup scan with simulated messages.

Static checks, 803 Node tests, 215 Chromium cases, 26 focused Firefox cases, 16 Python tests and Firefox package validation passed. An additional ESLint review found the same 25 diagnostics on both revisions, covering test entry points, timer callbacks and the bundled inspector library. The development packages passed checksum verification. Both extensions include the new worker module with unchanged permissions. No signed-in or hardware check was run on this revision.

**Local key synchronization, 1.4.2-dev `f524b77`.** In paired Chromium, a popup save or a song appearing in the open destination previously left the next Deck press reporting a match. After the change the popup receipt reached the plugin before the list changed. With the popup closed, the plugin also recognized the song appearing in the open list. Each path produced zero automatic edits and one removal on the next press. A local SDK host received the saved, duplicate, partial-match and absent icons from the bundled plugin.

The managed-tab test initially timed out waiting for a poll after the new observation had already reached the plugin. It now checks that observation, including a reload with the same track count. The original sequence passed with observation delivery disabled. Two temporary popup tabs each reported twice before the ownership check and once afterward.

Static checks, 802 Node tests, 215 Chromium cases, 16 Python tests, 26 focused Firefox player cases, Firefox package validation and development checksums passed. Five affected Chromium cases also passed separately on the final code after the temporary-tab change. Windows installations, signed-in accounts and physical Deck hardware were outside these checks.

**Local Deck and popup checks, 1.4.2-dev `62569e5`.** Before the fix, a Deck Add left the toolbar showing **+** after the list changed, or **?** on both rows when it interrupted the first read. Both Chromium fixtures timed out after ten seconds. After the fix, the popup showed the saved song and finished the interrupted scan. Each case logged one save. A Deck toggle removed one occurrence, dismissed the popup's pending removal prompt and restored **+**. Lookup tabs closed.

Static checks, 798 Node tests, 213 Chromium cases, 16 Python tests, Firefox package validation and local build checksums passed. Firefox 159 with simulated extension messaging resumed visible checks and skipped the fourth row. No Windows installation or signed-in account was changed.

**Local refactor checks, 1.4.2-dev.** On `f1cc918`, the shared policy accepted or rejected the same 4,500 combinations of playlist mode, expected state, result and partial-match flag as `6c13acd`. Static checks, 797 Node tests, 210 Chromium cases, 16 Python tests and the Firefox package check passed. The 26 focused Firefox cases passed after the player changes, before the popup scheduling and plugin changes. Windows installations and signed-in playlists were unchanged.

**20:10–20:11 KST, 1.4.2-dev `2fd8f5c`.** Before the fix, holding the mouse button or Space while **?** changed to **+** sent a save request on release in the local Chromium toolbar. After the fix both inputs sent zero requests, including a 123 ms mouse press. A fresh press on **+** saved once. A playlist that initially stayed unresolved until a manual check showed the match automatically when the remaining rows arrived after 450 ms.

On signed-in Windows, Chrome and temporary Firefox automatically showed test1 as present and test2 as absent. Tab counts returned to their starting values (Chrome 6 → 7 → 6, Firefox 18 → 19 → 18). Both players stayed paused at 0:19 and 0:06 respectively. No account edits were requested. All three extensions were reloaded and all 296 installed files matched the packages. Edge had no live player for this check.

Static checks, 797 Node tests, 26 focused Firefox cases and 16 Python tests passed. The first Chromium run returned `player-not-ready` in the mini player’s unchanged mute case. The isolated group and all 210 cases on a full rerun passed without changes. The cause remains undetermined.

**18:47–18:50 KST, 1.4.2-dev `674b01c`.** Opening the signed-in toolbar panel in Chrome and Firefox identified test1 as present and test2 as absent without pressing either row. Observed tab counts were 6 → 7 → 6 in Chrome and 18 → 19 → 18 in Firefox. Both players stayed paused at their initial positions of 0:19 and 0:06. No account edits were requested. All three extensions were reloaded and all 296 installed files matched the packages.

Local Chromium checked three visible rows, one additional row after scrolling, reuse of complete lists on song change, a fresh read for the partial list and cancellation on popup closure. Both a player change and a separate popup Next check preserved the scroll position and dismissed the previous song's removal prompt. Static checks, 795 Node tests, 207 browser cases and 16 Python tests passed.

The first Firefox fixture run passed 25 of 26 cases. In the covered removal case, the notification confirmed removal but the stale count was still one after 900 ms. The isolated case and a full rerun of all 26 passed without changes. The cause remains undetermined.

**06:20–06:25 KST, 1.4.2-dev `a8f4660`.** In signed-in Chrome and Firefox, a separate window held the private test2 playlist behind a selected blank or new tab. Each toolbar popup recognized the empty list, reported a successful Add and then confirmed removal. The foreground tab in the destination window stayed selected at each check. Reloading test2 after each sequence showed zero tracks. Neither player advanced (Chrome PWA 0:19, Firefox 0:06). Edge independently confirmed zero tracks, with no live player for popup edits. All three extensions were reloaded and all 293 installed files matched the packages.

In local Chromium, delaying the existing tab's rows by 450 ms previously produced a duplicate warning. Suppressing the row menu previously left the song in place. Both fixtures passed after the change with no tab activation, creation or closure. Static checks, 792 Node tests, 206 browser cases, 26 focused Firefox cases and 16 Python tests passed.

**06:04–06:10 KST, 1.4.2-dev `4a31df6` and `5ce7f42`.** With both destination pages closed, the Chrome popup identified one match in test1 and no match in test2. Neither redundant hint appeared. On `4a31df6`, Add saved the song to test2 and a fresh check found it. Removal was still pending after 7.8 seconds. A new check found the song still present.

On `5ce7f42`, the temporary tab could use Music's matching row command without displaying its menu. Chrome confirmed removal. Fresh checks in Chrome and Firefox showed the original membership in both lists. Each lookup returned the tab count to its starting value (Chrome 6 → 7 → 6, Firefox 18 → 19 → 18). The players stayed paused at 0:19 and 0:06 respectively. Edge showed zero tracks in test2. All three extensions were reloaded and all 293 installed files matched the final packages.

The Chromium fixture simulated a hidden playlist that never displays the row menu. It covered duplicate and partial matches, changed membership between lookup and confirmation, a single save and removal, and tab cleanup. Separate tab models covered interruption and user takeover. Static checks, 789 Node tests, 204 browser cases, 26 focused Firefox cases and 16 Python tests passed on the final revision.

**05:50 KST, 1.4.2-dev `250c30a`.** The Chrome toolbar popup targeting a paused PWA on `8f625f6` reported a track change and collapsed after about a second. Temporary diagnostics showed Music had returned the list and marked its chooser aria-hidden while the original bar was still readable behind the inert layout. The final scan lost the title confirmation and invalidated the selection.

Reading the original labels during dismissal fixed that sequence, but the first press in a new popup still collapsed once. The popup now discards stale rows and confirmations, keeps the panel open through a brief interruption and allows one fresh lookup within three seconds for the same player and song. It never repeats an edit. The warning is deferred during recovery.

On the final build, two immediate opens and one delayed open in fresh Chrome popups each showed both test playlists and stayed expanded through the four-second check. Firefox stayed expanded through five seconds. No warning appeared during these checks. Playback remained paused at 0:03 and 0:06 respectively. Edge was reloaded only. All 293 installed files matched the packages. Static checks, 786 Node cases and eight focused Chromium integration cases passed. Three focused player cases per engine also passed in Chromium and Firefox after the reader change.

**05:11–05:31 KST, 1.4.2-dev `8f625f6` follow-up.** Temporary Edge diagnostics on the previous build showed two separate failures. After the chooser opened, the popup's fresh reader lost the title while the player ID remained available. Reusing the document's reader keeps the original bar available for fresh label checks. With an inert layout, paired and standalone toolbar tests failed before the change and passed afterward. A changed label and a detached bar were also tested.

Edge's visible rating control and its three actions agreed on a different ID from the playing video. The new path requires matching playback responses and watch endpoint, the same rating model on the player bar and overlay, and consistent actions and rating state. Dislike confirmation checks the rating target even after automatic advancement. Local tests rejected stale or inconsistent bindings.

After removing diagnostics, the three Windows extensions were backed up for the changed files and reloaded. All 293 installed files including the unchanged plugin matched the packages. Signed-in toolbar checks found the following.

- Edge and Firefox applied Like and cleared it. Dislike advanced the queue in both. Returning to the original 3:33 song showed Dislike on in Edge and in a fresh Firefox window. Clearing it restored both buttons to off. The first Firefox return had shown both off, so advancement alone was inconclusive.
- Both browsers kept the panel open during Add and Remove. Fresh destination reads went from zero to one to zero in each. Chrome saved the paused 4:13 PWA song once. Firefox played it, navigated back to the destination, removed it with the popup still active and paused at 0:15. Fresh reads in Chrome and Firefox showed zero. The earlier Firefox loss of controls did not recur in this sequence.
- The original PWA and Firefox player ended paused at 0:03 and 0:06. Test windows were closed. The Firefox installation remains temporary. Chrome ratings, physical hardware and forced duplicate saves were outside this follow-up.

Static checks and 783 Node, 202 Chromium, 81 Firefox responsive and 16 Python cases passed.

**04:36–05:06 KST, 1.4.2-dev `0cc889d`.** All 293 installed files across the three extensions and Stream Deck plugin matched the build. Windows UI Automation used the installed toolbar popups with signed-in Music. Chrome targeted a PWA, Edge and Firefox targeted browser tabs. The Firefox extension was temporary.

| Popup operation | Observed result |
| --- | --- |
| Volume, mute, playback, Repeat and connection status | All three responded. Drag and release changed Chrome from 20% to 16%, Edge from 27% to 23%, and Firefox from 26% to 22%. Arrow keys restored the starting volumes. Mute and Repeat returned to their initial states. |
| Previous, Next, Shuffle and playlist playback | Edge and Firefox restarted the current track, advanced to another track, cycled Shuffle and started the one-song test playlist. Chrome's existing queue and rating were left intact. |
| Like and Dislike | Both Edge and Firefox reported a changed song on the same paused 3:33 test track. Both ratings remained off. Opening the song directly in Edge also failed to apply Like. |
| Add | Chrome saved the paused 4:13 song and a fresh destination read showed one entry. Edge and Firefox left the empty destination at zero with the 3:33 song. The panel sometimes collapsed. A separate explicit Add after an inconclusive check also left zero. Edge failed with the same 4:13 song as Chrome, including from the destination window. |
| Membership and removal | Reopening Chrome showed the saved entry. Cancel preserved it and confirmed removal restored zero. Edge recognized and removed a new Chrome-added entry, then rejected Add again. Firefox showed the removal prompt during playback, then lost its player display. Two fresh Chrome reads still showed one entry. Chrome cleared it. |

The Firefox test window required confirmation to leave the page. Its test track advanced beyond the intended pause while the popup had lost the player. After that window closed, a fresh destination check showed zero songs. The original Chrome PWA and Firefox tab ended paused at 0:03 and 0:06 respectively, with their original ratings and volume. Edge returned to the test song at 27% and its temporary windows were closed.

The source of the song-change warnings was unresolved in this run. The tests did not force duplicate saves, reset pairing, change ports or exercise physical hardware. Installed-window pixel reads were inconclusive. Local Chromium and Firefox sample renders showed matching rail and thumb colors at rest, on hover and during drag. Static checks, 783 Node cases, 200 browser cases and 16 Python cases passed despite the signed-in failures.

**Earlier read-only check.**

The 1.4.2-dev extension build `d77cf1ee1ec1` replaced the backed-up unpacked Chrome and Edge files and the temporary Firefox files on Windows. All three reloaded. The 96 backup files matched the previous build and 293 installed files matched the new packages, including the unchanged Stream Deck plugin. Firefox still requires a temporary load after restart.

The installed Chrome toolbar popup recognized the paused Music PWA. It offered membership checks and playback for both private test lists. Checking the second list showed the duplicate warning and a separate Add button. Cancel restored the check button. This read-only check did not exercise signed-in edits or playback from the popup. Edge and Firefox checks covered reload only.

Local checks passed 783 Node, 199 Chromium and 16 Python cases. Chromium opened the toolbar popup in eight languages. With a local Music fixture, paired and standalone popups distinguished same-name destinations by ID, sent one Add on a double click, canceled and confirmed removal, and played the selected list. The standalone test also exercised explicit Add after an inconclusive check.

### December 29 Edge and Firefox playlist keys

On `8ec137d` (1.4.2-dev) the maintainer confirmed that turning the physical Stream Deck + playlist dial only changed selection and pressing it played the first test list in Chrome. Windows UI Automation operated separate Virtual Stream Deck Add and Remove keys for the following trials. The private destination started empty. A separate window checked the count after each reload.

- **Edge.** The initial cued player returned `player-not-ready`. After brief playback and pause, Add saved one song. With the source window active, a second cycle showed one song after Add, one after pressing Add again and zero after Remove. No duplicate override was used. These counts do not identify which layer prevented another save.
- **Firefox.** A save attempt with the Music tab in the background timed out. With the tab selected and the menu closed, Add showed a save notification and a reload confirmed one song. A repeat showed Music's duplicate warning and the count stayed at one. Remove navigated to the destination but returned `player-rejected`. A later attempt with the pointer over the row timed out. Both windows still showed one song. Removing the single test entry through Music's row menu restored zero in both windows.

Both browsers intermittently reported `player-not-ready` after refreshing the separate list window. Those inputs do not establish duplicate prevention.

The original Deck profiles and Chrome selection were restored. The temporary profile and test windows were removed. Firefox returned to its minimized Music home tab paused at six seconds. Edge retained the updated unpacked extension after a 60-file backup. Firefox retained the [temporary extension until restart](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) with the existing signed 1.4.1 package on disk. All 62 Edge and 64 Firefox development files matched their packages. No signing request was submitted.

#### Separate playlist windows and Firefox menu visibility

On `ebb75bc` Firefox still reported `player-not-ready` after the second window refreshed. Refocusing the paused player allowed Add and Remove to complete. The first fixture had assigned `queueOnly` to a titleless playlist. Passing the actual extension observation through the registry reproduced the wrong selection. The extension classifies that document as empty. On `75e7fa6` it identifies browsing before the first song so the plugin can retain the previous live player. The regression test also covers a pending player ID followed by loss of identity.

Windows UI Automation pressed the Virtual Stream Deck keys on `75e7fa6`. A separate signed-in playlist window was refreshed to verify each count.

| Condition | Observation |
| --- | --- |
| Edge, paused at one second | Refreshing the second window before each key left the source usable. Add changed zero to one and Remove restored zero. |
| Firefox, paused at six seconds, source partially visible | Add and Remove worked with the second window in front. Removal from Music home also restored zero after navigating to the destination. |
| Firefox, source completely covered | Add timed out with zero songs. A separate Remove from home reached the correct row and edit action but timed out waiting for the menu. The list still held one song. Uncovering the window exposed the delayed menu. After dismissing it and returning home, the partially visible trial succeeded. Removal with the list already open also succeeded once while covered. |

These observations explain a menu timeout but do not establish the cause of the earlier `player-rejected`. The diagnostic extension was removed. All 338 installed files matched `75e7fa6`. Chrome playlist edits were not repeated on this build.

On `c863d55` the extension waits for the selected Firefox tab to become visible before starting an edit. The existing nine-second dispatch limit still applies. Windows UI Automation covered the paused Music home window with a separate private playlist window. Each trial used one Virtual Stream Deck press and a fresh reload of the separate window.

| Key | Fully covered for 11.2 seconds | Uncovered after about 2.25 seconds |
| --- | --- | --- |
| Add | Timed out. Zero songs and no late menu. | Music confirmed the save. One song. |
| Remove | Timed out. One song, no navigation to the playlist and no late removal menu. | Music opened the playlist and both windows showed zero songs. |

The test moved the covering window. The bridge did not focus another window or retry an edit. This check covered an active Firefox tab already obscured at dispatch. It did not cover hiding a window after a menu starts opening. The 778 Node tests, nine focused Chromium runtime tests and 19 Firefox page fixtures passed. The signed-in check used Firefox only on this revision.

Both runs ended with an empty test list, the original Deck profiles, Chrome target and minimized Firefox home player paused at six seconds. Temporary test windows and profiles were removed. The three changed extension files were backed up before the last update. All 338 installed files matched `c863d55` after reload. Firefox still uses the temporary installation.

**Covered edits.** A read-only Firefox probe observed Music's player menu and the destination's single-song command with duplicate checking enabled. A development trial obtained the chooser model through Music's own navigation component while the document reported hidden. On `637c6d0`, Add, repeat Add and Remove left one, one and zero songs. A later Remove after re-adding timed out. The player retained an unconfirmed save, a count of one and no rows. A separate reload showed one song.

On `75d9d2a` (code `211c48a`) this discrepancy allows one in-app read on a subsequent Remove. The count alone cannot authorize deletion. With the diagnostic extension removed, the covered Firefox player removed the remaining entry. Windows UI Automation then operated the virtual keys with the verification window fully covering the selected Music tab. That window retained focus and reloaded after each press.

| Sequence | Fresh destination counts |
| --- | --- |
| Add, repeat Add, Remove | 0 → 1 → 1 → 0 |
| Add, Remove | 0 → 1 → 0 |

No duplicate override was used. The counts do not identify which layer blocked the repeat. The player still displayed one song after the last removal while the reloaded verification window showed zero. These checks did not exercise a covered toggle, minimized window, inactive tab or physical key.

On `75d9d2a`, 779 Node, 16 Python, 33 focused Chromium and 20 focused Firefox tests passed. The three development extensions were backed up and updated, and all 338 packaged files matched after reload. Only Firefox had a signed-in edit trial on this build. Its installation remains temporary. The original Deck profiles, Chrome target and minimized Firefox home player paused at six seconds were restored. The temporary profile, diagnostic extension and test windows were removed.

**Covered toggle and delayed counts on `6b212e1` (1.4.2-dev).** Windows UI Automation pressed the same Virtual Stream Deck key with the Firefox player fully covered for Add and the separate playlist window fully covered for Remove. Reloading the playlist after each press confirmed 0 → 1 → 0. Separate Add and Remove keys also returned the list to zero. An early reload during a repeat trial still showed one song before a later read showed zero.

On a timed toggle repeat the covered playlist showed one song at 1, 3 and 5 seconds after Remove, then zero at 8 seconds without another press or manual reload. Reloading afterward confirmed zero. This observation does not identify which read updated the count or bound the delay. Browser fixtures separately verified one in-app read for a stale count and none for a current, visible, paginated or different list. Worker tests covered a tab switch during preparation, including a switch away and back.

Static checks and 781 Node, 16 Python, 34 focused Chromium and 21 focused Firefox tests passed. After backup and reload, all 338 installed plugin and extension files matched the build. This run used a temporary Firefox extension for signed-in edits. The original profiles, Chrome target and minimized Firefox home player paused at six seconds were restored. The test list was empty. The temporary windows and profile were removed.

### Long playlists

**December 30, 2026, `aceb7c9` (1.4.2-dev).** The account's two ordinary test playlists held one and zero songs. A temporary Firefox diagnostic ran the installed page bundle's inspection, membership, toggle inspection and Add duplicate checks against public playlists. No save, removal or playback was requested.

| Header count | Loaded rows at the end | Membership and toggle inspection |
| ---: | ---: | --- |
| 44 | 44 | Present for the first and last songs, absent for a verified missing ID |
| 200 | 200 | Unknown at 100 rows, then present for the first and last songs and absent for the missing ID |
| 196 | 183 | Unknown even without a continuation |
| 1,131 | 1,079 | Unknown at 100, 200, 900 and 1,079 rows, including a repeated ID at the end |

The largest list still showed 1,079 rows after further scrolling. The rendered rows and page model agreed. The reason for the discrepancy with the header is unknown. The Add check detected sampled loaded matches even on incomplete lists. These reads do not establish how Music handles a write.

With the diagnostic removed, a temporary Virtual Stream Deck preset pointed to the public 200-song list by ID. **Check current song** reported the paused song absent at 200 rows, unknown after a reload at 100 rows, then absent again after scrolling to 200. This bypassed the editable playlist chooser. The original Deck profiles, Chrome target and minimized Firefox player were restored. Temporary windows, profiles and diagnostic files were removed. All 338 installed files matched the build.

**December 30, 2026, `d638161` (1.4.2-dev).** A read-only diagnostic ran the updated page bundle in signed-in Firefox on the same 1,131-track public playlist. At 100 rows, membership and toggle inspection returned `found` for the first and last loaded tracks. At 1,079 rows with no continuation, both returned `found` for the first and last tracks, `duplicate` for the repeated ID and `unknown` for an unmatched ID. Results held with the window fully covered and the document hidden. The Add check detected each sampled match. No playback or edit was requested.

Automated tests covered the icon, inspector feedback and a toggle press that only refreshed the status. Static checks and the development build passed, along with 782 Node, 16 Python, 191 Chromium and 23 focused Firefox tests. The Windows plugin and Chrome, Edge and temporary Firefox extensions were reloaded. All 341 installed files matched the build and 11 backups matched the previous build. The diagnostic and temporary windows were removed. The original player positions and Deck profile were unchanged.

### Cross-browser playlist keys

**December 30, 2026, 03:04–03:17 KST, `fb9720c` (1.4.2-dev).** Windows UI Automation pressed Virtual Stream Deck keys against signed-in YouTube Music. Each browser played the one-track source playlist and paused. In each, a toggle produced a save notification and a second press without an intervening manual reload left the separate private destination empty on reload. In a separate Add → repeat Add → Remove sequence, fresh reads settled at 1 → 1 → 0. No duplicate override was pressed. Counts alone cannot identify which layer prevented a duplicate.

| Target | Additional observations |
| --- | --- |
| Chrome PWA | The paused player showed save feedback on the first toggle after idle. The destination showed a removal notification on the second. |
| Edge | An additional toggle at 03:05:03 returned `player-changed` and a fresh read showed zero. A later press saved one song. After a removal with the destination minimized for about 11 seconds, the restored window still showed one until reload showed zero. |
| Firefox | After restoring the player, both toggles ran with the selected destination tab fully covered. For the separate Add sequence the destination covered the temporary player instead. The first reload after save showed zero and the next showed one before repeat Add. |

The Edge worker reported `playlistStage=track`, `elapsedMs=275` and `documentChanged=false`. The [dispatch check](../../chrome-extension/background/browser-channel.js) selected the same tab but rejected the [song binding](../../chrome-extension/command-policy.js). The displayed playback position stayed the same. The diagnostic does not identify the mismatched field or establish that playback changed songs. This was the only logged playlist failure during the run.

Eight focused Chromium fixtures passed, including player conflicts, destination changes and dial delivery. Live input used virtual keys. Physical dial operation remains covered by the earlier maintainer check. The destination ended empty. Temporary windows and profiles were removed, the Chrome target and original Deck profiles were restored, and Chrome and Firefox remained paused at their original positions. All 341 installed files and 15 backups matched their respective builds.

#### Edge track check

**December 30, 03:24–03:27 KST.** A temporary trace on `fb9720c` recorded three more Edge toggles 17–22 seconds after the previous removal input, each after reloading the separate destination. All three returned `saved`. The subsequent toggles each returned `removed`, and fresh reads showed zero. No new `player-changed` appeared. The cause of the 03:05 failure remains unresolved.

Earlier in this follow-up, Music displayed a save notification but the first command returned only `requested`. The next toggle returned `unknown`. A reload showed one track. Another press reported `present` without editing and the following press removed it. This read-only behavior is distinct from the track rejection. The trace, test windows and virtual profile were removed.

**Development diagnostics on `50e576f` (1.4.2-dev).** A local Chromium fixture changed only the displayed artist between preparation and commit. The tab, video and key stayed the same but the track epoch changed. The toggle closed the chooser without editing. This demonstrates one possible rejection, not its occurrence in Edge. The development report now compares key, player ID field, epoch and effective video ID without retaining their values. A release-mode fixture rejected the input without recording those details.

Static checks, 784 Node tests, 16 Python tests and 17 focused Chromium tests passed. After a test-only adjustment all 67 browser launch tests passed again. The development packages built, all three Windows extensions were reloaded and 341 installed files and nine backups matched their builds. The original Deck profile and paused positions were verified. No signed-in rejection was captured with the new diagnostics.

### Consecutive playlist toggles

**December 29–30, 2026, 1.4.2-dev.** On `6b212e1` the Chrome PWA confirmed a save while the separate private playlist still showed zero. A second toggle without a manual reload left one song on a fresh read. A paired Chromium fixture returned `unknown` before the change. On `aceb7c9` it observed one in-app read and one removal using the newly loaded occurrence ID. A separate fixture reproduced the unknown indicator failing to recover, then verified that one press updated it without editing.

Windows UI Automation pressed the same Virtual Stream Deck key twice on `aceb7c9`. With the Chrome PWA, Edge and Firefox, the first press produced a save notification while the separate playlist still showed zero. The player stayed in front. No manual reload occurred between presses. A fresh read after the second press showed zero in each browser. In Firefox the player fully covered the selected list tab. On a timed repeat the list still showed one song at 3 and 8 seconds, then zero at 12, 18 and 25 seconds before reload.

With automatic tab management enabled, Chrome opened the list in an existing minimized window. With window restoration disabled, the second press timed out and a fresh read showed one song. Restoring the window allowed removal. Another two presses with the window restored ended empty without an intervening manual reload.

Static checks and 781 Node, 16 Python, 190 Chromium and 22 focused Firefox tests passed. The 5,000-row checks used local fixtures. All 338 installed files matched the build. Firefox retained its temporary extension. The private test list ended empty. Temporary tabs, windows and profiles were removed. Both Deck profiles, Chrome target, minimized windows and paused positions (Chrome five seconds, Firefox six) were restored.

**December 30, 2026, `61c0122` (1.4.2-dev).** A paired Chromium test reproduced `command-timeout` before the change. With a simulated minimized window and hidden document, the toggle dispatched one matching removal without opening a menu, selecting a tab or restoring the window. A mismatched occurrence waited for simulated manual restoration and then used the ordinary menu once.

On Windows, the signed-in Chrome PWA stayed paused at five seconds. A Virtual Stream Deck toggle targeted an existing private playlist in a separate Chrome window. Automatic tab management, tab switching and window restoration were off. Both trials started empty and Music confirmed the save.

- In the first trial a reload confirmed one track before the playlist tab was put behind a new tab and the window minimized. After the second press, a separate window showed zero tracks while the original window was still minimized. On restoration the original tab still displayed one track until reloaded.
- In the second trial the playlist was inactive and minimized before both presses, with no manual reload between them. A separate window showed zero tracks, as did the original tab on restoration.

In both trials the window stayed minimized during 12 seconds of observation after the second press. At 1, 5 and 12 seconds the new tab was selected and the PWA remained in front. These trials used a manually opened destination. The automatically opened tab and restoration option were tested separately in fixtures. Static checks, the development build, 783 Node, 16 Python, 193 Chromium and 23 focused Firefox tests passed. The three Windows extensions were reloaded and all 341 installed files matched the build. The temporary profile and test windows were removed and Stream Deck + returned to its original profile.

**December 30, 2026, `5c135e3` (1.4.2-dev).** A Chromium fixture reproduced the stale count when Music confirmed removal but retained the original occurrence. Chromium and Firefox then verified one in-app read for that occurrence or a stale count above an empty shelf, including an empty state without a contents array. A replacement occurrence, user interaction, a visible tab, pagination or a different destination prevented the read. Each case dispatched one removal.

The Windows Chrome PWA stayed paused at five seconds. After each confirmed save a Virtual Stream Deck toggle targeted the inactive playlist in a minimized Chrome window. The first trial reloaded the list to verify one track before minimization. The second used no manual reload between the successful save and removal. Both times, after 12 seconds with the window still minimized, a separate window showed zero tracks. The original tab also showed zero and the empty message on restoration without a manual reload. These observations do not establish whether Music updated on its own or the new read ran.

During setup, one initial press in the first trial and two in the second left the playlist empty on fresh reads. The inspector showed a recent `player-changed` error. Its cause and the result of each individual command were not traced. In the second trial a manual membership check reported absence before a subsequent save succeeded.

Static checks, development packaging, 783 Node, 16 Python, 193 Chromium and 23 focused Firefox tests passed. The three Windows extensions were reloaded. All 341 installed files and three backups matched their respective builds. The private playlist ended empty, the original Deck profiles and player positions were verified, and the test windows and temporary profile were removed.

**December 30, 2026, `fb9720c` (1.4.2-dev).** The previous trial period had one logged playlist failure at 02:02:42 KST. A temporary local trace on `5c135e3` then distinguished two successful read-only inputs. After a confirmed removal, the original Chrome tab had zero rendered and model rows, no continuation and a header count of one. A new window showed zero. The toggle returned `unknown`. After a manual reload the next press changed `unknown` to `absent` without saving. The trace did not reproduce the earlier `player-changed` failure or identify which earlier inputs were read-only.

With the trace removed and `fb9720c` installed, the Chrome PWA confirmed a save. A reload showed one track before the destination tab was put behind another tab and minimized. After pressing the toggle, restoring the window showed a count of one without the track row. With the PWA back in front, one press restored the zero count and empty message without manual reload. The following press produced a save confirmation. A final toggle produced a removal notification and a fresh read showed zero. The count can still lag until a press. No new playlist failure appeared in the plugin logs.

The paired Chromium test reproduced the stalled `unknown` result before the change and verified a read-only recovery followed by one save. Separate tests rejected a conflicting player and a destination change during preparation, retained distinct development diagnostic stages and issued no edits. Static checks, packaging, 783 Node, 16 Python, 196 Chromium and 24 focused Firefox tests passed. All three Windows extensions were reloaded. The 341 installed files and 15 backups matched their builds. Temporary profiles, windows and diagnostic code were removed. The original profiles and paused player positions were verified.

### December 29 signed-in playlist toggle

**Chrome and Edge follow-up on `6b212e1` (1.4.2-dev).** Windows UI Automation pressed Virtual Stream Deck keys with the signed-in player in front. The Chrome PWA was paused at seven seconds. Edge played a test song briefly and paused at one second. In each browser, reloading the separate private playlist window after each input showed 0 → 1 → 0 for two presses of the same toggle and 0 → 1 → 1 → 0 for Add, repeat Add and Remove.

In both browsers the separate window still showed zero after Add and one after the standalone Remove before reload. The trial did not test a second toggle against an unrefreshed window. No duplicate override was used. The counts alone cannot identify which layer prevented another save.

The test playlist ended empty. The Chrome PWA returned to the original one-song list at seven seconds. The Chrome target and both Deck profiles were restored, temporary windows and profiles removed, and all 338 installed files matched the build.

**Remove after re-adding on `8ec137d` (1.4.2-dev).** After backup, Stream Deck restart and Chrome extension reload, all 212 installed files matched the build. Windows UI Automation pressed separate Add and Remove keys on a temporary Virtual Stream Deck profile. A fresh read in another Chrome window showed one song after Add. Remove left the PWA showing zero while the second window still showed one. Add restored the song. About 2.3 seconds later the PWA showed one song and a single Remove press returned it to zero. Reloading the second window confirmed zero. The original one-song list was restored with playback paused at four seconds. Both original profiles were reselected and the temporary profile and window removed.

The live run did not establish whether the row was missing on the last press. A paired Chromium fixture with only the updated count timed out before the fix. Afterward it observed one in-app navigation and one removal using the new occurrence ID. A missing row that never appeared caused no removal. Separate fixtures reproduced partial chooser results and a lost dial selection before the fix, then verified that an incomplete refresh preserved the library and start selection. Physical inputs and signed-in Firefox and Edge were outside this run.

All 774 Node, 16 Python and 19 focused Firefox page tests passed. Of 185 Chromium tests, one cold-start rating test failed during parallel execution because the saved song ID was missing after closing a tab. All 33 runtime tests passed on a separate unchanged rerun. The cause remains unresolved.

**Repeat saves on `3fd308d` (1.4.2-dev).** Windows UI Automation used the signed-in Chrome PWA player menu twice for the same paused song and initially empty destination, independently of the Deck. The second selection showed `이미 재생목록에 추가된 트랙입니다.` and offered `무시하고 추가`. The override was left untouched. A separate Chrome window showed one song after each reload. Removing the probe restored zero. These were sequential UI selections. HTTP request counts and simultaneous submissions were not measured.

After backing up and replacing two extension files, all 208 installed files matched the build. Virtual Stream Deck Add saved one song. Remove left the PWA showing zero while the other window still showed one. With both copies open, Add restored the song. Another press showed the circled check and a reload confirmed one song. The PWA showed a count of one but no accessible song row. An immediate Remove left one song. After leaving the destination, Remove reopened it and both windows showed zero. The original playlist retained one song paused at four seconds. Both original profiles were restored and the temporary profile and windows removed.

Paired local Chromium tests reproduced both failures before the fix. The revised tests counted one save click across repeated Add presses with two stale copies and allowed re-adding the confirmed removed entry. Multiple tabs still blocked toggling. All 773 Node, 184 Chromium and 17 focused Firefox page tests passed. Physical controls and signed-in Firefox and Edge were outside this run.

**Multiple playlist keys on `44e3fff` (1.4.2-dev).** In signed-in Windows Chrome, the PWA held a paused song from a one-song playlist. A separate Chrome window on another display showed an empty destination. Windows UI Automation pressed Virtual Stream Deck keys. A preset Add changed both the destination toggle and the automatic indicator to checks. Separate Remove changed both back to plus. While the destination tab still showed the old rows, pressing Toggle showed a question mark. Reloads confirmed one song after Add and zero after Remove.

In a second cycle the destination still displayed zero after a confirmed save. Pressing Add again showed a circled check. Reload confirmed one song. Remove restored zero. The original playlist retained its song. Its indicator briefly showed unknown while returning from the destination. The PWA returned to the original playlist paused at four seconds. Both Deck profiles were restored and the temporary profile and test windows removed. All 208 installed files matched the build.

Only the destination was edited. Automated tests covered three same-name playlists and a song change during delivery. All 773 Node tests and 16 focused Firefox page tests passed. After an interrupted Chromium run, all 180 tests passed in two groups (150 and 30). This run did not exercise physical controls or signed-in Firefox or Edge.

**Expanded and minimized windows on `7fd5053` (1.4.2-dev).** In a 516 × 860 Windows Chrome PWA, expanding the player hid both compact bars and changed the route to `/watch`. Load playlists failed on `6e8b7f0`. A read-only probe found a visible main panel with the matching song title, player and Save endpoint. On `bb2e300`, Add saved once and Toggle removed the song. After a fresh load the empty list returned unknown. Music supplied an empty-state message and a zero count but omitted the contents array.

With the final build installed, Windows UI Automation pressed Virtual Stream Deck keys against a separate Chrome list on another display. The toggle showed plus before and after minimizing the expanded PWA. Pressing it restored the player and showed a check. Reload confirmed one song. Restoration changed the outer width from 516 to 891 pixels. After narrowing the PWA again and minimizing the list window, Toggle restored that window and returned to plus. Reload confirmed zero songs. At 516 pixels the separate Add and Remove keys also produced one then zero songs on fresh reads. Remove navigated to the destination.

The test list ended empty. The original one-song list, maximized PWA, paused song at four seconds and both original Deck profiles were restored. The temporary profile, diagnostic extension and test tabs were removed. All 208 installed files matched the build. All 772 Node and 179 Chromium tests passed, as did three targeted Firefox fixtures. This run did not test physical inputs, live Firefox or Edge, or edits with window restoration disabled.

**Playlist settings on `6e8b7f0` (1.4.2-dev).** All 208 installed plugin and Chrome extension files matched the build. The open Stream Deck inspector retained the old text until another key was selected. In a temporary Stream Deck + profile, the Korean inspector loaded two playlists from signed-in Chrome. Direct selection showed no warning. Choosing a preset showed one line about duplicates, replaced by one line about immediate removal when toggle was enabled. Returning to direct selection cleared the warning.

Remove and Play retained their destinations without extra hints. Enabling temporary tab switching on Remove left it off on Add. The membership check reported one occurrence. The dial retained its second starting list after reselection and the device preview showed `2/2`. The inspector's small icon field appeared blank on reselecting the playlist, volume and current-song dials. All three appeared in the device preview.

The temporary profile was deleted and the original page and key reselected. This check used the Windows app editor without physical input, playback commands or playlist edits.

**Inactive tab follow-up on `55706c9` (1.4.2-dev).** A temporary Virtual Stream Deck profile targeted the same private playlist in signed-in Windows Chrome. The tab switch was off by default and enabled only on the toggle key along with automatic tab management. The first press opened an inactive list. The next press saved the paused probe song. The check icon and one registered occurrence agreed.

During removal the list tab became active about 530 ms after input and the original tab returned at 2,202 ms. These times sample the Chrome window title in one trial. The key returned to plus without a manual check. Both the loaded list and a fresh reload showed only the original song. No new playlist failure appeared in the plugin log. The Play key started the original song in the restored PWA.

The intermediate checks distinguished three failure modes.

- A paused Add timed out on `7e178ef`. The loaded list showed no match but reload showed one. A fixture withholding only the post-click observation now yields `requested` after one click. This does not establish where the earlier live timeout occurred.
- On `d064c22`, removal succeeded but the key still showed unknown after nine seconds. A local check during a managed reload reproduced an unknown result. Waiting for the new rows allowed the same check to report absent.
- On `b07837f`, tab switching coincided with `player-changed` and left both songs in place. The site's menu removed the verified probe. With two paused local players, publishing the temporarily selected list changed the selected player ID. Ignoring only that temporary foreground signal kept the original ID. Manually choosing a third tab still cancelled the edit.

The final installation matched all 208 packaged files after backup. The temporary profile and test tabs were removed, both original profiles were reselected and the maximized PWA was paused at 4/213 seconds. Playback history was retained. The latest trial did not cover physical hardware, multiple destinations, a minimized or narrow player, or live Firefox or Edge.

At `55706c9`, 772 Node tests and all 178 Chromium tests passed. An earlier default-parallel Chromium run had five timeouts and one later run was interrupted. The completed rerun used two concurrent test files with unchanged time limits. The 20 Firefox page tests passed at `d064c22` with the same page control bundle. They did not exercise the subsequent worker changes.

**Installed retest on `8c70a42` (1.4.2-dev).** After backup, four plugin files and six unpacked Chrome files changed. All 208 packaged files matched their respective builds in both the backup and the final installation. The CLI reported a restart but Stream Deck logged a developer-mode restriction. A normal app restart produced a new plugin process. After reloading the extension and PWA, the inspector showed both components connected without a new PIN.

Windows UI Automation pressed three Virtual Stream Deck keys in a temporary profile. The private list started with one song. Every edit targeted the same second song. Results below use the site's rows after a fresh load, independently of key feedback.

| Condition | Observed result |
| --- | --- |
| Maximized PWA showing the destination | Toggle saved once. The loaded page initially retained the old row count. After reload, Add without toggle showed the circled check and left exactly one probe. Toggle removed it and returned to plus. Play started the original song. |
| PWA and a separate Chrome window on another display | With automatic tabs enabled, the first press opened a background list and changed unknown to plus. After saving, the check reverted to unknown. The tab still showed one row when selected. Reload showed two and restored the check. Toggle removed the probe. |
| Narrow PWA (516 × 860 outer pixels) | With the player expanded, two quick presses gave an alert and no edit. Membership remained unknown after playback resumed. Collapsing the player restored plus. Two quick presses then saved exactly once. The separate Remove key navigated to the list and timed out, but the probe was gone. |
| Restore minimized windows enabled | The minimized PWA reopened and saved once. With the separate Chrome list window minimized, toggle restored that window and removed the probe despite a timeout. |
| Regular Chrome player and automatically opened inactive tab in the same window | After Add during playback, two membership queries reported one match. Toggle removal timed out. Activating the tab and reloading twice still showed the probe. The site's menu removed the verified probe row. |

The three `command-timeout` results included two completed removals and one retained entry. Recheck the destination before retrying. The timing of the background refresh and the cause of the narrow player failure remain unresolved.

The last reload showed only the original song. The maximized PWA was paused at 4/213 seconds. The temporary profile and test tabs were removed, the original virtual and physical profiles were reselected and the updated installation was retained. Playback history was left intact. All 44 local membership, inspector and rendering tests passed, including a three-choice dial fixture. This run did not exercise physical controls, multiple signed-in destinations, Firefox or Edge.

**Earlier installed baseline and interim probes.**

The installed Windows plugin bundle and unpacked Chrome extension files matched `b06f962` (1.4.2-dev). Windows UI Automation pressed Virtual Stream Deck keys in a temporary profile using the same private destination as the configured physical Add key. The original list contained one song. A different song served as the probe. Checks used the current-song key, membership query, on-screen key icons, plugin log and the site's own track rows. No physical key, Firefox or Edge was exercised in this run.

| Condition | Observed result |
| --- | --- |
| Chrome tab playing while the PWA was paused on a different song | The Deck continued to target the PWA. Its standalone priority outweighs playback in a regular tab. No edit was attempted with mismatched targets. |
| PWA with the list displayed | One paused Add attempt left the player menu open and logged `player-changed`. A playing attempt showed a check, then a question mark. Reloading revealed two tracks. |
| PWA on Home | With no matching list open, a press returned unknown. With the list in a separate minimized Chrome window, Add succeeded even though the icon initially showed unknown. Reload confirmed the extra song. |
| Chrome player with the list in a separate window | A normal playing window saved once. The small window (1120 × 810 outer pixels) showed an alert and no addition after reload. |
| Minimized Chrome player, separate list window | Both trials logged `player-changed`. In the first, the window was restored about four seconds after pressing and a reload showed the new song. In the second, the player stayed minimized for about ten seconds and a reload showed no addition. The effect of restoration timing is unresolved. |
| Toggle removal | The song remained in the list in the maximized, narrow, minimized and background PWA, on Home with a separate list, and in Chrome with a separate or hidden list tab. Several failures showed `player-changed` despite one confirmed match before and after pressing. A small Chrome player and its minimized state showed unknown and an alert. |
| Separate Remove key | Chrome navigated to the correct list, then logged `player-rejected`. Both tracks remained. |

**Removal diagnosis.** A read-only inspection in Chrome found two rows. In each row, the selector in [prepareRemoval](../../chrome-extension/player/playlist-commands.mjs) matched three visible, enabled buttons for Like, Dislike and the action menu. The first two were inside `#top-level-buttons`. [chooseControl](../../chrome-extension/player/dom.mjs) rejects multiple available candidates. The probe row and shelf had matching entry IDs and its removal action targeted that entry. The fixture at `b06f962` had just one candidate. A failed toggle preparation in that build could also fall through to the [worker's generic player-changed result](../../chrome-extension/background/tab-commands.js), so this code alone does not establish a song change.

**Recovery.** Successful additions could leave the loaded page unchanged until reload. Never infer that retrying is safe from an error icon. Each observed addition was reversed with the site's menu for the verified probe row. A fresh list and the restored PWA showed the original single song. The player was paused at its original four seconds. The temporary virtual profile and test windows were removed, and both Deck profiles were reselected. Playback history was not cleared.

**Follow-up on 1.4.2-dev.** In the signed-in Chrome PWA, opening a row menu made `ytmusic-app-layout` inert. Excluding rating buttons alone let preparation succeed but the final row check failed. With the captured layout used for read-only evidence, the same row, shelf, entry and removal action passed revalidation and the membership scan returned present. At 501 CSS pixels, Music could expose two compact bars and fold the regular menu. The revised trigger opened a visible Save item targeting the paused song. The probes left the original single track intact. The player was back at 4/213 seconds, paused, with the PWA maximized and DevTools closed.

While the PWA stayed minimized, the menu had no rendered box after a 9-second observation budget. It appeared upon restoration. The worker now waits before opening a menu in a minimized edit window. The paired Chromium fixture simulates restoration, a slow menu spanning a status publication, an inert layout and a separate list tab. It checks single delivery and blocks stale repeats. The interim probe did not install the revision or press the final edit control on the account.

Automated checks at `0b05a01` passed with 769 Node tests, 173 Chromium browser tests and 18 playlist-focused Firefox browser tests. Browser cases use local pages. Window restoration in the paired test uses simulated window state.

**Guarded toggle revision.** On local Chromium pages, the earlier build removed a newly added entry while the last membership reply was absent. A save-only key also clicked after a positive lookup in another tab. The revised paired tests observed no write on a stale plus, stale check, unknown indication or confirmed duplicate. A verified zero count and empty shelf allowed an absent result. A paused simulated PWA kept transport priority but a different playing tab blocked playlist editing.

The optional tab test created an inactive Chromium tab on a key press, observed a reload after a confirmed edit and verified no further reload after user activation. Window state and restoration were simulated. All 176 Chromium tests passed. After the final display timing change at `50489fc`, the four affected paired cases passed again. The Firefox page suite passed 19 playlist-related cases. All 772 Node tests and 16 Python tests passed. These tests did not involve a signed-in account or physical hardware.

### December 29 playlist feedback

The maintainer reported that Music blocked a duplicate with `이미 재생목록에 추가된 트랙입니다.`. This confirms the site's behavior in that trial. The new key feedback was tested separately.

In Chromium and Firefox, saved Music components with synthetic data rendered a named save notice and the reported duplicate text. Each intercepted click reached the selected row once. The page returned `saved` and `exists` respectively. The first offline harness blocked its own notification listener and returned `requested` twice. Moving the listener before the click interception produced the expected notices without changing product code.

Local page tests rejected an old success, a hidden duplicate and a notice naming a different playlist. Simulated Stream Deck tests covered key and cover icons, the two-second reset and changing a destination during delivery. No signed-in save or physical key was used to verify the new icons.

**Removal, play key and dial.** In Chromium and Firefox, offline Music components rendered a synthetic playlist entry and its menu. The removal command reached the matching service item once. Intercepting the click prevented an edit and produced an unconfirmed result. Separate offline navigation probes observed the requested playlist page and the synthetic list ID in a playback request. External requests were blocked.

Local fixtures rejected a changed song or entry ID, a mismatched playlist, multiple matching entries, extra edits and a repeated commit. A paired Chromium fixture exercised both keys and the dial through the bridge. Closing the Music tab before pressing Play opened the preset URL with an unconfirmed result. Settings and display tests covered reopening the dial, a failed refresh, wrapping, equal names, rotation during delivery and press-only playback. These checks do not establish signed-in removal, successful autoplay, complete loading of long lists or physical dial operation.

**Read-only toggle feasibility.** A paired Chromium fixture passed the Deck song ID to the existing shelf reader in a second, inactive Music tab with a different song. The test harness supplied the rows and performed the lookup. The reader distinguished zero, one and two matches on aligned lists and flagged partial lists with and without a match. The original playback URL and song epoch stayed unchanged. A subsequent volume command moved the original player's volume from 50 to 54 and left the other at 50.

Playwright's default focus emulation reported the inactive document as visible. A separate temporary Chromium profile with focus emulation disabled confirmed `document.hidden`. The target held during playback, pause and playback behind an unrelated tab. When the original player paused and the inactive player started, the bridge selected the newly playing tab. Any pending membership result must be discarded on a target change.

This shows that already loaded rows can be read without navigating the player. It does not establish automatic loading in a hidden tab. The earlier [background loading trials](#december-28-playlist-saving) stalled at 100 of 268 tracks. A signed-out request for the public playlist HTML yielded no track rows. No signed-in changes or account-wide membership scans were performed in this experiment.

**Add key toggle.** In the local paired Chromium fixture, the playlist tab was paused on a different song. An absent song led to one save in the player, and one match led to one removal by entry ID in the playlist tab. The original song kept playing without navigation. Duplicate, partial, unchanged post-edit and closed lists produced no extra clicks. A list becoming partial after the menu opened canceled the removal. The same fixture passed with focus emulation disabled and `document.hidden` true. Chromium and Firefox page tests also stopped a same-tab removal when the song or list changed before commit. These were simulated Deck inputs and local Music pages. Signed-in behavior and hardware were not tested.

The existing startup test with a final sync and one restored tab timed out twice while the browser suite was also running. It passed alone and in the separate 768-test Node run. The cause remains unresolved. All 171 Chromium, 16 Firefox playlist-related and 16 Python checks passed.

**Automatic Add key indicator.** With a local Chromium player and an inactive playlist tab, enabling the setting returned `duplicate`. Changing the playing song returned `absent` without a key press or tab activation. The SDPI fixture retained the destination after enabling the checkbox. Simulated Deck tests covered shared reads, expiry, stale results, cover overlays and save-only presses. No physical key or signed-in playlist was used for these checks.

**Membership cache.** The paired Chromium regression now uses the plugin's inspector request and the extension's packaged reader. A second run verified the inactive document was hidden. Partial lists with zero or one match, duplicate tabs and a closed destination returned `unknown`. Complete fixtures returned `absent`, `present` and `duplicate`. The original player retained the next volume command. Chromium and Firefox page tests counted one full scan for three different songs and exercised expiry, an edit revision, mismatched row data, pagination, hidden rows and navigation. Inspector tests dropped stale results after track, tab and pairing changes. These tests used local pages and simulated Deck events. A cached result describes the page and cannot establish server-side membership.

### December 28 playlist saving

**1.4.2-dev feasibility check.** The following site actions used Windows UI Automation on a paused song. The extension did not issue a save command. No Stream Deck playlist action was installed.

- In the Korean player menu, `현재 재생목록에 추가` appends to the playback queue. An initial substring match invoked that command in error. After comparing the trailing copies against the current song, the test removed two copies from the temporary Chrome window, one from the existing Chrome app and four from Firefox. The resulting queues had one, one and two entries respectively. The two distinct leading Firefox entries were preserved. There was no pre-test queue snapshot to prove exact restoration. The original player panels were closed and Firefox was minimized again.
- The exact `재생목록에 저장` command opened a chooser in Chrome. It initially showed one option. A uniquely named test playlist was created only after changing the default public visibility to private. The chooser showed two options and the test row reported zero tracks. Selecting that row closed the dialog and the list showed one track. Reopening the chooser showed one track on the test row. Selecting it again left one track after reload. No duplicate override was pressed. The transient notification was not captured in full. This does not establish a reliable duplicate signal or preflight membership check.
- The test playlist was deleted through its own header menu and confirmation dialog. Its entry disappeared and the original Chrome app's chooser again showed only the initial option. The temporary browser window was closed. In a separate check with the Chrome app minimized, the save item was not identified after 1.25 seconds. Restoring the window exposed 13 menu items. Selecting the exact save command then showed one option. Closing the dialog left zero menus and zero dialogs. On Firefox the exact save command dismissed the menu but no chooser was identified through accessibility in either the minimized or restored window. The cause is unknown.
- Chromium and Firefox fixtures exercised the read-only probe against separate queue and save labels, hidden and disabled controls, duplicate IDs, multiple dialogs and partial selection evidence. A Chromium extension worker injected the bundled function into a local Music page. The clipboard filter rejected arbitrary names, URLs, IDs and invalid counts. These tests do not verify live DOM coverage.

**Read-only follow-up.** A temporary diagnostic extension inspected the paused Windows Chrome app with one Music tab. Windows accessibility commands opened the exact Korean save item and closed the chooser without selecting a destination. The test removed the extension and verified that the test window and temporary Windows folder were gone.

- The 13-item menu had one save navigation item and one queue service item. The original service-only probe missed Save. The updated module matched the save item's video ID to the player. The dialog itself provided no direct video ID in the fields checked.
- The only visible destination was Liked Music. Neither an ID attribute nor a playlist link identified it. Its row model supplied one ID matching a single entry in the chooser model. No checked, pressed or membership signal was observed. The hidden chooser retained an entry after closing. The probe reported zero open dialogs and omitted row evidence.
- In the saved Music UI on Chromium and Firefox, four synthetic same-title rows produced identical markup. The original probe found zero IDs and the revised probe counted all four supplied IDs. Three supplied membership values were observable in the models. This does not establish that Music supplies those values on real accounts. Separate fixtures exercise conflicting and repeated IDs, partial rendering, reordered entries, renamed rows and stale menu targets.

**Private playlist follow-up.** Windows UI Automation created a new private list in a separate Chrome window. A temporary read-only extension compared the page URL with the visible option and chooser data. Before and after the first save, exactly one row and one model entry matched the page's playlist ID. The row changed from zero tracks to one. Neither snapshot exposed checked, pressed, selected or `containsSelectedVideos` evidence on that row.

- The first selection used the paused player's save menu. After reload the list had one track and the player no longer supplied a video ID. The second selection therefore used the sole saved row's menu. Both selections showed the test name, `저장되었습니다` and `변경`. No duplicate override was pressed. After another reload the list contained two watch links with **one distinct video ID**. The test deleted the private list, verified its name disappeared, removed the diagnostic extension and its files, and closed both test windows.
- The earlier player-menu trial ended with one row. The entry point and reload sequence differed, so the cause of the different outcomes is unresolved. A save notification cannot establish that a duplicate was prevented.
- The development probe now compares the open playlist URL with chooser IDs and counts matching and repeated video IDs in rendered playlist rows. Chromium and Firefox fixtures cover missing player data, conflicting sources, partial rows, recommendations and stale shelves. The live test used separate instrumentation.

**Long playlist follow-up.** A signed-out Chromium session reached a Premium page. In Windows Chrome, a separate window displayed a [public playlist](https://music.youtube.com/playlist?list=PLRXZN7fxv1BAlKxNnehJ7T5k4VAhZFNpz) with 268 tracks. Scrolling to the last loaded row twice produced the following observations. No tracks were played or saved. Both test windows, the temporary read-only extension and its files were removed.

| Loaded rows | Video IDs in shelf data | Continuation items | Development probe |
| ---: | ---: | ---: | --- |
| 100 | 100 | 1 | `partial` |
| 200 | 200 | 1 | `partial` |
| 268 | 268 | 0 | `aligned` |

The first implementation missed the count in the second of three subtitle segments. After correction, the temporary extension ran the development shelf inspection function on the full page and on reloads at 200 and 100 rows. The final loaded ID supplied as a test target matched once in each source. The player supplied no current ID. The separate browser fixture places the target at row 268 throughout loading and tests a delayed redraw.

**Background loading.** A temporary diagnostic extension opened the same public playlist in a new tab in its own Windows Chrome window. It checked the URL, document and visibility, then scrolled the last identified row into view once per batch. Times run from tab creation to the first aligned sample or cleanup after a timeout.

| Window and tab | Last count | Time |
| --- | ---: | ---: |
| Visible, selected | 268 | 10.25 s |
| Visible, inactive | 100 | 12.24 s timeout |
| Minimized, inactive | 100 | 12.28 s timeout |
| Minimized, selected | 100 | 17.88 s timeout |

The inactive tab still showed 100 rows after 20.63 s. Selecting it without scrolling again left 100 rows at 37.72 s. In a separate run, centering the last row twice while hidden left 100 rows at 14.20 s. Selecting that tab and scrolling again reached 268 at 23.67 s. That sequence changed both visibility and scrolling. It does not identify the cause. The product never switches tabs for this check.

Stopping after the first scroll left 100 rows at 2.02 s. The harness removed each test tab. Existing Music tabs had the same selection and audible flags before and after each run. Continuous playback and Stream Deck target selection were not measured. The test window, temporary extension and files were removed. No playlist edits were made.

With 5,000 synthetic rows already rendered, the final runs including the test round trip took 131 ms in Chromium and 65 ms in Firefox. Separate fixtures advanced the clock during inspection and exceeded the row limit. Both conditions suppressed incomplete counts.

All 753 Node tests and 10 Firefox playlist tests passed. In the first Chromium run a saved volume command returned `player-changed` before the stale URL fixture reached its injection checkpoint. That test passed alone and all 161 tests passed on the unchanged rerun. The cause remains unknown.

**Development key.** The earlier probe remains read-only. A hidden tab's zero matches cannot exclude a later batch. The key now skips positive matches from the chooser or loaded destination page and allows one click when membership is unknown. It never confirms a duplicate override. A request does not prove server acceptance.

The paired Chromium fixture loaded same-title playlists through the extension worker, selected the configured ID once and opened the manual chooser after clearing the preset. Page fixtures covered ambiguous IDs, known membership, a partial destination shelf, a changed song, user input and repeated delivery. In a separate offline check, saved Music UI components rendered two synthetic playlists in Chromium and Firefox. Clicks were intercepted locally. Signed-in operation of the new key, minimized windows and physical Stream Deck input remain unverified.

### December 28 volume dial follow-up

The Windows installation retained `b875361` (1.4.1-dev). Only the plugin bundle differed from the installed `2f46b69` payloads. The signed Firefox 1.4.0.6 package and both Chromium extensions were unchanged. Package checksums, Elgato validation, project checks and 752 Node tests passed after restricting rotation metadata to dial turns. The SDK fixture sent repeated and grouped ticks through the bundled plugin and checked that the browser received only the computed change without the diagnostic tick field.

The maintainer turned the Stream Deck + volume dial three steps right and three left in four runs with the Chrome app paused. The first run spaced out the steps, the second used rapid turns with a pause between directions, and two more reversed immediately. Each run logged three +1 and three −1 ticks in order, requested four percentage points per tick and moved 19% → 31% → 19% without correction. All 24 command IDs had one delivery and one successful result, 56–151 ms from queue to result. The original profile and Chrome selection were restored.

The previous seven-command sequence did not recur. Its logs cannot establish the directions or tick counts. The new trace measures queued SDK input and cannot independently count physical detents. No time-based filtering was added.

### December 28 installed Windows build

Windows retained 1.4.1-dev from `2f46b69`. All 118 plugin files and all 60 extension files in each of Chrome and Edge matched staging. Firefox upgraded from 1.4.0.5 to the maintainer-signed unlisted 1.4.0.6 with Music access and pairing intact. Its 62 payload files passed comparison and the active default-profile XPI matched the signed download. All 22 Stream Deck profiles remained. Both devices returned to their original profiles with Chrome selected.

The maintainer used the Stream Deck + Play/Pause key in the Chrome app, a minimized Firefox tab and an Edge tab. All three players remained paused for over a minute. Virtual Stream Deck clicks in each classic layout toggled mute, raised and lowered volume, cycled Repeat, toggled Shuffle and applied and removed Like. Each selected player returned to its original volume, unrated, with Repeat and Shuffle off. Queue order and server persistence after reload were not checked.

| Target | Physical volume input | Observed result |
| --- | --- | --- |
| Chrome app | Rapid turn in each direction | 19% → 31% → 15% → 19%. Seven adjustments were logged for a requested three steps each way. The logs omit raw dial ticks, so the count discrepancy remains unresolved. |
| Minimized Firefox | One step each way | 26% → 30% → 26% |
| Edge | Two dial presses | 27% → muted → 27% |

In Firefox a temporary page setting replaced the classic bar with the centered miniplayer. The maintainer started playback, moved to the next track and back, then paused on the page. Saved state showed both track changes. The player was still paused at six seconds over a minute later, including through virtual mute, volume and Repeat changes. The miniplayer had no rating group or Like or Dislike buttons. The popup disabled both and re-enabled them when the classic bar returned. Ratings on a server-assigned miniplayer remain unverified.

Across both devices each of 34 distinct traced requests had one delivery and one successful result (17 volume adjustments, 10 mute toggles and 7 playback toggles). Other actions were checked through player state and UI. The state sampler stopped during the minimized Firefox Shuffle and Like checks. Individual post-click reads captured both changes and reversals.

### December 28 background dial and clock corrections

A worker fixture rejected an input aged 50 ms after 8 ms in transit when the wall clock advanced 2.8 seconds. A separate Chromium test reproduced early rejection in the page. Builds `259197c` and `8b1cf2a` accounted for poll and document elapsed time. Delayed inputs still expired after a backward adjustment. These cases explain possible causes of the earlier timeouts without proving which clock changed for each input.

On Windows, the maintainer turned the Stream Deck + volume dial three steps each way. With `8b1cf2a`, Chrome returned results near whole seconds and timed out on both third steps. Delaying page timers to one second in Chromium reproduced the same sequence. With `c479e1c`, all six fixture steps succeeded and a rollback at 85 ms still failed confirmation.

| Signed-in player with `c479e1c` | Physical rotation commands | Plugin queue to result | Mute and unmute |
| --- | --- | --- | --- |
| Chrome app | 6 of 6 succeeded, 19% → 31% → 19% | 59–155 ms | Two key and two dial presses succeeded. |
| Minimized Firefox tab | 7 of 7 succeeded, 26% → 38% → 22% | 57–151 ms | Both key presses succeeded. The popup restored 26%. |

The logs count bridge commands. The Firefox sequence included four downward adjustments. No extra playback checks were made. Original installation files, profiles, Chrome selection and volume levels were verified after testing. Removing the temporary Firefox build left signed 1.4.0.5 without site access or pairing. Regranting Music access and issuing a Firefox PIN restored both.

In the Chromium model all 168 individual commands, 192 burst steps and 30 toolbar clicks completed. Median times were 12.8 ms for a dial step spaced 25 ms apart and 80.4 ms for the Play/Pause icon. With the popup open and 48 steps over 8.7 seconds, `6a0f664` made 57 status requests and 48 full script loads per run. The final build made 75 requests and zero full loads. Aggregate browser and plugin CPU time was 2.05 seconds against 1.89–1.98 seconds in two baseline runs. End-of-run proportional memory varied too much to establish a trend.

Automated checks passed 752 Node, 16 Python, 154 Chromium and 55 Firefox tests plus five selected Windows Edge cases. One late-slider fixture initially missed a correction. Its timer and deadline now use the same elapsed clock, with separate clock-step coverage. Firefox 1.4.0.6 passed local package validation only.

### December 28 control response times

Compared 1.4.1-dev builds `6a0f664` and `45d050a` with the same input sequences in Chromium 159. The extension and plugin ran against a local player model. Monotonic timestamps measured toolbar clicks to icon changes, simulated Deck events to the plugin's SDK WebSocket output, and bridge test inputs to player changes or acknowledgements. These exploratory times depend on polling and rendering phase. They exclude hardware display time and live Music playback.

All times are in milliseconds. Each dial interval used six bursts of eight steps.

| Measured endpoint | Inputs per build | Median before | Median after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Popup Play/Pause icon | 10 | 675.3 | 82.3 | 845.3 | 86.4 |
| Popup Like icon | 10 | 761.6 | 61.3 | 847.0 | 64.2 |
| Deck Play/Pause image | 24 | 136.8 | 106.2 | 142.8 | 128.3 |
| Deck Like image | 24 | 125.6 | 85.9 | 126.5 | 112.0 |
| Deck volume dial feedback | 24 | 126.3 | 104.6 | 128.7 | 107.8 |
| Compact Repeat input | 24 | 93.3 | 12.6 | 94.8 | 14.3 |
| Dial steps 60 ms apart | 48 | 66.7 | 13.3 | 117.0 | 16.1 |
| Dial steps 25 ms apart | 48 | 106.7 | 17.2 | 121.2 | 26.2 |
| Single volume input | 24 | 12.2 | 11.2 | 17.9 | 14.2 |
| Single volume acknowledgement | 24 | 116.6 | 115.2 | 123.6 | 118.2 |

The table uses complete successful runs. On the changed build, one of 168 individual inputs and one of 192 burst inputs timed out on the first attempt. The next burst run also lost one of 192 inputs. Each timeout coincided with a wall-clock advance of about 2.8 seconds relative to the monotonic clock. None changed the volume. Unchanged reruns completed all 168 individual and 192 burst inputs. The dispatch deadlines and final volume confirmation remained in effect.

The separate automated checks passed 750 Node, 16 Python, 151 Chromium and 54 Firefox responsive tests. Local Firefox package validation checked 62 files.

### December 28 long idle and Shuffle

With the Chrome app closed, the signed-in regular tab was minimized at 00:39:16. The inspector was sampled about every three seconds from 00:39:36 until restoration at 00:55:50. Of 325 reads, 322 showed ready and three failed to read the UI. No successful read showed the idle warning. After 16 minutes the Virtual Stream Deck cycled Repeat from Off through All and One back to Off and toggled Shuffle on and off without restoring the window. The two loaded items ended in the same order, paused at 72 seconds and 19% volume.

This long run used `529d7a0`. A second, shorter minimized run on `f905354` reproduced all five changes and the same final state. The only staged file that changed in either extension was `background/page-controls.js`. The plugin files matched across both builds.

**One-time Shuffle.** The saved Music client with a simulated player and a 12-item local queue reordered the same songs without enabling shuffle mode. A second invocation reordered them again. Both Music's own shortcut and extension commands produced this behavior. Before the fix the miniplayer reported `playback-unconfirmed` for both changes in each browser. After the fix the classic and mini layouts confirmed both changes in Chromium and Firefox. Fixtures rejected item substitution and queue replacement. The two-song live result does not imply that a second press restores every queue.

**Regression checks.** The folded controls now distinguish direct and inherited locks on Repeat and Shuffle. One Firefox run failed a real-time delayed-confirmation test that passed three isolated reruns. The cause was not established. The revised test in `8442c75` advances the browser clock to check both late confirmation at 1.3 seconds and rejection at the three-second deadline. Full reruns passed 148 Chromium and 53 Firefox responsive tests. The product build passed 743 Node tests, 16 Python tests, static checks, Firefox lint and npm audit.

### December 28 development upgrades

The local development build `1.4.1-dev+gf90535416ecf.local20261227154546179` came from a clean Linux checkout. Its checksum inventory passed. These hashes identify the test artifacts only.

| Artifact | SHA-256 |
| --- | --- |
| Stream Deck installer | `1747ccd4b4ec7dac7c22c3a61fb4abd97e43c105e6c63c5453c5d51399d6aeee` |
| Chromium ZIP | `ee14f9cebafdabb88c4b124224d08d3b5386f15a4ffc6a41705c1ed0efd13ec2` |
| Firefox ZIP | `30018d71a67737f3496f82fee24a52d7a581d27fd017339e5548a74ef6cb928d` |
| Signed Firefox 1.4.0.4 XPI | `6bba431ba268c3f6c3ae9960f50f78f6d11e3b9e5ccaa93f8fe98cd7f1c39f22` |

On Windows, Stream Deck upgraded the installed 1.4.0.0 plugin to 1.4.1.0 using the `529d7a0` installer. Uninstalling through Preferences removed the plugin directory. Installing the `f905354` package from disk then restored all 118 expected plugin files. The Chrome extension matched all 59 staged files. The original 1.4.0 installations and settings were restored. All 97 original profile files and the pairing file matched the backup.

Firefox accepted the public 1.4.0 XPI in a separate profile, then the maintainer-signed unlisted revisions 1.4.0.3 (`529d7a0`) and 1.4.0.4 (`f905354`). Both matched all 61 expected files after applying the signing manifest settings. The installed XPIs matched the downloads byte for byte. Each upgrade retained the installation date and profile extension UUID. After restart 1.4.0.4 remained active, signed and non-temporary. The test profile was removed. This check covered installation and persistence only.

### December 27 minimized windows

Windows ran 1.4.1-dev from `59cd278` with Stream Deck 8.0.0.24582, an unpacked extension in Chrome 159.0.8154.113 and a temporary extension in Firefox 162.0.2. All three test payloads matched the staged files. Tests used signed-in players, physical Stream Deck + inputs by the maintainer and Virtual Stream Deck clicks. Windows `IsIconic` checks distinguished actual minimization from a narrow viewport. The plugin log, saved state changes and browser UI provided separate observations.

| Window | Observations |
| --- | --- |
| Minimized Chrome app alongside a visible tab | The dial moved 19 → 23 → 19%. Play and Pause advanced the app from 8 to 17 seconds. The tab stayed at 61 seconds. Nearly six minutes after minimization, Play, Next, Previous and Pause returned to the original song at 8 seconds. Volume, mute and Like changes were reversed. |
| Same Chrome app restored without resizing | Repeat cycled Off → All → One → Off and Shuffle toggled both ways. While minimized, Repeat had failed twice with `repeat-unavailable`. The first diagnostic reported two buttons and an enabled route. The popup later reported both commands hidden. Shuffle produced a warning without changing state. |
| Wide minimized Chrome and Firefox tabs | With the app closed, each browser completed mute, unmute, volume up and down, Repeat, Shuffle and Like with undo. Chrome returned to 19% and Firefox to 26%. Physical Play, Next, Previous and Pause in Firefox returned to the original song at 8 seconds. |
| Narrow minimized Chrome tab | Once Repeat and Shuffle were in the expansion menu, Repeat failed with `repeat-unavailable` and Shuffle stayed off. Restoring the window revealed the expanded controls. |
| Narrow Firefox classic bar | Both modes cycled in the foreground. After minimizing, the second of three Repeat inputs failed. Behind another tab both modes worked with the menu already expanded. Starting with it closed, the second Repeat again failed with `repeat-unavailable`. The menu was visible on return. Widening allowed restoration to Off. |
| Minimized Firefox miniplayer preview | Repeat cycled and mute restored 26% at 0.07 gain. The plugin recorded Shuffle switching off despite a `playback-unconfirmed` result. Two more toggles five seconds apart while minimized and two after restoration logged no further failure. |

**Chrome idle.** The regular tab stayed minimized for over 16 minutes. During a four-minute sample the inspector stayed connected but alternated between ready and idle on roughly a one-minute cycle. Three complete idle periods lasted 24–27 seconds. The maintainer pressed Play when the inspector showed ready, then Pause. Both succeeded without restoring the window. The page later showed 72 seconds, up from 61.

These results warrant separate checks of [menu readiness and post-input confirmation](../../chrome-extension/player/queue.mjs). The exact cause of the delays remains open. The preview changed the rendered bar on a classic account. Tests did not establish server-assigned miniplayer behavior, Dislike while minimized, rating persistence after reload or the original queue order after Shuffle.

The original 1.4.0 plugin, Chrome extension and pairing file were restored, the temporary Firefox extension was removed and all 97 original profile files matched the backup. Both players remained paused. Reopening the Chrome app reset its position to zero.

**Follow-up with `a6f2dd8`.** The test plugin, unpacked Chrome extension and temporary Firefox source matched the clean development build (118, 59 and 61 files respectively). On Windows, Virtual Stream Deck cycled Repeat from Off through All and One back to Off and toggled Shuffle on and off in each run. Saved state showed all 25 changes and the plugin logged no command failure.

- The minimized Chrome app with the regular tab open, both initially and after 6½ minutes.
- The narrow Firefox classic bar, first minimized and then behind another tab. The expansion menu was closed before and after both runs.
- The minimized Firefox miniplayer preview. The site returned to the classic bar at 8 seconds and 26% volume with no recorded play event.

After switching back to Chrome the inspector showed ready at three-second intervals from 20:31:21 through the final mode cycle. This covered the app crossing five minutes minimized. The earlier 16-minute regular-tab case was not repeated. The 1.4.0 installations, pairing file and original profiles were restored and the temporary Firefox extension was removed. All 97 profile files matched the backup. Both modes ended off. Queue order was not measured.

The offline Music client with menu opening suppressed failed all five mode inputs before the change and passed them without opening the menu afterwards in Chromium and Firefox. Fixtures also covered delayed rendering, queue replacement, overdue timers and paused updates at one-minute intervals. All 743 Node tests, 146 Chromium tests and 51 Firefox responsive tests passed. These tests do not establish the exact timing of the earlier intermittent failures.

### December 27 signed-in ratings

In Windows Chrome 159 and Firefox 162 each classic bar agreed with its own player ID, title and rating model. Both songs were initially unrated and stopped. The test ran the page code from `a4751ce` in DevTools. Each browser issued one Like and one removal through Music's renderer. Both requests returned HTTP 200 in each browser. The renderer and Music's per-song state agreed after each change.

The maintainer used temporary buttons to apply and remove Dislike. Both browsers changed tracks after Dislike. The handler confirmed the original ID's new rating despite the skip. After returning to the original song, each browser sent one removal and ended at `INDIFFERENT`. Both Dislike and removal returned HTTP 200 in each browser. In Chrome the test harness blocked the first cancellation while playing and sent nothing until the maintainer retried after pause. The pause requirement applied only to the test harness.

These checks cover the page handler. They do not establish persistence after a reload, an installed extension upgrade, Stream Deck input or a server-assigned miniplayer.

### December 27 compact controls

Chromium 159 and Firefox 159 ran the saved Music client offline at 550 CSS pixels with a three-song queue, simulated player API and no media source. The mobile-style classic bar folded entire control groups. The miniplayer omitted them. The development bundle used Music's own registered handlers in both layouts. Previous restarted at seven seconds, moved back at zero and stopped without retry at the first song's start. Repeat cycled through All, One and Off. Shuffle switched on and off. Mute, unmute and volume changes returned 19% to 0.04 gain after a step to 23% at 0.06. In a separate classic check an outdated player ID blocked Shuffle until it agreed with the selected row.

At 730 CSS pixels the saved miniplayer accepted clicks on a CSS-folded pair of native rating buttons supplied with sample data. The data lacked account updates. A second Like did not clear the selection and conflicting pressed states blocked further input. Separate browser fixtures confirmed apply, undo, rejection of unchanged results and zero clicks on locked or incomplete controls. At 550 pixels the miniplayer omitted the rating group entirely. Its native rating shortcuts also depend on mounted buttons. No account votes were sent.

These checks used the player bundle after the 1.4.0.2 signing run. They did not exercise an assigned miniplayer, signed-in compact commands or physical keys with this revision.

**Rating handlers.** Read-only checks in signed-in Windows Chrome 159 and Firefox 162 found the classic renderer's `updateLikeStatus` method. Its Like, Dislike and undo targets all matched the player ID. Neither session exposed `toggleLikeStatus` on the inspected desktop player objects. The saved client's miniplayer shortcuts still needed mounted buttons. No account rating or playback was changed during inspection.

Offline Chromium 159 and Firefox 159 ran the saved classic client at 550 and 1,450 CSS pixels with synthetic song and rating data. After removal of both buttons the empty shapes accepted clicks without sending a rating. The updated bundle used the renderer to request Like, undo and Dislike once each. The harness intercepted service events before transmission and simulated Music's per-song updates. Dislike moved the queue from its second to third item. The original ID's updated status confirmed the input. Withholding the Like update yielded an unconfirmed result and one request. Separate fixtures covered Dislike undo and rejection when only the successor acquired Dislike. These checks do not establish server persistence.

In the offline miniplayer, a probe counted calls to the Like and Dislike buttons without forwarding clicks. In both engines at 730 and 1,450 CSS pixels, the extension and Music's corresponding shortcut each called the button once per input. At 550 the group was absent and neither path called a button. The extension reported both actions as hidden.

### December 27 signed Firefox upgrade

The maintainer signed 1.4.1-dev from `c382e65` as unlisted Firefox version `1.4.0.2` (SHA-256 `2e2421fdecbf0eab1aebeee75489c27b63fe1d5cbebdf80d66b5ac25418090c7`). All 61 payload files matched the local candidate. The manifest matched [1.4.0](releases.md#v140) except for its version. The earlier installed volume test used the same scripts with a temporary manifest.

Windows Firefox 162.0.2 installed the public 1.4.0 XPI in a new profile and accepted the upgrade from a local file. Both installed archives matched their signed originals. Firefox kept the original install date and internal extension UUID, advanced the update date and retained the pinned button. After restarting the test browser, the extension remained active with `signedState=2`. Removal cleared both the add-on entry and installed XPI. Reinstalling 1.4.0.2 succeeded. After restart and again after reinstallation, popup diagnostics reported 1.4.1-dev and both host permissions granted. The test profile was deleted. This run did not exercise AMO updates, pairing migration or playback.

The same candidate scripts passed all 37 responsive player cases in each of Chromium 159 and Firefox 159, including conflicting ratings and a track change after Dislike. These were local models. The maintainer reported only the classic layout on available accounts, so playback and ratings on a server-assigned miniplayer remain open.

### December 27 installed volume retest

Windows ran the 1.4.1-dev plugin and both extensions from `6b02d75`. Staged files matched the development build. The maintainer operated the physical keys and dial on the existing MDB 141 Plus test profile. Both signed-in sessions started on classic. The [preview](../../scripts/preview-miniplayer.js) changed the rendered layout without changing server allocation. The page probes observed media state and changed the view. All volume inputs went through the installed controls.

| Target | Physical input | Observed result |
| --- | --- | --- |
| Chrome classic | Mute key twice, dial right and left | 19 → 0 → 19 → 23 → 19%. The plugin recorded each transition. |
| Chrome miniplayer, 1080 CSS pixels | Dial press twice, right and left | Same sequence. The Music app ended at 19% and 0.04. Both Chrome windows had the same paused song. Only the app recorded volume changes in the preview. The classic run lacked an event observer on the app. |
| Firefox classic | Mute key twice | 19 → 0 → 19% at 0.04 before the compact check. |
| Firefox miniplayer, 610 CSS pixels | Dial press twice, right and left | The compact bar had no mute button. The plugin reported 19 → 0 → 19 → 23 → 19%. Widening to 1218 CSS pixels confirmed 19% and 0.04. |

The Firefox popup set 26% to 19% before the physical checks, cycled mute on the wide preview and restored 26% at 0.07. The plugin recorded ten successful mute commands, six relative changes and two absolute changes with no failed result. Both browsers finished paused on classic at their original positions. This run did not send playback, navigation or rating commands.

The temporary Firefox extension was removed. The original 1.4.0 plugin and Chrome extension, pairing data, selected Chrome target and default Plus profile were restored. All 97 pre-existing profile files matched their backup. A signed 1.4.1 Firefox installation and a server-assigned miniplayer remain unverified.

### December 27 UI dependency checks

The development page function ran directly in the signed-in Windows Chrome and Firefox developer consoles. The initial classic view and the same document's miniplayer preview each received mute, unmute, a four-point increase and an absolute return to the original test level. All commands reported success. Chrome and Firefox each retained 19% at media gain 0.04 and stepped to 23% at 0.06. Firefox also retained 26% at 0.07 and stepped to 30% at 0.08. Both finished paused on classic with their original 19% and 26% levels. These checks preceded final guard refinements. They exercised neither an installed development extension nor hardware inputs.

The saved Music client ran offline in Chromium and Firefox 159 with a simulated ready player at 550 and 1410 CSS pixels. On both layouts the same mute and volume sequence preserved 19% at 0.04. Without a ready media element the classic compact mute path remained unavailable. At 550 pixels the miniplayer supplied no volume range. Its verified controller and store supported volume and mute. A paired Chromium fixture checked the Deck command path and standalone popup service through the same transition.

With both the percentage controller and raw gain query removed, the earlier wide miniplayer reported success for a drop from 23% to 19% while simulated gain rose from 0.06 to 0.19. The revised handler issued no write. On the wide saved miniplayer the repeat button and queue agreed through All, One and Off. A sample rating model supplied enabled buttons only at the wider width. No account rating or real playback was requested. The reporter's assigned layout remains unverified.

### December 27 installed miniplayer preview

The Windows plugin, unpacked Chrome extension and temporary Firefox extension ran 1.4.1-dev at `d2616e5`. Chrome 159.0.8154.113 and Firefox 162.0.2 used signed-in Music pages. Both showed the classic bar by default. On classic, Virtual Stream Deck in Chrome muted and restored 19%, stepped to 23% and back, and applied and reversed Like. The Firefox popup muted and restored 26%. Selecting Firefox in the Deck settings synchronized its track and volume. Firefox virtual keys were not exercised in this run.

The [view preview](../../scripts/preview-miniplayer.js) exposed the new bar at 1,080 CSS pixels in Chrome and 1,218 in Firefox. Neither page supplied the new rating buttons. The Firefox popup offered transport and mute and marked Like unavailable. Passive monitoring recorded no play, playing or pause events in Chrome over 813 seconds or Firefox over 536 seconds. Chrome was paused at 37 seconds and Firefox was unstarted at zero. This did not test a live transition from playing to paused.

**Volume failure.** In Chrome the virtual Mute key worked, but unmuting returned 20% from 19%. A later unmute timed out. Both volume steps returned `player-rejected`. The range value and player read 16 while `aria-valuenow` still read 20. In Firefox a single popup step from 26 changed the range and player to 27 while accessibility feedback stayed at 26.

The extension sends `change` and checks the range against its displayed percentage. In the saved Music client with a stub player, both `change` and `input` called the volume API in Chromium and Firefox. Only `input` updated the accessibility value, text and gradient. A direct range input in the preview synchronized the readings. The volume scale also differed. At 19% in Chrome and 26% in Firefox the classic bar produced media volumes of 0.04 and 0.07. Setting the same numbers through the preview ranges produced 0.19 and 0.26. A correction must verify both displayed level and actual gain after unmute. The account's default miniplayer behavior remains unverified.

Both pages returned to classic with their initial levels and gains. The temporary Firefox extension was removed. The original Chrome and plugin files, authentication file, Chrome selection and previous Deck profile selections were restored. All 80 pre-existing profile files matched their backups. The two new test profiles remain available. The Chrome popup confirmed both components reconnected at 1.4.0.

**Volume follow-up at `3c55df7`.** In the signed-in Chrome preview the site's own Mute button twice changed 19% to 20% and media volume from 0.04 to 0.05. An initial correction called the site's percentage handler through the retained classic component. With the page function run directly in each preview, mute and unmute restored 19% at 0.04 in Chrome and 26% at 0.07 in Firefox. Four-point steps and one-point absolute changes returned to baseline in both. Both pages returned to classic with playback inactive.

Loading the saved Music client with the new bar enabled from startup omitted the classic component. The final implementation resolves the percentage handler on the player itself. In Chromium 159 and Firefox 159, with and without the classic component, the final bundle stepped from 19% to 23% and back, muted and restored 19% at 0.04, set zero and returned to 19%. The local player stub supplied no media source. Without its volume notification the site retained 19% at zero and the command failed confirmation. Forwarding the notification to the site's registered listener updated both range and accessibility values. Browser regressions also rejected a mismatched controller on conflicting scales and an apparent restoration with changed gain.

Before the first Windows retest of the final controller lookup, Chrome was playing. The test stopped before sending volume input. The maintainer reported concurrent typing during window changes and no intentional start. The page later offered Play. Input overlap is possible and the trigger is unknown.

**Installed retest at `3c55df7`.** With the maintainer's keyboard and mouse idle, the Windows plugin, unpacked Chrome extension and temporary Firefox extension each ran 1.4.1-dev. Both signed-in pages initially showed classic. The preview remained active throughout the inputs. Local screenshots showed the centered transport group, and DOM checks confirmed a visible miniplayer and a hidden classic bar on each page. The Deck used a dedicated Virtual Stream Deck profile with only Mute, Volume Up and Volume Down. Each browser was selected in turn.

| Target | Popup mute cycle | Virtual keys in order | Popup slider | Media volume before and after |
| --- | --- | --- | --- | --- |
| Chrome app | 19 → 0 → 19 | 19 → 0 → 19 → 23 → 19 | 19 → 20 → 19 | 0.04 |
| Firefox tab | 26 → 0 → 26 | 26 → 0 → 26 → 30 → 26 | 26 → 27 → 26 | 0.07 |

All eight virtual inputs returned success. The range and accessibility readings agreed on the observed steps. Both pages returned to classic with playback inactive. Chrome remained at 56 seconds and Firefox at zero. The temporary Firefox extension was removed, Chrome reconnected to the original 1.4.0 plugin and the authentication file was restored. All 88 pre-existing profile files matched the backup. The new volume profile remains available. Neither preview supplied rating buttons. The run did not exercise playback, physical controls or an account assigned the new bar by default.

**Cross-layout retest at `3c55df7`.** The same development packages ran in a signed-in Chrome app and Firefox tab. Both started on classic. The preview changed the view on the same document. The maintainer operated the physical keys and dials. Page observations recorded media events, elapsed time and track changes. The virtual profile had no playback or navigation keys.

| Page | Classic, physical Play and Pause | Preview, physical Play → Next → Previous then site Pause |
| --- | --- | --- |
| Chrome | 56 to 64 seconds, still paused after 129 seconds | Returned to the original song, paused at 8 seconds for at least 72 seconds |
| Firefox | 0 to 11 seconds, still paused after 69 seconds | Returned to the original song, paused at 9 seconds for at least 73 seconds |

The Chrome dial rotated both ways and returned to 19%. Two Firefox dial presses muted and restored 26%. On both layouts in both browsers, virtual Repeat cycled through all modes and Shuffle toggled both ways. Like changed from neutral to liked and back on both classic pages. The previews supplied no ratings. At the minimum tested Firefox width both bars showed only Play and Next in the transport group. Widening restored the other controls. The run did not exercise a reload or a server-assigned miniplayer.

**Open volume issue.** Two Chrome classic virtual mute cycles starting at 19% and media volume 0.04 returned 19% at 0.05 with a successful result. Each time, switching to the preview and muting and unmuting returned 19% at 0.04 and reported `player-rejected`. The second sequence required no track change. A preview cycle starting at 19% and 0.04 succeeded. The failure coincided with a change in gain despite matching displayed percentages.

Firefox at 26% and 0.07 passed both layouts. Starting at 19% and 0.04, classic returned 20% and 0.05 after a virtual mute cycle. Two clicks directly on the site's classic mute button reproduced the same shift without a Deck command. The preview preserved 20% and 0.05. This establishes that site rounding can occur independently. It does not explain why Chrome retained 19% on the display.

Both pages returned to classic, paused on their original songs at 8 and 9 seconds. The initial volumes, rating, repeat and shuffle settings were restored. Playback positions were left at the tested pauses. Queue order after disabling shuffle was not checked. Chrome reconnected at 1.4.0 after restoring the original files and pairing data. Firefox's temporary extension was removed. All 91 existing profile files matched the backup. The two test profiles remain available.

### December 27 playback retries

In a paired Chromium model with no media source, a simulated Next from pause on the miniplayer gave three different outcomes. The 1.3.0 package requested Play on the original track without navigating. The 1.4.0 package sent no playback input and reported `player-not-ready`. The 1.4.1-dev build at `d2616e5` requested Play during setup and on the destination, advanced once, and sent no further input after a modeled pause 460 ms after Next.

In 1.3.0 navigation requested Play before looking for the classic navigation button. A missing button returned a retry, and the worker waited 200 ms before retrying preparation. In separate runs with one Previous or a burst of navigation keys, pausing repeatedly yielded eight Play calls by 29.1 seconds without a track change. After that pause both players stayed paused through 66.5 seconds. Reloading after expiry produced no Play in the next 4.5 seconds.

When the page reloaded 1.15 seconds after Next with the miniplayer installed synchronously on every load, 1.3.0 requested Play again on the new document. Neither later version did. This explains a restart while a navigation request is outstanding. Resumption more than a minute after the last command and the source of the signed-in Chrome starts remain unconfirmed.

### December 27 delayed controls and Chrome restore

**Follow-up at `aa9b23f`.** On both bar models, paired Chromium cancelled pending Play/Pause, Mute, Like and Dislike after an intervening site change. With the state unchanged, each command sent one input after the button returned. The original selection's rating stayed private when controls disappeared and was discarded on a track change. Chromium and Firefox both confirmed a mini Dislike before a same-batch title change, including an immediate rating reset. A title change first, conflicting buttons or a changed API ID prevented confirmation.

Windows Chrome 159.0.8154.113 and Firefox 162.0.2 each ran the eight cancellation cases on a local page with the development scripts and simulated browser messaging. Each returned `command-superseded` with zero inputs. These checks did not replace the installed extensions or exercise a signed-in account.

**Delayed input.** With the paired 1.4.1-dev extension at `d794de6` and a simulated Deck key, remove or disable Play/Pause on a playing track, send Toggle, pause on the model after dispatch preparation starts, then restore the button. Both classic and mini players resumed once and reported success. Reversing the initial states paused a newly playing track. Without an intervening change, each paused once as requested. On the mini player a track change prevented the input, a permanently missing button timed out, and a pending Next respected the pause.

For Mute, Like and Dislike, both models returned `retry: true` with a missing button. Setting the corresponding state on the same track before restoring the button caused one click that undid the change and reported success. Missing mini Shuffle and Repeat instead returned unavailable without clicking. These probes establish a race during an outstanding command. They do not explain repeated restarts minutes later.

**Ratings.** In offline Chromium and Firefox, the saved Music client rendered synthetic segmented rating data on a manually activated, visible mini bar. In both engines the extension recognized enabled buttons at 950 and 1,410 CSS pixels and distinguished neutral from Dislike at 1,410. At 616 the buttons were hidden and at 615 they were absent. No account rating was submitted. In the paired model, a Dislike update followed by a title change in the same task with an unchanged API ID produced success on classic and `player-changed` on mini after one click each. The skip check recognizes classic `like-status` changes only. A real account's update order remains unknown.

**Chrome restore.** The installed Chrome extension matched the 1.4.0 ZIP. Both surviving Music documents showed history navigation shortly after browser restart. The app that had resumed opened a watch URL with a track and list. The unstarted tab had neither. Neither document contained the page marker created by direct playback dispatch. This weighs against a direct bridge Play in those documents. It cannot identify the cause, exclude a URL launch or describe the closed test tab.

In a separate paired 1.4.1-dev Chromium profile, the modeled home and watch pages registered no playback input on reload, session restore or during 66 seconds of idle observation. One simulated Toggle then created the marker and one input in just the selected tab. This model does not implement YouTube Music's own autoplay behavior.

### December 26–27 signed-in miniplayer preview

Windows Chrome 159.0.8154.59 and Firefox 162.0.2 both showed the classic bar by default. Enabling the miniplayer view on the signed-in site worked with and without a page-local change to `music_web_enable_wiz_miniplayer`. The [preview script](../../scripts/preview-miniplayer.js) only changes the view. Reloading restored the default. Both browsers restarted with new processes and the same window and tab counts. Chrome updated to 159.0.8154.113. The restored Chrome tab and reopened Firefox Music page used the classic bar and accepted the preview again. The two test windows were then closed.

Read-only 1.4.1-dev probes identified one active bar despite a hidden classic bar and, after resizing, an inactive top bar. The wide layouts exposed transport, mute, volume (Chrome 19, Firefox 26), shuffle and repeat. At 532 and 610 CSS pixels respectively, only Play/Pause and Next remained. One Chrome resize briefly returned zero eligible bars. At a device pixel ratio of 1.75, Chrome reported an inner width of 615 while neither the 615px maximum nor the 616px minimum media query matched. The wide layout was active.

Both pages had classic `actions[0].likeButtonRenderer` data and lacked the new `videoActionBar.videoActionBarViewModel`. The reporter's wide screenshot showed rating buttons. The preview cannot validate those inputs or establish end-to-end Deck operation.

Chrome started playing after a test-tab reload. Two Chrome Music windows showed Pause after restart. Both were paused. On the two test pages, a play listener would pause and count any restart. It counted zero events over 67 seconds in Chrome and 68 in Firefox before browser restart, then 74 and 72 seconds respectively after restart. Monitoring started after the initial transitions. The source of the Chrome starts is unresolved.

### December 26 miniplayer

The Chromium 159 report showed Music and bridge access, playing media and a missing toggle before input. The Elements screenshot identified `ytmusic-miniplayer[slot="player-bar"]` and the compact play wrapper. The separate full-width screenshot showed a centered control group. Signed-in Windows Chrome and Firefox here both exposed the classic `ytmusic-player-bar`. Those read-only checks did not validate the new UI.

With a simulated playing track in Chromium, the public 1.4.0 Chrome ZIP's page script returned `player-not-ready` during preparation, zero matching buttons and no input on both wide and compact miniplayers. On the same pages 1.4.1-dev dispatched one Pause per attempt. The paired worker fixture also exercised navigation, ratings, mute, volume, shuffle, repeat and responsive replacement. A seek button cannot stand in for Next. This comparison explains the control failure. It does not establish the cause of the earlier automatic restarts or confirm the fix on the reporter's account.

### December 25 signed-in checks

The development package at `4fa5b4e` ran with separate Virtual Stream Deck and Stream Deck + profiles. The installed plugin and unpacked Chrome files matched the staged packages. Firefox temporarily loaded the development extension over the signed 1.3.0.3 installation. Both browsers used existing signed-in Music tabs.

The maintainer operated Play and Pause on Stream Deck + in Chrome. The plugin recorded two successful results. The same track advanced from 33 to 43 seconds and remained there for 93 seconds. In Firefox the maintainer started playback with the physical key and paused on the site. The bridge reported success for Play. The page showed Play and the recorded position remained at 12 seconds after 69 seconds. Previous, Next and Dislike were outside this live check.

In Chrome, virtual keys restored 27 after mute and moved the volume to 31 and back. Repeat cycled through all modes. Shuffle and Like toggled both ways. At an outer window width of 1,550 Windows pixels the compact menu supported mute, volume, Repeat and Shuffle. At 1,120 pixels the extra controls were absent. Mute and volume returned `player-not-ready`, and no change to Repeat or Shuffle was observed. These widths describe this display and zoom level. The original width was 2,487 pixels.

Both toolbar popups muted and restored the correct player. With Firefox selected, virtual volume went from 26 to 30 and back. Chrome stayed at 27. Firefox rejected Repeat, Shuffle and Like with `player-changed` before playback, after the site Pause and after refreshing Music. The popup also rejected Repeat.

A diagnostic copy of the Firefox extension showed that a later Repeat attempt found zero Music tabs, attempted injection into a newly opened tab and failed to find it on recheck. The worker reported a document change. Eleven extra Music tabs appeared during testing and were closed. The exact input that opened each tab was not recorded.

With the original Music tab still open, Firefox showed site access set to “Only when clicked”. The permission check returned false and the extension found zero tabs. Granting access to `music.youtube.com` changed those readings to true and one without a page reload. Repeat, Shuffle and Like then worked and were reversed. The unmodified package repeated all seven inputs successfully on the same tab. With a compact menu, volume, mute and Shuffle worked. In the smallest layout Mute failed and Repeat had no observed effect.

After restoring “Only when clicked”, Repeat had no observed effect and the single retest opened no extra tab. The permission was first measured after temporary extension reloads. Its state at the first failure is unknown. The comparison does not establish the cause of the original Chrome report.

The original signed Firefox package was reactivated and matched the saved XPI. Both browser window sizes, the Chrome control target and the prior Deck profile selections were restored. All 48 pre-existing profile files were unchanged. The two test profiles, updated Chrome extension and updated plugin remained installed.

#### Site access and layout regression checks

In temporary profiles with a local player fixture, Chromium 159.0.8154.6 reported all four combinations of Music and loopback grants correctly. Withholding Music access hid the open tab and blocked Open without duplicating it. Withholding loopback access alone still allowed authenticated status requests. Stopping the local server then produced `bridge-access-unconfirmed`. Restoring the grant while the server was down produced an ordinary network failure. Restarting the server restored the same pairing.

The Chromium toolbar popup showed both warnings while the server was down and both grants were withheld. Restarting the server cleared only the loopback warning. The popup reported a connection without prompting the user to reopen Music.

Windows Firefox 162.0.2 ran a temporary extension copy with a test driver. Diagnostics tracked both grants, then only loopback, then neither. Status and Unpair still succeeded with neither grant. The Music restriction stopped page commands.

A separate page-level comparison bypassed browser permissions entirely. With a loaded track, media ready state 4 and a working button, an empty or throwing queue reproduced the reported `prepare` / `player-not-ready` diagnostics on v1.3.0 for states −1 and 1. Both toggles succeeded with a populated queue. At `4116076` the same invalid queue allowed Pause in state 1 and still blocked startup in state −1. The original logs omitted queue state. This comparison cannot identify the reporter’s queue condition or explain automatic resumption.

#### Loaded track with an unavailable queue

After the readiness change, the same comparison produced exactly one input and the expected result in all six combinations of states −1 and 1 with a populated, empty or throwing queue. The Chromium extension fixture covered a simulated Deck key, paired and standalone popup commands and a site Pause. Blocked or ignored starts did not arm startup recovery in the unit tests.

Windows Chrome 159.0.8154.59 ran the bundled page code on a local player with a throwing queue. After one Toggle and a site Pause, the count stayed at two clicks and zero API inputs for 62 seconds. Windows Firefox 162.0.2 ran a temporary extension copy with a test driver and an inherited disabled flag. Paired Play and standalone Pause issued exactly one API call each. The player stayed paused at the 62-second check. These runs used simulated media and temporary profiles. They do not verify a signed update or the reporter’s live session.

The first browser suite run rejected a fresh saved Like after a temporary song change. Both the `4116076` package and the revised worker rejected the old target while the saved record still identified the intervening song. After synchronization both accepted a fresh input exactly once. The test now observes both saved selections before releasing the pending request and still requires rejection of that request.

At `cd659b9`, Windows Firefox 162.0.2 ran a temporary copy of the packaged extension with a test driver and a local player fixture. Fourteen paired commands succeeded before the driver removed the Music host permission. The plugin then reported the access restriction. Local status, Open and seven worker commands returned `site-access-required`. The tab count stayed at two. A separate HTTP test restored the poll with the original token and delivered a fresh command to the original tab.

The 25 responsive tests passed in Windows Chrome 159.0.8154.59 and Playwright Firefox 159.0. In the minimum layout the fixture withheld Mute, volume, Repeat and Shuffle. Widening the window caused no deferred input and a new volume step moved 27 to 31. The tests used local pages and temporary profiles. The signed-in sessions and physical keys above were not retested on this revision.

#### Signed Firefox 1.3.0.5 and Chrome

On December 25, the installed Stream Deck plugin (118 files) and unpacked Chrome extension (59 files) matched the `b7607b5` staging directories after testing. All 61 Firefox payload files matched the signing candidate. Firefox reported the installed 1.3.0.5 XPI as active and signed, and it matched the maintainer-supplied archive byte for byte. Both popups reported 1.4.0-dev and protocol 1. Firefox initially showed the Music access warning. Granting persistent access to `music.youtube.com` cleared it without a new PIN.

On new Virtual and Plus profiles, switching the target in the inspector redirected virtual keys to the selected browser. Volume stepped from 27 to 31 and back in Chrome, and from 26 to 30 and back in Firefox. Repeat cycled through all modes. Shuffle and Like toggled on and off in each browser. The final modes and ratings matched their initial values. Queue order was not measured. Each toolbar popup muted and restored its own player with Chrome selected on the Deck.

During the first Chrome virtual Mute, Unmute and Volume Up sequence, the saved state still showed muted after the second press. The next press produced 4% instead of 31%, confirmed in the popup. The popup slider restored 27%. No corresponding command failure was logged. Three further sequences, including a shorter gap before Volume Up, restored 27%, increased to 31% and returned to 27%. The cause remains open.

The maintainer turned the physical volume dial both ways and played and paused Chrome with the physical key. Two successful playback results were logged and the saved position stayed at 52 seconds for over a minute. The maintainer reported Firefox Play, Next, Previous and a direct site Pause. During the following 65 seconds, all 23 samples of the player bar showed Play and the saved position remained at 6 seconds. The exact navigation sequence was not independently verified. These checks did not establish whether the live queue was unavailable as in the earlier fixture.

At minimum window widths (1120 pixels in Chrome and 1190 in Firefox), virtual Mute and Repeat had no effect, including after widening. Chrome showed a width hint before input. Both Mute failures logged `player-not-ready`. The inspector retained Firefox's `repeat-unavailable` across browser selection. New inputs worked in both wide windows and the failure history indicated recovery.

The updated components, Firefox site grant and both test profiles remained installed. All 64 files across the 13 original profiles matched the backup. The final selections were Chrome, the default Plus profile and MDB 1.4.0 Clean Virtual. Both Music tabs were paused at their original window sizes.

#### Volume follow-up

On the same installed Chrome build, a virtual Volume Up while deliberately muted moved the actual slider from 0 to 4. With an intervening Unmute, the slider returned to 27 and the step reached 31. Twice, the saved state still showed muted at 0 when the slider had already reached 27. The original incident had no per-command mute trace, so these comparisons cannot identify what happened to the second input.

At `36c8ef4`, Windows Firefox 162.0.2 ran the unsigned extension with a temporary test driver and a local Music fixture. Ignoring the unmute click produced `command-timeout`. A subsequent step returned `player-rejected` at 0. An explicit retry restored 27 and the next step reached 31. The Chromium extension fixture also verified these commands against the plugin trace. Node fixtures covered a rollback to muted during confirmation with and without track metadata. The installed signed Firefox extension and signed-in Music sessions were unchanged.

All 730 Node tests and 102 Chromium integration tests passed. Windows Chrome 159.0.8154.59 passed all 26 responsive page tests, including delayed and stuck zero levels without gain metadata.

On December 26, the previous code allowed a step from 0 to 4 after a disabled button or conflicting API reading prevented an unmute click. The revised Windows Firefox 162.0.2 fixture rejected both steps and restored 27 on explicit retries. It also exposed a stale unmuted indicator during the API conflict. After the indicator began reading the media element, the same test reported muted at 0 for both failures, four actual clicks across six toggle requests, and a final step from 27 to 31. The temporary extension used a local page and test driver. Windows Chrome and Playwright Firefox also retained the guard across compact and wide layouts. These results do not identify the cause of the earlier live incident.

The final runs passed 735 Node tests, 103 Chromium integration tests and 27 Windows Chrome responsive tests. Earlier concurrent runs timed out on polling recovery and delayed unmute. Both passed separately with unchanged deadlines. A rating test used an API-only mute as a synchronization marker. Updating the fixture to change the audio element too restored the check for a missing video ID. The local Firefox signing check passed for candidate 1.3.0.6 without submission.

Later on December 26, the maintainer supplied signed Firefox 1.3.0.6. The active XPI matched that file byte for byte and retained persistent Music access. The installed plugin (118 files) and unpacked Chrome extension (59 files) matched `1a1086b`. Both popups reported 1.4.0-dev and protocol 1 and restored their own volume after muting.

On both signed-in, paused Music tabs, Virtual Stream Deck muted at full width. With the window narrowed to 1,120 pixels in Chrome or 1,190 in Firefox, Unmute returned `player-not-ready`. After widening, Up, Down and Up each returned `player-rejected` and left the player muted at zero. Explicit Unmute, Up and Down reached 27, 31 and 27 in Chrome and 26, 30 and 26 in Firefox. The inspector retained the Firefox error with a subsequent success indicator.

At both ordinary and short intervals between Unmute and Up, Chrome reached 31 and Firefox reached 30. With no intervening unmute request, Up from mute reached 4 in both browsers. The popup sliders restored the initial levels. These comparisons do not establish which inputs reached the player in the earlier Chrome incident. The maintainer operated the physical Chrome mute key twice and the volume dial one step each way. All four commands succeeded and recorded levels followed 27 → 0 → 27 → 31 → 27.

All 57 distinct command traces had one queue, delivery and result entry each. The eight deliberate rejections above accounted for all failures. Both tabs ended paused at their original positions and widths. Chrome remained selected. Both original profile selections were restored, all 72 files across 15 prior profiles matched the backup and the two new profiles stayed installed. This run did not exercise playback or navigation.

#### Signed Firefox 1.3.0.4 and site access recovery

On Windows, the installed Firefox XPI matched the Mozilla-signed 1.3.0.4 file supplied by the maintainer. Its 61 payload files matched the development source with the signing manifest. After installation Firefox reported no local connection information while the plugin retained a pairing. The pre-install popup state was unknown. Firefox was paired again once. Chrome and the other browser pairings were left in place.

At `41e8bc1`, the signed-in Firefox tab had access set to “Only when clicked”. Virtual Mute, Repeat and Mute left the total Firefox tab count at 24. Granting access cleared the active warning before another command. Mute restored 26, volume moved to 30 and back, and Repeat cycled through all modes. Chrome stayed at 27. In Chrome, virtual controls muted and restored 27 and stepped to 31 and back. The narrow layout showed a width hint before input. A rejected Mute had no deferred effect after widening.

At `880c79c`, only the inspector script and translations changed in the packages. With access restricted again, the maintainer pressed Mute on Stream Deck +. The inspector recorded `site-access-required` at 21:54:21. After the grant, that record showed “이후 사이트 접근 권한 확인” and the active warning cleared without a key press. The tab count stayed at 24. Two more physical presses changed Firefox from 26 to muted and back to 26. The narrow Firefox popup and inspector explained hidden controls. Both players stayed paused during these checks. Playback and navigation were outside this run.

The installed plugin and unpacked Chrome files matched the final staging directories. All 56 pre-existing profile files were unchanged. Both new test profiles remained available. The previous profile selections, Chrome target, browser window sizes and Firefox “Only when clicked” setting were restored.

### December 25 Target and delivery checks

At `4fa5b4e`, the worker passed one named request per page injection. A local router comparison against `7093ff8` matched the targets and effective arguments of 358 accepted messages and the replies to 1,262 rejected messages. A regression test confirmed that a different document cannot consume a pending result and the original document can retrieve it only once.

The revision passed 702 Node, 98 Chromium, 24 Playwright Firefox and 11 Python tests. The staged packages passed 24 Windows Chrome page checks and six focused Windows Edge integration checks. Windows Firefox ran pairing, 14 controls and unpairing with a test driver added to a temporary extension copy. These runs used local players. All three archives passed integrity checks and local Firefox validation was clean.

At `cd50601`, a seeded comparison with `90aa0a7` matched 35,000 successive observations across player snapshots, pending status, startup URLs and restore decisions. Inputs varied labels, IDs, missing or conflicting titles, worker restarts and page read/write failures. The regression test also checked that neither the provisional page record nor the recovery copy retained the old confirmation.

Windows Chrome 159.0.8154.59 ran the packaged controller with replacement sliders scheduled at 420 and 590 ms. Both restored 27 after a second rounding to 25 and accepted the next step to 31. The earlier 590 ms comparison below had failed. The new local cap is one second, subject to the sender's deadline.

Windows Firefox 162.0.2 ran a temporary extension copy with an added test driver against the local bridge. The fixture reported UNSTARTED while paused and marked the player bar disabled. The inherited slider lock rejected a request for 60 and left 50 unchanged. After changing only the slider to explicitly enabled, pairing, all 14 inputs and unpairing succeeded. The player ended paused on its original selection, unrated and unmuted at 60, with Repeat All and Shuffle enabled.

The final source passed 701 Node, 98 Chromium, 24 Windows Chrome page, 52 Windows Edge control and layout, 24 Playwright Firefox page and 11 Python tests. Local Firefox validation reported zero errors, warnings and notices. All three development packages passed checksum and archive checks. All 59 Chrome and 61 Firefox archive entries matched the staged files. The browsers used local player fixtures. These checks did not exercise signed-in Music, a newly signed Firefox build or physical or Virtual Stream Deck input.

At `0c38a83`, compact mute was unavailable in both the popup and the player when all hidden buttons were disabled or the gain reading was absent. The enabled cases muted and unmuted once each. The old popup allowed both unavailable inputs. The two page worlds now use the same DOM selection code. Only the worker loads track history and recovery.

The final checks passed 699 Node, 98 Chromium, 24 Playwright Firefox page and 11 Python tests. Windows Edge passed 52 checks before the track memory extraction and 12 focused checks afterwards. Local Firefox validation reported no errors, warnings or notices. Rebuilding from tracked sources matched the contents of all 59 Chrome and 61 Firefox archive entries. Four Chromium checks passed against the staged Chrome package. These were local fixture players with simulated Deck events. No live Music session, hardware or newly signed Firefox extension was verified.

One concurrent Chromium run rejected a volume step after unmute. The isolated case and full rerun passed. A controlled comparison of `fe3d17e` and `0c38a83` showed the same timing limit. With a second rounding 250 ms after the first correction, a slider appearing at 420 ms allowed restoration to 27 and a step to 31. At 590 ms the second rounding landed after the 800 ms restore window, overwrote 31 with 25 and the step failed confirmation. The failed suite run did not record render times, so its cause remains uncertain.

At `dedec5b`, live Repeat and Shuffle use the observed playlist and player. Intermediate edits to song labels no longer cancel these commands. This changes the expected outcome for the interrupted label sequences in the earlier checks below. In Chromium, four initial playlist acquisitions applied and eight interrupted selections produced no click. During a controlled replacement and return, reading the conflicting title invalidated both saved commands while both live commands applied to the original player. A replacement still present at dispatch blocked the click. A delayed Like could not follow a song change. With a throwing player-bar API getter and one unreadable queue mode, the movie player still supplied the track ID and the other mode worked.

The project checks, 699 Node tests, 97 Chromium tests, 11 Python tests and Firefox package validation passed. Windows Edge passed 51 control and layout tests, with seven focused checks repeated after the final observer adjustment. Playwright Firefox passed 23 page tests. The three lifecycle tests passed again with restoration of the same DOM node. Local development packages passed checksum and archive checks. These runs used fixture players and simulated Deck input. They do not establish the original user's cause, signed Firefox extension behavior or live YouTube Music operation for this revision.

At `b1bed8a`, Chromium applied 24 stale Repeat and Shuffle inputs when a title cleared and returned, a title element was replaced, or a linked artist changed and returned in one batch. A playlist change and return also escaped detection before the first command message and while a saved popup was opening a tab. At `fa69d52`, separate probes recorded zero clicks for 48 interrupted label sequences and eight interrupted startup selections. All eight unchanged inputs and four initial acquisitions clicked. Regression tests also covered temporary title classes, equivalent markup and album changes.

Holding the last MAIN read through tab closure reproduced the saved Mute timeout, without establishing the cause of the earlier run. The interrupted read correctly left only display metadata. The success test now closes after a completed sync. The interruption test checks rejection of stale and refreshed saved commands.

The local runs passed 698 Node, 95 Chromium and 11 Python tests, project checks and Firefox package validation. Windows Edge passed 49 control and layout tests during development and seven focused checks after the final observer changes. Playwright Firefox passed 22 page tests. Three Chromium closure and restore tests passed again after adding a test timeout. These checks used fixture players and simulated Deck events. Firefox extension delivery and live YouTube Music remain unverified for these changes.

At `1430b40`, 24 live Repeat and Shuffle inputs crossed a song change or return during MAIN delivery. A blank startup page also let an intervening list escape detection. At `697c746`, separate Chromium probes with and without a playlist ID recorded 16 clicks for 16 unchanged selections and none for 48 song, return or list changes. Both ordinary and held readiness retries accepted the first list and rejected a replacement or return. Chromium and Edge also rejected API-only departures with identical labels, canceled both commands waiting for a compact menu and accepted fresh inputs.

One concurrent Chromium run timed out waiting for a tab to reopen for saved Mute. The cause remains undetermined. The scenario passed six isolated repetitions and the complete 93-test rerun. All 697 Node, 11 Python, 48 Windows Edge control and layout and 21 Firefox page checks passed. Seven Edge checks passed again after field cleanup. Project and local Firefox package validation passed. These checks used fixture players and simulated Deck events. Firefox coverage excludes extension delivery.

At `6c5afd2`, pausing delivery just before MAIN let both Repeat and Shuffle click after the original list returned. Switching lists or removing the list and returning caused 16 stale clicks across saved, standalone and paired popup commands and simulated Deck inputs.

At `cfc2506`, Chromium and Windows Edge passed all 32 combinations. Only the eight unchanged cases clicked. A stale snapshot without a list ID and a title delayed through a readiness retry also rejected old inputs. Both compact menu orders canceled pending actions on a list change. A switch after the click left the replacement menu alone and produced no second click.

The local runs passed 696 Node and 11 Python tests, 91 Chromium integration tests, 46 Edge control and layout tests and 21 Playwright Firefox page tests. The additional post-click check passed separately on Chromium and Edge. The two Node suites with added document and restore assertions passed again. Project and local Firefox package checks passed. These tests used simulated players. Firefox coverage was limited to page code and package validation.

At `1725826`, four Chromium regressions failed. When the saved key was a watch ID, later queued ratings accepted a replacement artist with or without a URL on the destination. On an already open tab, a pending popup Like survived a change of song or artist and a return between observations.

Through `9d47500`, all four URL combinations applied three queued ratings when the artist matched and none when it differed. The open-tab test canceled the interrupted Like and allowed a fresh one. The original two-input probes recorded zero clicks in all eight conflicting cases. During the normal 150 ms popup retry interval, observed changes and returns within 15 ms (song) and 43 ms (artist) both prevented the click. The unchanged control clicked once. Node tests covered all nine saved popup commands, a playlist that changed and returned during Repeat or Shuffle, and a queued slider edit after an artist change.

All 695 Node, 87 Chromium and 11 Python checks passed, along with project and local Firefox package validation. Windows Edge passed 42 control and layout checks and the eight related checks again after the playlist update. In a concurrent run, one Firefox compact-menu check returned `command-timeout` instead of `playback-unconfirmed`. All 19 Firefox page checks passed on rerun and the same menu check passed three more times without changing its deadline. The timing discrepancy remains unexplained. Only Chromium ran the full local bridge scenarios. No signed-in Music session, physical input or signing submission was used.

At `794b136`, closing a tab while a saved Like waited for the title prevented the next saved rating from opening its tab within ten seconds. Missing artist credits allowed a premature click with a watch URL and caused early rejection with an API-only key. All five initial Chromium regressions failed.

With `46644f3` and `b3f09c2`, closing the first tab canceled Like. The next restore applied Dislike once to the intended song. Across all four URL combinations a matching late artist allowed one click and a different artist allowed none. Saved popup Mute also waited for a match and canceled on conflict or closure. Node checks cover tab loss across ten commands, all nine standalone controls and 144 arrival orders for the title, player ID, independent title, artist and optional URL.

One Chromium run failed the receiver replacement check. Earlier cancellation let the test send a fresh Next while the original tab could still be on `about:blank`. At `9a1df35` the test waits for the replacement document in that tab, checks for zero previous clicks and requires one Music tab and one fresh click. All 84 Chromium checks then passed. A separate run repeated 15 restore checks successfully.

All 690 Node, 42 Windows Edge control and layout, 19 Playwright Firefox page and 11 Python checks passed. Project and local Firefox package validation passed. Only Chromium exercised the full closure and delayed artist scenarios with the local bridge. No signed-in player, hardware input or new signature was used.

Through `f04c890`, a local Chromium player moved from a playing tab A to paused C. Before recovery, losing a single close notification left A selected and allowed a simulated Like on A. The updated bridge saved C after a single loss, persistent failure of the close route or a lost response. A missed final sync also recovered C on close. When the test stripped the optional recovery fields, the plugin retained A and the extension rejected the stale input without opening Music.

With a delayed player title, all four URL combinations previously returned `player-changed`. They now wait and apply one rating. Mute completed while Like waited. An intervening conflict canceled the old request but allowed a fresh rating. One full run exposed an intermittent rejection of popup Shuffle before the first API-only observation was marked display-only. An instrumented retry reproduced it on the third run. After the cache fix the same probe passed 18 consecutive runs. The playlist tests separately require a matching list and reject a different or missing list.

The final runs passed 678 Node, 72 Chromium and 11 Python checks, project validation and local Firefox packaging checks. Windows Edge passed 42 control and layout checks before the provisional cache fix and all eight affected checks on rerun. Playwright Firefox passed 19 page checks, including the delayed title and intervening conflict. Only Chromium exercised the complete failure and recovery sequence with the local plugin. No signed-in session, hardware input or signing submission was used.

Through `ade6f51`, four new Chromium assertions failed on the earlier implementation. When the playing tab's final read was held through two closures, the plugin kept A while the popup saved C. After the fix both saved C. A simulated Deck Like clicked C once on restoration and never clicked A. With a single tab, switching between a watch URL and API-only identification previously rejected the same song in both directions. Across all four URL combinations the updated tests observed one rating click for the saved ID and none for an identically titled different ID. Playback stayed paused.

All 670 Node, 59 Chromium, 41 Windows Edge control and layout, 18 Firefox page and 11 Python checks passed. The 14 Chromium selection tests also passed independently. Project and Firefox package validation passed locally. Only Chromium ran the new end-to-end closure and rating cases. No signed-in Music session, physical Deck input or new Firefox signature was used.

At `88b0699`, a Chromium fixture held the final player read while moving from A to B with identical labels and A's URL, then closed the tab. Previously the plugin dropped A's ID while the popup reopened A and clicked Like once. After the fix both records were display-only. Neither a stale nor a refreshed popup request opened a tab. A clean close still restored A and applied one Like. Windows Edge and a temporary instrumented Firefox extension also withdrew the interrupted ID from browser storage and the local plugin file and rejected Like.

All 669 Node, 45 Chromium and 11 Python checks passed along with project and local Firefox package validation. The Node tests included a late successful read, a newer tab selection during a pending read or queued publication, and clearing the standalone cache. These checks used local models without signed-in Music, physical Deck input or new Firefox signing.

Through `161e939`, the local Chromium player switched from A to B while the URL still identified A. Before the fix, saved Play, Repeat and Mute inputs reached B when the API ID disappeared. The same inputs and both ratings were rejected after the fix, with either an absent ID or the new ID. Chromium and Windows Edge also rejected saved inputs on conflicting metadata and after the original song lost and regained confirmation. A confirmed selection still allowed Like, Repeat, volume adjustment and Next exactly once each.

In two Chromium restores a 650 ms delay in A's title previously returned `player-changed` in 163 and 166 ms. Both matched retests applied Mute once, as did two delayed-ID controls. Disagreements between title sources, including conflicting rows in a 2,049-entry queue, produced zero rating clicks. The matching control clicked once. A temporary instrumented Firefox extension applied Repeat, rejected a held Mute after an ID loss and applied one fresh Mute after reconfirmation.

Two earlier Chromium runs timed out waiting for a rating tab. The second recorded a display-only target after closure. The exact timing of those failures remains unknown. In a controlled test, interrupting the final player read at close revoked the previous ID even with unchanged labels. The successful restore test now waits for a fresh confirmed sync and checks that the saved ID survives closure. The original deadlines still apply.

All 664 Node, 45 Chromium, 41 Windows Edge, 18 Firefox page and 11 Python checks passed, along with the project and local Firefox package checks. These tests used local player models and simulated Deck input. They did not exercise signed-in Music, physical Deck keys or a newly signed Firefox build.

Through `66e44c3`, the repeated-title regression starts with A and B sharing a label. The next label C appears while both IDs still identify B. The previous decision accepted C as B. In the revised Chromium and Windows Edge fixtures neither rating clicked, and neither the popup nor the saved record exposed a restore ID. The target stayed unavailable after both IDs reached C until a matching queue row identified C despite a stale selection index. A fresh Like then clicked once. A missing independent title can now leave a legitimate song unavailable indefinitely.

The two-skip tests cover 90 separate update orders and 409 orders with simultaneous changes, including shared titles and song revisits. A separate three-skip sweep covered 16,081 orders across five ID and label patterns and four title availability patterns. All 321,620 sequences matched the expected rating and restore decisions and recovered on final independent evidence. The sweep assumes that the player pairs each supplied title with its correct ID.

Passed 662 Node, 41 Chromium, 37 Windows Edge, 16 Firefox page and 11 Python tests, project checks and local Firefox package validation. A temporary instrumented Firefox extension also withheld the repeated-title selection, recovered from an interrupted page read and applied a fresh Like once. All player data and key inputs were simulated. These runs did not exercise a signed-in Music account or a physical Deck.

Through `c9bc906`, the local Chromium player no longer applied Like to C while showing B when the URL moved ahead of the player. The opposite order, with the title advancing twice before the player ID caught up, recovered on C without an API title. Previously the first case issued an incorrect click and the second left the correct target disabled. Chromium and Windows Edge also exercised both orders in the same document. Chromium, Edge and Firefox ignored fallback titles for unrelated IDs and rejected clicks when a matching response or queue entry contradicted the visible title.

The two-skip model covered all 90 individual update orders and 409 orders including simultaneous changes. The earlier no-title run at `1e45126` exposed 26 individual orders with an incorrect target and six more with a blocked final song. The revised model exposed neither failure. Separate local sweeps covered 16,081 three-skip orders under five title availability patterns and 1,970 interruption points each for worker replacement, read failure and write failure. All had distinct song titles and observable intermediate changes. They do not measure how frequently Music exposes those observations.

An initial browser run blocked a player whose placeholder changed before its first ID. Ignoring those startup placeholders restored the selection. Another test had assumed two new titles with only one ID change could immediately authorize the second title. The grouped update model showed that same observation could target the wrong song. The revised tests require a hold followed by recovery on matching evidence. In the separate 192-case detour model, 80 cases required this added confirmation. The 270-case history model passed unchanged.

Final checks passed for 658 Node, 39 Chromium, 35 Windows Edge, 15 Firefox page and 11 Python tests, the project checks and the local Firefox package. A temporary instrumented Firefox extension verified session recovery and one fresh Like. These were local models with simulated input, without signed-in Music or a physical Deck.

Through `5f377b3`, a local Chromium player showed B while the URL advanced from B to C and the API reported C without a title. Before the fix, all three Likes sent after 150 ms reached C and the extension saved C under B. After the fix, none reached C or saved a restore ID. Showing C restored ratings without an API title. Ordinary single skips and two skips with the correct final title still applied one Like each.

A failed isolated guard read followed by clearing worker memory also previously allowed a Like on C under B. Chromium and Windows Edge now withhold the rating and restore ID, remove the temporary recovery record and apply one fresh Like when the labels agree. A temporary instrumented Firefox 159 extension verified both transitions, recovery and cleanup. Node tests also covered repeated read failures, a session storage outage and a rapid skip during an unreadable page.

Final local checks passed for 651 Node, 37 Chromium, 33 Windows Edge, 14 Firefox page and 11 Python tests, the project checks and the Firefox package. These checks used local player models and simulated input. They did not exercise a signed-in Music account or physical Deck.

Through `7e7c01a`, local models looped 8, 9 and 14 songs three times in each update order. Previously a title-first return after eight other songs could stay blocked, and a stale label after a long detour could expose the wrong rating and restore ID. Both cases now recover when the correct label appears. The 192- and 270-case models passed with the current write acknowledgement format.

Chromium and Windows Edge completed a nine-song loop without API titles. After both page writes failed and worker memory was cleared, the extension rejected a stale Like, withheld the restore ID, removed the session record on recovery and applied a fresh Like once. Two earlier Chromium tests timed out and passed with unchanged deadlines. Node tests also reproduced and verified fixes for restart during failed cleanup and overlapping updates.

The first instrumented Firefox run failed at startup because packaging removed the storage permission. After retaining it, a temporary Firefox 159 extension confirmed session recovery, cleanup and one fresh Like. Firefox still uses extension-origin IndexedDB for pairing. Final checks passed for 645 Node, 35 Chromium, 31 Windows Edge, 14 Firefox page and 11 Python tests, the project checks and the local Firefox package. These checks used local Music pages and simulated input, without a signed-in player or physical Deck.

Through `7c0d2ec`, Chromium and Windows Edge rejected a stale bar title after a detour with no API titles. A failed guard write followed by a worker memory reset also left ratings and restores disabled until the right title appeared. A fresh Like applied once. A temporary instrumented Firefox extension reproduced both recoveries. A separate 192-case model varied URL availability, title source, detour length, worker replacement and write failures. The earlier 270-case model also passed.

A Chromium navigation test initially counted two messages. Chromium reordered object fields, triggering a redundant backup on all five sampled normal writes. An explicit write acknowledgement reduced that count to zero. The original navigation test passed unchanged. Final local checks passed for 638 Node, 34 Chromium, 30 Windows Edge, 14 Firefox page and 11 Python tests, the project checks and the local Firefox package. These used simulated Music pages and Deck input.

In a separate Chromium volume fixture, two normal unmute attempts restored 27%. Advancing the page clock by 2,889 ms during restoration expired the command and left the slider at 25% in both trials. This reproduces a possible cause of the earlier timeout. The original run did not record the exact timing within the command.

Through `674f4c4`, a local Chromium player showed B while reporting C without a title. After 6, 7, 8 or 12 intervening songs, no Like reached C and no restore ID was saved. With 6 or 7 songs the correct visible title restored ratings. With 8 or 12, recovery required a fresh API title. A thrown guard read and an empty frame result also blocked the incorrect Like and recovered on a later read. An instrumented Firefox extension combined a full title history and a missing read, then applied one fresh Like after recovery. A separate 270-case model varied the URL, history size, intervening songs, unresolved titles and failed reads.

All 633 Node, 33 Chromium, 29 Windows Edge, 14 Firefox page and 11 Python checks passed along with the project and local Firefox package checks. An earlier Chromium compact volume test timed out on Mute. The host clock jumped by about 2.9 seconds during that test. The cause remains unconfirmed. The rerun and final suite passed with unchanged deadlines. No signed-in Music session or physical Deck inputs were used.

At `d5a6f35`, the player reported song C while the bar still showed B, briefly returned other IDs, then reported C without a title. The Chromium regression test previously exposed a rating under the wrong title. Chromium and Windows Edge now rejected Like and Dislike, saved no restorable ID and applied one fresh Like after the bar showed C. A temporary instrumented Firefox extension also kept live and saved targets unavailable through a worker memory reset and applied one Like after recovery.

All 626 Node, 33 Chromium, 29 Windows Edge, 14 Firefox page and 11 Python checks passed, along with project and local Firefox package checks. These runs used local player models. They did not exercise signed-in Music or physical Deck inputs.

Through `0989bd9`, a local Chromium model kept title B with the player on C while both the URL and API ID disappeared. Before the fix a Like reached C under B's title. Afterward the live and saved targets remained unavailable until C's title appeared, with or without URL loss. A separate blocked injection after content-script validation reproduced a late rating on A after A → B → A. Chromium and Windows Edge now reject both delayed rating types and accept each fresh input once. A temporary instrumented Firefox extension also rejected the delayed Like and applied the fresh one once.

In a local HTTPS Chromium fixture, a saved mute initially failed with `player-changed` when startup observations took 260 ms. Keeping the provisional ID exposed a separate dispatch timeout from redundant scans. With both fixes, reopening the same song succeeded at 0 and 260 ms of added observation delay without increasing deadlines. For extension-created tabs the HTTPS server supplied the model directly because the page route did not reliably intercept their first navigation.

All 621 Node, 32 Chromium, 28 Windows Edge, 14 Firefox page and 11 Python checks passed, along with project and local Firefox package checks. One earlier Chromium run returned `command-timeout` during the compact-menu confirmation check and a focused rating run also timed out. Both passed on rerun under the original deadlines. The cause of those transient failures remains unconfirmed. These checks used local models, without a signed-in Music session or physical Deck input.

At `bc9a450`, the model covered all 16 update orders and API title combinations with and without a URL video ID. Chromium and Windows Edge rejected both a delayed Deck rating and a stale popup rating after a title changed and reverted. The same test advanced to a third song with the second title still visible. A fresh Like reached the third song once after the labels agreed. A temporary instrumented Firefox extension on a local page withheld ratings across an ID gap and a worker memory reset, then applied one Like after the new title appeared.

During validation a Chromium startup run lost the saved Repeat and Shuffle observations before a song ID was available. The revised model preserves those observed modes without enabling restoration. The final run confirmed each startup input once. The fixtures now provide an independent API title for intentionally identical titles and a paused watch ID for the restoration tests. Separate cases cover missing titles and IDs. Earlier Chromium runs also timed out waiting for a rating tab and a saved command. Neither timeout recurred in the final suite. Their individual causes were not established.

All 618 Node, 30 Chromium, 26 Windows Edge, 14 Firefox page and 11 Python checks passed, plus project and local Firefox package validation. These browser checks used local Music models. No signed-in Music session, physical key input or new signed installation was verified for this revision.

Through `01a67be`, the local player kept title A while the URL changed to B. With either an empty API ID or an early API switch to B, Chromium and Windows Edge rejected Deck ratings. After the title changed, a fresh Like clicked B once. Chromium retained the block after a forced worker restart. Closing during the API gap and restarting the browser left the toolbar popup unable to open B. In two alternating trials per condition, restoring the same song clicked once with both zero and 350 ms of added sync delay. Before the change, both delayed trials returned `player-changed`.

All 604 Node, 29 Chromium, 25 Windows Edge, 14 Firefox page and 11 Python checks passed, along with project and local Firefox package checks. A temporary Firefox 159 build with a test driver also recovered the pending change after its background identity cache was cleared and applied a fresh Like once. That check kept the background process running. These runs used local fixtures, temporary profiles and simulated Deck input. They did not exercise signed-in Music, physical hardware or a signed Firefox update.

Through `9ef7bb1`, closing a Chromium tab with URL B while the title and API still showed A left a display-only record in both stores. After a browser restart the toolbar popup showed A, disabled Play and Like, kept Open available and created no Music tab on an attempted Like. With no ID on first observation, both ratings stayed disabled. A fresh Like after the API supplied B clicked B exactly once. Chromium and Windows Edge rejected delayed popup requests captured without an ID even after an ID appeared for the same labels.

All 600 Node, 28 Chromium, 24 Windows Edge, 14 Firefox page and 11 Python checks passed, plus project and local Firefox package checks. Browser runs used local players and temporary profiles. Deck inputs were simulated. These checks did not cover signed-in Music, physical keys or the Firefox extension runtime.

Through `7926a9e`, an unpaired Chromium popup opened during an API gap retained the ID from sync and made zero clicks after the song changed. A second tab with identical labels and a different playlist inherited no ID. Stale saved Like, Repeat and Play requests opened no tab. A switch after the last worker check left playback, mute and repeat unchanged. Both URL and API-only IDs still reopened the intended video and playlist. Windows Edge also passed the first-read and late-switch tests.

The final runs passed 595 Node, 28 Chromium, 24 Windows Edge, 14 Firefox page and 11 Python checks, plus project and local Firefox package checks. Two earlier Chromium runs failed on startup volume and Repeat, then on a compact-menu timeout. Wall-clock jumps were observed, but causality is unresolved. The isolated responsive suite and the full rerun passed with unchanged deadlines and assertions. Browser tests used temporary profiles, local fixtures and simulated Deck input. Firefox checks covered page code only.

Through `77fbaca`, Chromium recorded zero clicks on a different song after a URL video or playlist parameter disappeared during an API gap, and after a standalone popup read missed the title. Both URL and API-only saved IDs reopened the same video and playlist on the local server and changed Repeat from NONE to ALL. Chromium and Windows Edge rejected a successor's Dislike rendered before its title. A real rating and an immediate API switch within one batch also returned `player-changed` in Chromium. The click was never repeated.

All 587 Node, 26 Chromium, 22 Windows Edge, 14 Firefox page and 11 Python checks passed, along with project checks and local Firefox package validation. These tests used temporary profiles, local player fixtures and simulated Deck input. Firefox page checks did not exercise the extension worker.

Through `5297cec`, Chromium and Windows Edge rejected both ratings when a known API ID disappeared and another song with identical labels appeared before delivery. When the click reached the intended song but only its successor changed rating, both reported `player-changed` after one click. Chromium also rejected Repeat and Shuffle on a different saved playlist and waited for the new popup selection with a 350 ms status delay. In a separate check, changing only the API ID immediately after a successful rating with identical labels also returned `player-changed`. The order could not be confirmed and the click was never retried.

The first cold-start run timed out because the model never restored a previously learned ID. Both cold-start sequences now check for no early rating, then expose the saved ID and require one click without playback. All 25 Chromium, 21 Windows Edge, 14 Firefox page, 583 Node and 11 Python checks passed, along with project checks and local Firefox package validation. These runs used local fixtures, temporary browser profiles and simulated Deck input. They did not exercise signed-in Music, physical keys or a newly signed extension.

Through `2865bbc`, Chromium paired the plugin from `v1.3.0` with the development extension and the development plugin with the released extension. Both combinations negotiated protocol 1 and applied Mute, Unmute, Repeat and Shuffle to the local player. The development plugin withheld both Deck ratings from the released extension and delivered the next four controls. Storage tests opened single Chrome, Edge and Firefox pairings, verified the original file stayed unchanged on startup, added a second browser and checked authentication and track ownership after restart.

This refactor passed 573 Node tests, 23 Chromium checks, 19 Windows Edge checks, 11 Python tests, project checks and local Firefox package validation. The browser runs used temporary profiles and simulated Music pages. No signed Firefox update or hardware test was performed. The four previously observed edge cases involving missing IDs, saved playlists, rating confirmation and delayed popup refresh remain outside this refactor.

Before the target checks, a discarded Music tab could receive Like while a different song was saved. With the new worker, reversing the order of two discarded tabs produced `target-ambiguous` in both orders. The paired Chromium and Edge regression tests kept both tabs discarded for Like and Dislike. A separate test sent a captured key to verify that a rating observed only after a title change cannot confirm the original request.

Deterministic tests crossed four acknowledgment timings, four restored tab lists, three wall-clock offsets and two reconnect timings. All 96 sequences preserved input order, isolated late and duplicate replies and released timers. Delayed launch and readiness tests reproduced a native launch after expiry, a late launch error rejecting a delivered command and a lost disabled-control diagnosis. Each case passed after correction.

Through `22e480a`, Node passed 560 tests, Chromium 159.0.8154.6 passed 18, Windows Edge 159.0.4402.78 passed 14 and Playwright Firefox 159 passed 12 responsive checks. The Chromium run included two observed forward wall-clock steps of about 2.3 seconds. Firefox package validation, project checks and 11 Python tests passed. These runs used local player fixtures. They did not verify a signed-in Music account, the installed Stream Deck host, physical keys, native browser startup after actual sleep or a newly signed Firefox installation.

Follow-up through `8330a49` reproduced three gaps. A paired Chromium fixture kept the URL on song A while the title and player API advanced to B. Both ratings previously clicked B and reported success. They now returned `player-changed` with zero clicks. Both clicked once when the IDs matched. In a separate two-tab run, closing A during a paused poll previously changed B's repeat and shuffle settings. After the fix, B remained at `NONE` and Shuffle off. The next Open still arrived. Simulated late timers previously lost the second input after a final acknowledgment. Both Next and Mute now arrived in either order with one launch, while a separate expired volume step stayed rejected.

The follow-up passed 563 Node tests, 20 Chromium checks, 16 Windows Edge checks, 13 Playwright Firefox page checks, 11 Python tests and the project and Firefox package checks. Chromium and Edge ran paired rating tests. Firefox ran the page function on a fixture without installing a signed extension. These checks used simulated inputs and local pages.

Through `744529c`, paired Chromium and Edge tests covered two further changes during delivery. With no video ID in the URL and unchanged labels, changing the API song blocked both ratings. Switching playlists as the compact menu opened blocked Repeat and Shuffle. Both cases previously clicked the replacement target and reported success. Each unchanged target received one click. Stale popup IDs also returned `player-changed`.

The first cold-start test timed out because the fixture never restored the saved API ID. With a delayed ID, the test verified zero early clicks and one rating after a match while paused. A separate popup rating timed out after navigation. Its exact cause was unconfirmed. The test now checks the popup's destination ID before requesting a successful rating and separately checks rejection of stale IDs.

Local checks passed 568 Node tests, 23 Chromium checks, 19 Windows Edge checks, 14 Playwright Firefox page checks and 11 Python tests. Project and Firefox package checks passed. These runs used local player fixtures. Signed-in Music, hardware and installation of a new signed Firefox build remain unverified for these changes.

### December 25 Pause, volume and disconnects

The earlier Windows installation from `c7fa9b9` used fresh pairings, signed Firefox 1.3.0.3 and separate Virtual and Plus profiles. All 40 files in the seven original profiles matched their backups. Six maintainer inputs on the Plus changed Firefox volume through 26 → 0 → 26 → 30 → 26 → 0 → 26% while Chrome stayed at 27%. One unexpected Chrome mute during background automation did not recur in three repeats. Its cause and the cause of the Stream Deck app's failure to exit remain unknown.

The follow-up through `1ae264d` used local player models. Before the changes, a BUFFERING → PAUSED transition before or after Previous or Next could trigger Play. A transient UNSTARTED, ENDED or CUED state could confirm Pause. The Chromium control fixture also exposed a loaded player which reports UNSTARTED while paused. The revised check requires a sustained media transition for this case. Volume tests injected an unexpected mute and delayed rollbacks. A fixed wait on every step initially delayed rapid dial input. Intermediate checks restored the original five-step test.

Two Chromium runs timed out opening Music after closing the profile between input batches. The second traced a queued Toggle expiring before delivery. A separate command-service test reproduced a blocked launch with a dropped poll and outstanding acknowledgment. The Chromium startup sequence passed after separating new inputs from earlier deliveries. The browser launch itself was simulated.

Through `1ae264d`, the Node suite passed 490 tests, Python passed 11, and the local Firefox package and static checks passed. Chromium 159 passed 16 integration tests. Windows Edge 159 passed 12 control and layout tests and Playwright Firefox 159 passed 11 page tests. With a local SDK host and temporary app data, the Windows Stream Deck Node.js 24.22.1 runtime exited in 14 ms after normal closure and 11 ms after abrupt disconnection. The same port could be bound immediately in each case. These checks did not exercise the updated code on a signed-in Music site or verify shutdown of the Stream Deck application.

Through `0f9ac8f`, regression tests reproduced and then prevented extra Play calls for BUFFERING → UNSTARTED with paused, loaded media before and after both navigation buttons. A different destination still started. Rejected relative and absolute volume changes kept 27% through unmute instead of the modeled 25% rounding. Accepted changes, manual input and changes to track or gain cancelled restoration.

A loopback test withheld the result and next poll, then sent a new Toggle after 3.2 seconds. Only the new request received the simulated launch. Clock-controlled tests covered eight missing replies, duplicate Open across a disconnect and a blocked Toggle outliving its dispatch window. Node passed 502 tests and Python passed 11. Chromium 159 passed 17 integration tests, Windows Edge 159 passed 13 control and layout tests and Playwright Firefox 159 passed 12 page tests. Static and local Firefox package checks passed. These runs used local player models. The installed builds and signed XPI were unchanged.

Through `863721b`, loopback tests withheld the result and the next poll. Open and Toggle each triggered a single simulated launch when pressed 80, 1400, 2600 or 3100 ms later. Reconnecting before the key press released eight occupied slots and a lost Open. Slow startup retained a second Toggle and a volume step. A long-held poll initially caused duplicate Open delivery. Measuring the grace period from delivery fixed that case.

The player model reproduced a PAUSED destination blocked by buffering on the previous selection. Both navigation buttons then started the new track once while preserving same-track Pause. Decreasing volume at muted zero or setting zero caused no write and retained 27% through unmute. Node passed 522 tests and Python passed 11. All 17 Chromium integration tests, 13 Windows Edge control and layout tests and 12 Playwright Firefox page tests passed on browser version 159. Static and local Firefox package checks passed. The browser tests used local player models. This revision was not installed in the user's profiles.

Through `c308d29`, the loopback tests now verify that a valid document ID survives the initial sync and delivery. The earlier placeholder was discarded during normalization. With a valid ID, startup originally timed out when Music restored a tab. A final acknowledgment, sync or status request just after a new input could also lose that input. All seven timing and restoration comparisons passed after the fixes. Continuous traffic still expired a blocked live input.

Chromium 159 restored the previous watch URL with one Music tab and one Play input. The extension worker and session restoration were real. The site and native launcher were simulated. Node passed 533 tests, Python passed 11 and Chromium passed 17 integration tests. Windows Edge 159 passed 13 control and layout tests and Playwright Firefox 159 passed 12 page tests. The latter two runs did not test session restoration. Static and local Firefox package checks passed.

At `fc47bf9`, a temporary Chromium 159 profile reproduced `player-changed` with a worker return at 459 ms. A slower return at 2,656 ms succeeded. After the fix, the worker returned at 436 ms and the single restored tab received Play once. Starting Chromium 50 ms and 2,200 ms after input also passed with real session restoration, a local player and a simulated native launcher.

Loopback tests placed the last acknowledgment before, between and after two Deck inputs. Toggle and Next arrived in order in all three cases. With the acknowledgment between inputs, controlled timers reproduced a lost Next and two launch requests. The fix required zero launches on reconnect within grace and one after expiry. A delayed timer also discarded an expired volume step without losing a fresh Next.

At `6add9d9`, Node passed 539 tests and Chromium passed all 17 on the final run. Two earlier Chromium runs each failed one case. Previous after volume returned `player-not-ready` before the fixture cued (909 ms elapsed, 3,285 ms wall time). Mute timed out on the next run. A clock monitor during that run measured three advances of 2.00–2.06 seconds relative to monotonic time. Their contribution remains uncertain. The rerun used unchanged deadlines. Python passed 11 tests, Windows Edge 159 passed 13 control and layout tests and Playwright Firefox 159 passed 12 page tests. Static and local Firefox package checks passed. No user profiles were updated.

At `60bb4ac`, Chromium 159 replaced the tab ID on discard. Previously, Toggle, Next and Mute each failed with `player-changed` before the next poll. After the change, Toggle, Previous, Next, Mute and a volume step each succeeded as the first input in separate temporary profiles. The integration suite also verified that Mute woke the tab and left playback paused.

Through `c8fbdc1`, seven loopback comparisons used the packaged plugin and the extension command executor with simulated tab IDs. Reusing an ID previously lost the first input after reconnect or the next input before sync. All seven passed after the change. A new worker publishing before its first poll retained the document binding. Chromium confirmed the worker ID on sync but assigned a different tab ID during actual session restoration.

The final runs passed 544 Node, 11 Python, 17 Chromium, 13 Windows Edge and 12 Playwright Firefox tests. Static and local Firefox package checks passed. An earlier Node run timed out after a final status request. Chromium initially rejected Previous after Dislike with `player-not-ready` (1,196 ms elapsed, 3,469 ms wall time). The unchanged Chromium rerun passed despite three wall-clock advances of 2.28–2.35 seconds. Causality remains uncertain. The tests used local players and left user installations unchanged.

### December 24 Windows Virtual Stream Deck

The installed plugin and Chrome extension matched the local 1.4.0-dev build `4c71d50`. Windows UI automation operated Stream Deck 8.0.0.24582, Chrome 159.0.8154.59 and Firefox 162.0.2 with signed-in YouTube Music tabs. The target switched from Chrome to Firefox and back. The other player stayed paused. Both browsers handled virtual Play/Pause, Next, Previous and Repeat, plus popup playback and Like/undo.

- **Chrome.** A virtual Repeat worked on a stale background player. In a separate stale interval, a direct popup-equivalent `/control` request for the existing 27% volume succeeded in 25 ms and refreshed the same track. Previous at zero started the same song. A direct site Pause held for over ten seconds. The reporter's persistent restart was not reproduced.
- **Firefox.** Three quick Play/Pause pairs succeeded with signed 1.3.0.1. With the temporary development ZIP, all four muted attempts stopped at 905–932 ms between plugin inputs. Both builds passed this sample. The cause of the earlier intermittent failure remains open.
- **Error recovery.** After a Firefox page reload, the Current Track key returned `autoplay-blocked`. Muting on the site and pressing a separate Play/Pause key started playback. The original warning cleared, the record showed recovery after switching to Chrome, and Clear removed it.
- **Volume.** Chrome returned from 27% to 25% after mute/unmute with both a virtual key and the site's own button. Firefox returned from 26% to 25% using the virtual key. The underlying rounding mechanism was not established.
- **Restoration.** Removing the temporary Firefox extension restored signed 1.3.0.1. Its popup reported missing credentials. A new PIN reconnected Firefox and disappeared after use. A volume request succeeded. Chrome and Edge credentials, port settings and all 26 profile manifests matched their initial values. Both original songs were paused at their initial displayed positions and volumes. Shuffle and Dislike were left untouched. This run did not cover physical controls, a full browser restart or a PC reboot.

#### Volume follow-up

On both signed-in sites, muting and unmuting a 27% slider returned it to 25% with unchanged media volume and player API volume 7. Adding four points then reached 29% (API 8). Without the mute cycle the same step reached 31% (API 9). Both native site buttons and bridge commands exhibited the slider change. These measurements concern player values while paused.

The revised page function ran directly in the existing Chrome and Firefox tabs. A mute cycle preserved 27%, then a four-point increase reached 31% (API 9). In Chrome's compact layout, both mute buttons were hidden. The explicit API toggled the media mute state with the slider at 27%. The initial paused positions and volumes were restored. The installed extensions stayed in place.

In Chrome, changing the page width from 799 to 1353 CSS pixels while muted preserved 27% on unmute. In the reverse direction, the compact API unmuted the media at unchanged gain but left the slider at zero. After the correction, the same transition restored 27% and the next four points reached 31%. Firefox also passed the 27% to 31% check at a fixed width. These checks ran the page function directly. Chrome returned to 27% at 68 seconds and Firefox to 26% at 24 seconds, both paused.

On the subsequent retry and confirmation revision, the page function ran on both signed-in sites while paused. Unmute restored 27%. Consecutive steps of +4, −1 and −3 reached 31%, 30% and 27%. The slider property and displayed percentage agreed at each step. Both windows and original player states were restored.

The Chromium integration test used the unpacked extension, local bridge and a fixture player. It covered a replacement slider rendered after 420 ms, a second rounded update after 250 ms (80 ms on the preceding revision), a closed compact menu with a zero slider, disabled controls, rejected adjustments and an explicit retry after an ignored unmute. Node cases included second renders at 80, 250 and 420 ms, incomplete metadata, manual input, rejected writes and command deadlines. The full run passed 454 Node tests and five browser tests. The delayed updates and rejections were simulated.

#### Post-refactor integration

Windows Stream Deck 8.0.0.24582 ran the packaged plugin from `1.4.0-dev+g0c00bc6d24f0.local20261224080432367`. Chrome 159.0.8154.59 loaded its unpacked extension. Firefox 162.0.2 retained signed 1.3.0.1.

- On signed-in, paused Music tabs, switching the target in the inspector isolated virtual Repeat, Mute and volume keys. Both Repeat cycles returned to off. Chrome went from 27% to zero, 27%, 31% and 27%. Signed Firefox went from 26% to zero, 25%, 29% and 25%. A volume command restored 26%. Direct bridge checks agreed with the site sliders. The development volume function executed separately in the Firefox page returned to 26% after mute, reached 30% and restored 26%.
- A separate headless Edge 159.0.4402.78 profile used an unused Brave pairing slot and the development extension with an intercepted local player page. The browser under test was Edge. The pairing and target survived a Stream Deck restart. All 12 virtual key actions were exercised in two layouts. Open left the model paused. Ratings, Shuffle, Repeat, mute and volume were reversed. The popup command handler also toggled the model. A page Pause about 0.4 seconds after Next held for 64 seconds without another play request. The page stayed paused for 7.5 seconds after reload. Disabling Next produced `player-not-ready` in the inspector. Re-enabling it and retrying marked the record recovered, including after switching to Chrome.
- A copy of the development Firefox ZIP with a temporary test driver passed a separate Playwright Firefox 159.0 and Chromium 159.0.8154.6 check with local player pages, including target isolation and delayed slider updates. These runs did not establish full development-extension playback on signed-in Firefox, physical dial behavior or resolution on the reporter's computer.

During automation, a click intended for an offscreen inspector field landed in the underlying Chrome Music page. Chrome was subsequently playing without a corresponding plugin playback trace. The click is a plausible cause. A direct site Pause held for over a minute. The test driver then checked visibility and window ownership before clicking. Chrome ended paused at 33 seconds instead of the original 68. The original track identity was unavailable, so the position was not reset. Firefox remained paused at 24 seconds.

The temporary pairing was removed. Plugin and Chrome files, all 26 profile manifests, credentials, port configuration and selected target matched the pre-test snapshot. Both signed-in players reconnected at their initial volumes with Repeat and Shuffle off.

#### Fresh profiles and signed Firefox 1.3.0.2

Stream Deck 8.0.0.24582 started with the packaged plugin from `0c00bc6`, a new two-page Virtual Stream Deck profile and no bridge credentials, configuration or track cache. The 118 plugin files and 59 Chrome files matched staging. Firefox 162.0.2 installed the signed XPI byte-for-byte. Compared with the development ZIP, the XPI added signatures and changed the manifest version to 1.3.0.2 and minimum Firefox version to 142.0.

Separate PINs from the inspector paired fresh Chrome 159.0.8154.59 and Firefox profiles through the toolbar popups. Adding Firefox left Chrome selected. Open reached the Premium page in each browser before sign-in. After the maintainer signed in, each popup muted only its own paused player. Open and connection settings had equal left and right insets of 29 pixels in Chrome and 30 in Firefox.

- Virtual Mute restored 27% in Chrome and 26% in Firefox. A four-point increase reached 31% in Chrome and 30% in Firefox. Volume Down returned both to their test levels. Both tabs finished at the initial 100%, paused, with likes undone, Repeat off and Shuffle off.
- With Chrome at 1894 pixels and Firefox at 1676 pixels of outer window width, the site hid the queue buttons. The bridge reported no mode and the corresponding keys returned `repeat-unavailable` and `shuffle-unavailable`. Widening the windows restored the controls. Both players cycled Repeat and toggled Shuffle independently. The inspector retained the failure across targets and marked a successful retry as recovered. The exact layout breakpoint was not measured.

All 12 key actions were exercised on a separate headless Edge 159.0.4402.78 profile with the unpacked extension and a local player model. A direct page Pause 0.4 seconds after Next held for 65 seconds without another play request. The model stayed paused for nine seconds after reload. Stream Deck restarted with all three connections and the selected Edge target intact. Current Track still toggled the model. Removing the Edge connection left the other two usable.

After Firefox closed, the inspector showed that credentials were retained. Both test browsers were launched again with their explicit profile paths. Open reached active players without new PINs and Firefox Repeat worked again. After relaunch the Firefox tab title was unavailable to UI automation. The bridge reported all three Repeat transitions. This did not test launching a closed default browser from a key, signed-in playback or track navigation, physical controls or the reporter's environment.

The temporary profiles were removed. The original plugin and Chrome files, 26 profile manifests, authentication, port configuration and selected browser matched the initial snapshot.

#### Compact player follow-up

On December 24, the signed-in Windows Chrome tab stayed paused at 33 seconds and 27%. The installed extension's queue and rating selectors matched `0c00bc6`. Measurements below use the page viewport in CSS pixels at device pixel ratio 1.75. Browser zoom and docking DevTools affect the available width. Only Chrome was inspected at these breakpoints.

- The site's `max-width: 1149px` rule hid the usual Repeat, Shuffle and volume controls. At 799px the player still exposed `repeatMode` and `shuffleOn` while the bridge reported neither. Opening the controls menu exposed `#expand-repeat.repeat` and the bridge cycled Repeat back to off. The menu's `#expand-shuffle` lacked the `.shuffle` class. Clicking it changed `shuffleOn` from false to true and back while the bridge continued reporting no mode.
- The rating controls were visible at 936px and hidden at 934px. At 799px the Like request failed with `player-not-ready` while the page retained the original rating. Previous and the menu opener were visible at 618px and hidden at 614px. Play/Pause and Next stayed visible at both widths. Playback and navigation were not triggered.
- After shrinking to 275px and widening again, a hidden `.top-player-bar` preceded the visible player bar. Both passed the 1.3.0 button eligibility checks. The development volume function from `0c00bc6`, executed directly on the page, failed to mute at 799px and 1189px. An in-memory comparison changing only the bar lookups to select the visible bar muted and restored 27% at both widths. This does not establish when the duplicate first appears or explain the reporter's automatic playback.

#### Responsive controls in 1.4.0-dev

On December 24, a direct check in the signed-in Chrome tab found that the collapsed menu used `aria-hidden="true"` while `hidden` was false. Its children still had rendered boxes briefly after closing. The first implementation missed that route. After adding the accessibility-state check, the in-progress observation and queue code ran directly in the page with unrelated branches removed for console input. The installed extension stayed in place.

| Chrome viewport | Observed result |
| --- | --- |
| 799 CSS px | The closed menu exposed off states. Five requests cycled Repeat through ALL, ONE and NONE, then Shuffle through on and off. The menu closed after each request. |
| 614 CSS px | Repeat, Shuffle, Previous and Mute reported hidden. No input was sent at this width. |
| 1189 CSS px | Repeat and Shuffle reported off again. The page function reported no restrictions on transport, queue or volume. |

The media stayed paused at 34 seconds and 27% throughout these measurements. The original tab selection and window bounds were restored. The checks did not exercise the installed plugin or the isolated rating reader on the live site. They establish the mode transitions, without a comparison of individual queue positions.

For `d573851`, 463 Node tests, 11 Python tests, static checks and the local Firefox package check passed. All six Chromium 159.0.8154.6 browser fixtures passed in the final run. Intermediate runs included a standalone popup volume timeout and intermittent `player-not-ready` after opening a new tab. The test now checks slider readiness separately and logs timing and control state on failure. The volume timeout was not reproduced in the final runs. Its cause remains unknown.

A focused comparison opened a new fixture tab through Dislike and immediately requested Previous. It succeeded 24/24 times on `7831b77` and 23/24 on `d573851`. On the missed input, the ready API still reported state −1, no track and media readiness 0. The enabled button received no input before the original two-second deadline. At measurement, wall time since document creation was 2,337 ms and the monotonic elapsed time was 1,054 ms. The 1,283 ms difference explains how the deadline could expire before the delayed fixture selection. Its origin and any connection to the code changes remain unconfirmed. Keep the deadline to prevent late input after suspension.

Windows Edge 159.0.4402.78 passed the paired controls and layout fixtures. Firefox 159 passed the layout fixture. A temporary Firefox extension using the development ZIP with a test driver passed compact Repeat and Shuffle, volume restoration at 27%, a four-point increase, delayed slider updates and browser switching with the Chromium package. These tests used local player fixtures. Live-site checks in Firefox and Edge, a new signed Firefox installation and physical hardware checks remain separate. No signing submission was made.

On December 24, build `1.4.0-dev+g6919622264ea.local20261224115356533` passed package checksum verification. At `6919622`, 464 Node tests, 11 Python tests, 11 Chromium browser tests, seven Windows Edge tests and six Firefox layout tests passed, along with static and local Firefox package checks. The Chromium run included the cold-tab case. A passing run does not resolve the earlier intermittent deadline observation.

Using local fixture pages, simulated Deck keys and both paired and standalone Chromium popup commands produced the following results.

- Replacing the player during Previous produced `player-changed` and zero Play requests. The loaded track could pause with an empty queue.
- The active slider read 27%. A four-point key input reached 31% and the popup set 37% in separate runs. The hidden duplicate stayed at 82%.
- Changing the song during menu opening with no initial API track ID produced zero Repeat inputs. With the original song and a 150 ms opening delay, Repeat reached ALL and the menu closed.

The temporary Firefox package with a local test driver also passed compact Repeat and Shuffle, 27% mute restoration, the four-point adjustment, delayed rendering and Firefox → Chromium → Firefox target switching. These results cover simulated players and inputs. The updated build has no signed-in site, signed XPI or hardware verification.

**December 24 follow-up on volume and track identity.** With the extension from `d1a891c` and the existing plugin, the paused, signed-in Windows Chrome tab retained the same title, artist and fallback key through wide → 614 → 789 → 614 CSS px → wide. The old plugin reported 27%, 0%, 27%, 0%, 27%. The original extension files and window layout were restored.

Build `1.4.0-dev+g108f70ffb32d.local20261224130645499` passed checksum verification. With a local player and simulated SDK host on Windows, Chrome 159's toolbar popup and the packaged plugin's dial feedback showed 27% → — → 0% → 50%. Firefox 162 with a temporary pairing driver passed the same dial checks. The new Chrome popup also passed with the installed plugin binary in isolation, while that binary still sent 0% to the dial for an unreadable slider. No hardware, signed Firefox update or live site volume display was verified on this build.

At `108f70f`, 466 Node tests and the 12-test Chromium rerun passed. One earlier Chromium run rejected delayed unmute and left an unacknowledged Repeat menu open. Both cases passed three more runs each. Separate monitoring measured wall-clock jumps of +1762 and +1659 ms relative to monotonic time. Injecting +1762 ms into temporary page fixtures reproduced both failures. The original failing run had no clock trace, so the cause remains unconfirmed.

**Duplicate bars and clock changes.** At `2de1568`, 469 Node, 11 Python, 14 Chromium, 10 Windows Edge and nine Firefox tests passed. The local Firefox package check and development package checksums passed. In isolated Windows Chrome 159 and Firefox 162 profiles with the packaged plugin and a simulated SDK host, a fixture exposed two visible bars and a separate media element at 65%. Dial feedback in both browsers and the Chrome toolbar popup showed 50% → — → 50% as the duplicate appeared and disappeared. Firefox used a temporary pairing driver. These checks used no signed-in player or physical Deck.

With a simulated +1762 ms adjustment and four seconds remaining at entry, the delayed slider returned to 27% and compact Repeat completed once. With a one-second cutoff, the same jump expired the operation and blocked further corrections or menu clicks. Moving the clock back did not extend the original time allowance. These tests do not establish the cause of the earlier intermittent failures.

**Missing volume slider.** Build `1.4.0-dev+gf5a31cb8f3e6.local20261224140542465` passed checksum verification. With a local player at 7% media gain, removing and restoring the slider produced 27% → — → 0% → 50% in the Windows Chrome 159 toolbar popup and in simulated dial feedback from the packaged plugin with Chrome 159 and Firefox 162. Firefox used a temporary pairing driver. Worker tests retained the same song's last percentage across restart and accepted a new zero without carrying it to another song.

The final runs passed 471 Node, 11 Python, 15 Chromium, 11 Windows Edge and 10 Firefox tests. Two earlier Chromium runs passed the missing-slider checks but later failed on compact unmute (`player-rejected`) and volume assignment (`command-timeout`). Four instrumented repetitions passed. The intermittent failures remain unexplained. No signed-in site, signed Firefox update or hardware verification was performed for this build.

**Storage read failures.** At `b65e6f6`, isolated Windows Chrome 159 and Firefox 162 profiles retained 27% after one or repeated simulated read failures with no slider. Tests used the packaged cache module with Chrome local storage and Firefox IndexedDB, a temporary Firefox driver and fresh cache instances. Recovery preserved 27% while updating Repeat, accepted a subsequent 0% and cleared the record on request. The 474 Node, 15 Chromium and 11 Python tests passed, along with local Firefox validation and package checksums. These checks did not reproduce an operating system storage outage or exercise live Music playback.

**Command refactor.** At `c7fa9b9`, 475 Node, 11 Python, 11 Windows Edge and 10 Firefox tests passed. The packaged plugin with a simulated SDK host and local player pages switched between Windows Chrome 159 and Firefox 162 without affecting the other player. Each browser restored 27%, 26% and 27% across three desktop mute and compact unmute cycles. Firefox used a temporary pairing driver. Package checksums and local Firefox validation passed. No signed-in playback or physical Deck was exercised.

The first Chromium run passed 14 of 15 tests. Previous after a Dislike launch returned `player-not-ready` before the fixture was cued. The page measured 556 ms elapsed and 2,310 ms by wall clock, consistent with a measured +1,754 ms host clock adjustment. In a separate Chromium fixture, advancing the page clock by that amount during the two-second dispatch window reproduced expiry with zero clicks on both `1b7dcff` and `c7fa9b9`. Both clicked once with a stable clock. All 15 tests passed on an unchanged rerun. This comparison does not establish the cause of earlier volume failures.

### December 24 multiple browsers

The 1.4.0-dev plugin ran with two Playwright Chromium 159.0.8154.6 profiles using the same extension origin. Real MV3 workers remained paired during target switches. Play, mute and next reached only the intended page. Unpairing one left the other authenticated.

A separate run paired Playwright Firefox 159.0 and Chromium 159.0.8154.6 against one temporary bridge. A test script in the temporary Firefox extension initiated pairing. Deck events played Firefox, muted and advanced Chromium, then shuffled only Firefox. Both runs used local player pages. These checks did not change the installed extensions, use signed-in playback or operate a physical Deck.

The SDK host fixture switched the title and volume between clients sharing a tab number. The port test now waits for both listeners to reconcile their tabs before requesting a move. One cold-start navigation check returned `player-not-ready` during concurrent suite execution. The full browser suite passed on a separate run. The transient failure's cause remains unconfirmed.

### December 23 local Firefox signing checks

For 1.4.0-dev, web-ext 10.10.0 reported zero errors, warnings and notices on the Firefox 142+ submission candidate. Both the default manifest and a local test with version `1.3.0.1` preserved all 59 staged files in the generated archive. Adding an inline script to a scratch copy made the check fail. Linting the ordinary Firefox 128+ temporary ZIP separately gave two minimum-version warnings for the data declaration.

Windows Firefox 162.0.2 accepted the test candidate as a temporary extension in an isolated profile and reloaded it with ID `music-deck-bridge@minjungw00.github.io`. The signing tests used a simulated download and synthetic signature files. No AMO submission, signed installation or restart persistence was tested.

#### Signed Firefox 1.3.0.1 follow-up

The maintainer submitted the unlisted 1.4.0-dev build as Firefox 1.3.0.1. The downloaded manifest lacked the final LF from the original candidate. All 58 other payload files matched. After generating the manifest without that LF, all 59 files matched byte for byte. Local recovery preserved the downloaded XPI (SHA-256 `73bcbce4b99c83b59fedef669aca2440aa0cb13a9b9f3c1ca55c448a8dabd126`).

Windows Firefox 162.0.2 installed this XPI through Marionette with temporary mode off and signature enforcement on in an isolated profile. After installation and again after a full restart, the profile reported version 1.3.0.1, signed state 2, active and enabled. The installed XPI matched the download. This check covered installation and persistence only.

### December 23 toolbar popup width

On Windows, the unpaired Korean Firefox 162.0.2 popup measured 1,412 physical pixels wide with 30px left and 877px right of Open YouTube Music. The extensions menu and pinned button gave the same result. Moving the fixed 320 CSS px width from the root to the body removed the excess. Restoring the original CSS brought it back.

Body width alone increased the Chromium fixture viewport from 326 to 332 CSS px. Capping the root at 320 CSS px restored 326. With both changes, Windows UI Automation measured Firefox at 565px with 30px on either side and Chrome 159.0.8154.59 unchanged at 570px with 29px left and 39px right including the scrollbar. Both measurements held with settings open and closed. The eight-language Chromium fixture checks the insets allowing for the scrollbar.

### December 23 signed-in Chrome and Firefox

On Windows, Chrome 159.0.8154.59 and Firefox 162.0.2 ran the unpacked and temporary extensions from `1.3.1-dev+gcaaafa17b66c.local20261223112144195` on signed-in YouTube Music tabs. Windows UI Automation operated the toolbar popups and site controls. Each extension paired by PIN to its own packaged plugin process in test mode. Deck inputs used the test event endpoint. This run did not exercise a physical or Virtual Stream Deck.

- Chrome's first popup Play advanced the site clock from 2 to 4 seconds and Pause stopped it. Firefox's first popup and Deck attempts left the clock at zero. After reload a Deck attempt returned `playback-unconfirmed` after 10.06 seconds. The enabled button had received `play-button`, with `inputUserEverActive=false`, state −1 and media ready state 4. Firefox displayed its audible autoplay block. After a direct site mute and unmute, the same Deck input started playback. Direct site Play also allowed later popup Play/Pause. The reporter's Chrome failure occurred earlier in preparation without a recorded input.
- Both bridges reported ready artwork. Both popups focused Music and controlled Play/Pause and track navigation after activation. Chrome initially reported a changed selection and stayed on the same track on Next. Retrying moved forward and Previous returned. Volume, mute, Like and Repeat changes were observed. Shuffle stayed off after the request. Queue order was not independently measured.
- Dislike advanced the track in both browsers and the bridge reported `player-changed`. The Firefox undo attempt returned `playback-unconfirmed`. After returning to the original track and clearing the rating, both tabs showed `INDIFFERENT` after reload.
- Previous at about one second started the same song. Direct site Pause held at three seconds. None of 150 samples per browser showed playback over 70 seconds in Chrome and 66 seconds in Firefox. Both were paused at zero at the final check 16 seconds after reloading.

The original track, paused state, rating, repeat and shuffle indicators, mute and site volumes (Chrome 27, Firefox 100) were verified after restoration. Both test pairings, temporary extensions and isolated profiles were removed and the Chrome store extension was re-enabled.

#### Follow-up with the same browsers

The final installed test files matched all 57 Chrome, 59 Firefox and 118 plugin files in the `8fba3b5` development archives. The same signed-in test setup exercised both toolbar popups.

- Firefox still required interaction on Music for audible playback. The popup identified the block and instructed the user to play on the site. An earlier run of the same policy check measured `autoplay-blocked` in 680 ms. No browser permission changed.
- A temporary Chrome probe showed the original Dislike change preceding the title update in one mutation batch. By callback time the selection had changed. Both final extensions accepted the original rating, allowed the automatic skip, then showed Dislike on returning to the song. Clearing it succeeded and both reloaded tabs showed no rating.
- Shuffle changed from off to on and back off in both browsers. A separate Chromium fixture verified a one-time permutation with no persistent mode. Both live popups moved to Next and returned to the original track. Windows automation could still find an outdated popup in an inactive Chrome window during development. The final run focused the window and reopened the popup. The initial Chrome rejection has no proven single cause.
- The original song, stopped clock, ratings, mute, volumes and queue mode indicators were restored. Both test pairings and temporary installations were removed. The store extension was re-enabled. All 406 Node tests, four Chromium integrations, three Python tests, static checks, Elgato validation and archive checksum checks passed.

### December 23 delayed controls and reloads

Paired Chromium 159.0.8154.6 with the packaged plugin and extension from two 1.3.1-dev builds. The local player disabled Like. A simulated Deck press requested Next 750 ms after Like.

- At `04e1f8d`, Next reached the extension after 29,451 ms. In a separate run, reloading after 3.4 seconds let both Like and Next act on the new page.
- At `caaafa1`, Next reached the extension after 4 ms and the track had changed at the first observation 1.3 seconds later. After a direct page Pause the player was still paused about 69 seconds later. Reload left the replacement page paused on its initial track without a rating. A separate test reloaded while Like was still pending and confirmed rejection on document change.
- Chromium and Windows Edge 159.0.4402.78 passed the paired control test including disabled ancestors and explicit child states. A temporary Firefox 159 extension with a test driver also passed playback, navigation, ratings, Repeat, Shuffle, mute and absolute volume on the modeled player. The bar carried `aria-disabled="true"`, the playback API and media agreed, and other controls explicitly indicated availability.
- All 400 Node tests, four Chromium integration tests, three Python packaging tests, static checks, Elgato validation and package checksum verification passed. These tests did not establish the reporter's DOM state or explain every delayed restart on the live site.

### December 23 browser compatibility

Isolated tests used local Music pages, temporary pairing credentials and the real loopback bridge. The signed-in site and existing Stream Deck profiles were untouched. Operating systems below describe test hosts. The plugin targets Windows.

- On Chromium 159.0.8154.6, a disabled player-bar ancestor retained the title while blocking controls. With 1.3.0 and simulated Stream Deck key events, Next started the same track. Two page pauses were undone within 650 ms. Reload during the active request also started playback. A pause after expiry held. The earlier 1.3.1-dev build issued no Play in this sequence. The reporter's page state remains unknown.
- With the updated development extension, Windows Edge 159.0.4402.72 and Linux Chromium 159.0.8154.6, Brave 1.101.68 and Opera 142.0.6098.63 passed the paired-control fixture. It covered Play/Pause, navigation, ratings, Repeat, Shuffle, mute and volume, inactive duplicates, an empty queue, a throwing mute getter and blocked navigation without startup.
- Linux Vivaldi 8.3.4191.64 paired. The standard automation driver stalled creating a tab. With a local browser debugging connection, the initial tab remained blank until the test explicitly navigated it again. Playback, navigation, ratings, Repeat, Shuffle, mute and volume then passed. Cold opening remains unconfirmed.
- Linux Playwright Firefox 159 loaded the temporary unsigned extension. A test-only background script exercised pairing, status, Play/Pause, Next, Previous, Like on/off, Repeat, Shuffle, mute, volume and unpairing. The extension reported its development version and ran without the storage permission. The popup loaded in an extension frame and offered selectable diagnostics when clipboard access was unavailable. Native toolbar opening, signed installation and persistence across browser restarts remain unverified.
- 385 Node tests, four Chromium fixtures and three Python packaging tests passed. Windows browser selection was tested with simulated process launch. This run did not exercise signed-in playback, physical hardware or installed browsers starting from a closed state.

**Store links in 1.4.0-dev.** In a mock Stream Deck host, clicking the store button sent the selected browser for Chrome, Edge, Brave, Opera and Vivaldi. Firefox retained the signed XPI instructions. A separate WSL harness passed the launcher's fixed URL to installed Windows Chrome and Edge with temporary headless profiles. Both returned the Music Deck Bridge store page title. Brave, Opera and Vivaldi executable selection used simulated processes. These checks did not install the extension or exercise a live Stream Deck inspector.

### December 23 Virtual Stream Deck and site Pause

Windows Stream Deck 8.0.0.24582 and the installed YouTube Music app in Chrome 159.0.8154.59 ran both components at 1.3.0 and then at `1.3.1-dev+g40e1115d2c1a.local20261222174854539`. Windows UI Automation clicked the virtual keys and observed the site controls and playback time.

- On 1.3.0, Previous from a paused track at zero began playback without changing tracks. After about two seconds, a direct site Pause changed the button to Play at 23 ms and back to Pause at 589 ms. The plugin logged `playback-unconfirmed`. Site-only playback and Previous followed by site Pause stayed paused. A subsequent Deck Pause also held. Reloading the site caused playback even 52 seconds after the last Deck input, so a pending retry alone does not explain all reloads.
- On 1.3.1-dev, the same direct Pause showed Play at 32 ms and remained paused at 0:02 more than ten seconds later. Play/Pause, Next, Previous, all three Repeat states and Like on/off worked. The original track was paused at 2:38 with both ratings off and Repeat off. The live queue was not shuffled. Page reloads can change the upcoming songs.
- A separate Windows Chromium 159.0.8154.6 profile used the packaged extension with the local player model and real Virtual Stream Deck input. All 12 key actions were exercised. Shuffle, ratings, Repeat, mute and volume returned to baseline. Open left playback paused. A disabled Next timed out with `player-not-ready`, `button=disabled`, 324 readiness waits, no input and zero startup attempts. Only Next showed the error, and successful Next cleared it. Reload during another blocked Next returned `delivery-uncertain` with no playback or navigation in the replacement document.
- The store components reconnected at 1.3.0 after restoring the original plugin, authentication and port settings. File comparisons matched all seven Stream Deck profiles. The reported widespread control failure and the cause of the reporter’s `player-not-ready` remain unconfirmed. Physical keys and dials were not exercised in this run.

All 377 Node tests, three Chromium fixtures, two Python packaging tests, static checks and official Elgato validation and packaging passed. The development checksums matched. All 57 extension and 118 plugin files matched the source or rebuilt bundle, comparing the normalized manifest as JSON.

## Automated and rendering checks

| Area | Coverage |
| --- | --- |
| Playback | Cold-tab inputs, delayed readiness, ignored startup/destination Play, one navigation click, bounded recovery, later Pause, supersession and receiver replacement |
| Connection | Pairing persistence/order, removed credentials, browser/per-tab polling, native-launch decisions, player selection and protocol blocking/recovery |
| Key/dial output | Settings, profile reappearance, rotation/press/touch, proportional artwork, artist placement, backdrops and scrolling; Qt 6.10.3 reference rendering |
| Popup | Real toolbar controls, captured routes, slider coalescing/closure, native catalogs and button bounds in all eight UI languages; separately labeled sample previews |
| Distribution | Real worker import graph, serialized MAIN entry point, package allowlists/notices, fixed development versions and source/checksum metadata |

### November 29 two-tab player selection

The maintainer reported that two Music tabs alternated in the displayed track after switching tabs once. With two equally ranked paused tabs, the previous registry selected each source in turn when its periodic snapshot arrived. The preceding Chrome cache could also change the saved record on each report.

At `a262173`, focused Music tabs win ties after installed-app and playback priority. The selected player stays in place across background reports, missing focus information and an older foreground observation. The regression passed for both the Stream Deck registry and Chrome cache. Chromium switched once between two open, paused tabs and observed at least two additional reports from each. The second tab remained selected and both persisted records showed its track. Closing it selected the first tab.

All 367 Node tests, three Chromium integration tests, two Python packaging tests and static checks passed. Build `1.3.0-dev+ga26217386493.local20261128161300836` passed SHA-256 and complete source comparison for 57 Chrome and 118 Stream Deck archive files, with the Elgato manifest compared as JSON. The official validator and packager passed.

On November 29, the maintainer confirmed normal operation after receiving the updated packages for the reported two-tab alternation. The report did not identify separate test cases or installed archive hashes.

### November 29 track selection, linked artwork and port review

Three focused regressions failed on the previous source. After the changes, the Chrome cache saved the remaining player's track and retained its richer metadata when a previously selected tab closed. Stream Deck retained the new linked fit and gap when the host returned older settings before and after the latest response. The same events still updated an unrelated icon option. An explicit Chrome port change issued one local write. Simulated read and write failures surfaced as storage errors and left the connection-recovery route unused.

Separate refactors moved candidate observation out of storage, assigned the fit and gap inputs to their own inspector editor, and unified listener retirement. Chromium verified the real SDPI controls and bundled plugin behavior against simulated hosts and players.

All 365 Node tests, three Chromium fixtures, two Python packaging tests and static checks passed. Development build `1.3.0-dev+g17b10ce2472c.local20261128154356711` passed SHA-256 and full archive comparisons for 56 Chrome and 118 Stream Deck files. The Elgato manifest was compared as JSON. The official Elgato validator and packager passed.

On November 29, the maintainer confirmed that the connection remained available after changing the port. The report covers connection continuity after the change.

The maintainer also confirmed the linked artwork check after changing the image fit and gap consecutively and checking the shared values on the other key. The fixture separately covers deliberately reordered settings responses.

### November 29 track retention and popup review

Five regression cases failed on the previous source and passed after the changes. They cover an initially unknown video ID on the original media source, closing during or after a mismatched player read, a delayed failure for a replaced Stream Deck key, and scrolling with hidden track text. The identity test also rejects a changed media source. In the paired Chromium fixture the bridge kept its previous record while the player and visible track disagreed. On tab closure it saved the visible track ID and title. The saved record had no playback time or Repeat state from the mismatched observation.

Separate refactor commits unified the content runtime's command receipt and result records and extracted the popup's player and command-route selection from DOM rendering. Existing coverage exercised duplicate request IDs, legacy queue fallback, the standalone popup and the eight popup locales.

Development build `1.3.0-dev+g65cf002d9fc7.local20261128151951445` passed 362 Node tests, three Chromium fixtures, two Python packaging tests, static checks, and the official Elgato validator and packager. Both archives and their build metadata passed SHA-256 verification. All 56 Chrome and 117 Stream Deck archive files matched source, with the Elgato manifest compared as JSON.

### November 29 playback and display review

The earlier Chrome source failed targeted checks for a transient disabled button, a Play result from a different track, and mismatched metadata and playback observations in both the standalone and paired paths. Product commit `38fe574` passed those checks and an added case where navigation supersedes the waiting input. The paired path retains the captured title when reading a closing tab fails. When both video IDs are known and disagree, the worker skips publishing the mixed observation.

Separate commits reorganized playback receipts and outcome observation, shared a tab executor between bridge and standalone paths, extracted legacy per-tab delivery, and separated dial frame calculation from SDK output. A before/after comparison covered 88 image, layout and feedback outputs across modes, artwork fits, text placement and missing artwork. The existing browser integration retained its three- and four-press cold-start cases.

Development build `1.3.0-dev+g85e86232b43c.local20261128150559049` passed 357 Node tests, three Chromium fixtures, two Python packaging tests, static checks and the official Elgato validator and packager. SHA-256 checks passed and all 55 Chrome and 117 Stream Deck archive files matched source, with the Elgato manifest compared as JSON. The changes were exercised using modeled playback and SDK output.

### November 28 final 1.3.0-dev validation

Build `1.3.0-dev+g94593e7fce13.local20261127211531654` passed 337 Node tests in serial and with the default parallel command, three Chromium fixtures, two Python packaging tests, static checks, four Qt rendering checks and the official Elgato packager. SHA-256 and payload checks matched the staged archives, covering 54 Chrome and 116 Stream Deck files.

On Windows build 26300, a disposable Chrome 158.0.8127.37 profile and the packaged plugin used a separate port. The actual toolbar popup controlled playback, rating, mute, Repeat and Shuffle against a local player model. A different, paused song replaced the previous record in both components with zero play inputs. Restarting Chrome and the plugin retained pairing, the custom port and one saved track. The restored popup showed the new saved track and settings, and a second Unpair cleared the remaining local record after an injected first removal failure.

On the existing Windows Stream Deck 7.6.1.23033 host, packaged plugin code and dial layout files were copied temporarily and verified by checksum. The live installed YouTube Music app confirmed Play/Pause, Repeat Off → All → One → Off, Shuffle Off → On → Off and artwork. The regular Chrome tab also confirmed Repeat, Shuffle and artwork. Closing either sample window left the track, cover, 31% volume and queue settings available after a plugin restart. The settled Stream Deck profile preview matched pixel-for-pixel across restart with no Music player open. The installed files, pairing, port settings and initial plugin track record were restored.

The regular site's bridge reported `playback-unconfirmed` in early attempts. The attempted comparison with the site's accessible playback button did not find an enabled matching button. A follow-up passed paired Play/Pause after artwork became ready and a six-second wait. That establishes the fully loaded path. The early failure's cause and timing threshold remain unverified.

#### Follow-up after the PC reboot

The Windows host's installed plugin bundle matched the final `94593e7` build. With no existing Music session, the same public sample was opened in a new regular Chrome window for each trial. Four tests sent Pause as soon as the first matching player snapshot arrived, 0.87–1.08 seconds after launch. Four comparison tests waited for artwork and six additional seconds. All eight acknowledged the command and reported the paused state within 241 ms of dispatch.

Half of the trials restarted the Stream Deck plugin before opening Chrome. The two immediate trials after restart sent Pause while artwork was still pending, and all four restart trials also confirmed a subsequent Play. The earlier `playback-unconfirmed` result did not recur in this sample. Its cause remains unknown. The 59 existing playback model tests also passed.

A focused comparison on the unchanged playback code reproduced the same error in four distinct cases: an ignored Pause while buffering, a media element that paused while the site API still reported Playing, a missing completion result, and a rejected MAIN-world call. The first two produced a `confirm` diagnostic with input and final player states; the result and injection cases returned the code without those fields. A disabled control produced a safe retry before dispatch, and a stable Playing-to-Paused transition succeeded. The earlier live bridge log contains only the reason code. It cannot distinguish these mechanisms or establish the buffering hypothesis.

#### Buffered playback recovery

At `95d9774`, 344 Node tests, three Chromium fixtures, two Python packaging tests and static checks passed. The MV3 integration fixture ignored the first explicit Pause during buffering and confirmed exactly one repeat Pause after the original track started. No toggle click was sent for that recovery. Unit checks covered an immediate Pause, same-track/API guards, later input cancelling the retry, explicit Play waiting for a Playing state, and diagnostics separating outcome retrieval from player observation. The clean development archives matched their recorded SHA-256 checksums. The original cause remains unconfirmed, and the updated build awaits a live-service check.

### Live YouTube Music checks for 1.3.0-dev

On November 28, Windows Chrome 158.0.8127.89 opened the public sample from the earlier playback comparisons in separate, unsigned-in profiles. A regular window redirected to the YouTube Music Premium page. Headless Chrome reached the Music page, but the test observed no current track, playback control, or media element during the 19-second observation window. Neither run produced a player state with which to exercise the bridge. These were site-access probes, separate from the earlier live playback observations with the existing profile.

At `d2443a3`, the packages passed SHA-256 verification. Thirteen targeted Node cases and the Chromium MV3 integration fixture passed, including Pause during modeled buffering and recording an unplayed selection in both components.

The maintainer confirmed that a song handed off from another device appeared as the last track. Separately, they reported that pressing Play / Pause twice from a closed browser left the song playing. They observed the issue when the second press arrived during either browser loading or music loading.

The `1a2dbad` and `7e70dc8` attempts passed their respective Chromium fixtures. The maintainer reported that the second press still failed in live use and requested that both attempts be reverted. Their implementation and fixture details are retained in Git history.

#### Sequential Play/Pause confirmation

On November 28, an unsigned-in Windows Chrome probe again reached the Premium page for the public sample without exposing a player. The original two-press failure could not be traced against the live player in that session.

At `48f0382`, Chromium with the real MV3 worker and bundled plugin sent a second toggle before Chrome connected and, separately, after the fixture received its first Play request while the song was still loading. In both cases the first input confirmed Playing, the second confirmed Paused, and Volume and Repeat took effect before playback confirmation. The worker and plugin logs shared both request IDs. The Node regressions cover the first input's recovery, predecessor failure, expiry and a changed track.

All 352 Node tests, three Chromium fixtures, two Python packaging tests and static checks passed. Build `1.3.0-dev+g48f0382967d8.local20261128111200580` passed SHA-256 and source comparisons for all 54 Chrome and 117 Stream Deck archive files, with the Elgato-normalized manifest compared as JSON. The official Elgato validator and packager passed. The [development diagnostics](../troubleshooting.md#development-playback-diagnostics--개발-빌드-재생-진단) can correlate the three player events with the plugin's request outcome in a signed-in Windows check.

On November 28, the maintainer initially reported normal operation after receiving the updated `1.3.0-dev` packages. Their follow-up established that two presses produced Play then Pause, while three or more rapid presses still failed.

#### Three or more presses during startup

The Windows plugin log recorded three bursts of three presses and one burst of four. The bridge delivered all the inputs. The first two returned `ok` in each burst. The third returned `playback-unconfirmed` about 10 seconds after the second succeeded, and the fourth in the four-press burst returned `command-superseded`. A separate third press sent about 3.4 seconds after the second succeeded returned `ok`. The logs establish delivery and result timing. They do not reveal why the live player failed to confirm the third input.

The baseline Node regression reproduces the failed third press by modeling a site button that ignores an immediate resume after Pause. At `2944ed7`, held toggles use the relevant explicit playback method when the ready player supports it. The result is observed before the next held input runs.

The Node model confirmed three, four and five presses. Chromium confirmed three presses queued before Chrome connected and four queued during the first Play request, with Volume and Repeat completing during both waits. All 353 Node tests, three Chromium fixtures, two Python packaging tests and static checks passed. Build `1.3.0-dev+g2944ed7aad61.local20261128112131175` passed official Elgato validation, SHA-256 and full archive comparisons. All 117 Stream Deck package files match the previous build.

On November 28, the maintainer confirmed normal operation after receiving the Chrome extension with the fix for three or more startup inputs. The report did not specify the exact press count, timing, or installed archive identity.

### Repeat and Shuffle after Chrome exits

Before `00698f6`, a Stream Deck queue command could not start Chrome and a request made with no current player was rejected. The command-service regression reproduced both paths and checked that a tab still present after a brief polling gap retains its track binding. An older extension can continue handling live inputs it supports.

Chromium 158.0.8127.18 exited before both key events. The test runner reopened the paired profile after the bridge's two-second launch delay. The extension opened the music tab and waited for the fixture's delayed track title and controls. Repeat changed from Off to All and Shuffle from Off to On once each. The bridge saved both observed values, and playback remained paused. The site DOM and physical key events were modeled. Native Chrome startup on Windows and the live service remain outside this check.

The development packages at `1.3.0-dev+g00698f685138.local20261127230132072` passed SHA-256 checks. The packaged extension modules and plugin bundle matched the verified files, and the official Stream Deck CLI validated the plugin.

### November 28 native YouTube Music controls

The installed `394b941` build played a public test track in Chrome 158.0.8127.37 and the registered YouTube Music app on Windows. The paired bridge classified the regular tab with `standalone: false` and the app with `standalone: true`. Bridge control cycled Repeat through all three modes and Shuffle off → on → off on each route. The bridge observed artwork ready in both. Account sign-in status was inconclusive.

The initial attempt read Repeat immediately after command completion, before the bridge had observed the new snapshot. The follow-up checked the observed values before moving to the next command and restored the test's initial Repeat and Shuffle settings. After pausing and closing the test app, the bridge had no active player and `last-track.json` retained the test track, artwork, 31% volume, Repeat Off and Shuffle Off. This checks an already played song's retention. The imported, never-played selection remains covered by the automated player model.

A separate Windows run paired the 1.2.0 packages on a custom port, then tested both upgrade orders with `394b941`. All 44 extension and 76 plugin files used for the 1.2.0 baseline matched fresh downloads from the [canonical release](releases.md#v120). Updating the plugin first retained the saved pairing and port and preserved paired Play/Pause. Updating the extension first used Chrome's extension manager Reload on the same profile, preserved paired Play/Pause and enabled Chrome-local Repeat and Shuffle alongside the 1.2.0 plugin. These upgrades used a local player model and a disposable profile and AppData directory. Physical profile migration and the Marketplace installer require separate verification.

### November 28 Windows refactor verification

The clean `1.3.0-dev+g394b941c5195.local20261127144842119` packages passed SHA-256 and full payload comparison against the checkout and installed Windows files (54 Chrome files and 115 Stream Deck files, with the plugin manifest compared as JSON). Windows build 26300 detected the Stream Deck Plus, and the installed Chrome 158.0.8127.37 process connected to the loopback listener of the plugin launched by Stream Deck 7.6.1.23033.

In a disposable Windows Chrome profile and plugin AppData directory, the same packages paired on a separate port. The toolbar popup played and paused the local player model, rated a song using its title and artist when the video ID was invalid, and observed mute, Repeat All and Shuffle On. Both components saved the last track with those settings and 37% volume. Restarting both isolated processes retained the pairing and port. The plugin's single track record matched its pre-restart bytes, and the popup displayed the saved song and controls with no Music tab open. An injected first Chrome storage deletion failure produced a retry message in the toolbar. A second Unpair removed the remaining record after the pairing had already been revoked.

Linux verification passed all 336 Node tests, three Chromium fixtures, two Python packaging tests and static checks. The changes have fixture coverage for late port responses, transient storage errors and complete dial output on retry. In a fresh Windows Chrome profile, the public YouTube Music watch URL redirected to `www.youtube.com/musicpremium` before playback. Signed-in Music playback, physical key/dial output and input, and PC restart were outside the measured outcomes.

### November 27 Windows and YouTube Music

The clean `1.3.0-dev+ge63327252fe8.local20261126200306409` build passed 315 Node tests, three Chromium fixtures, two Python packaging tests, static checks and Qt 6.10.2 key and dial pixel comparisons. Both local archives matched their staged files and recorded checksums.

On Windows build 26300, Stream Deck 7.6.1.23033 recognized a connected Stream Deck + and the real property inspector showed a connected Music player. The installed plugin bundle matched the development installer by SHA-256. The paired unpacked extension matched all 47 runtime files in the Chrome ZIP and ran in Chrome 158.0.8127.36.

A public test track played in a regular YouTube Music tab and delivered its artwork to the plugin. The actual Chrome toolbar popup cycled Repeat from Off to All to One to Off and switched Shuffle on and off. The live player snapshots confirmed each change. A separate launch through the registered YouTube Music app ID opened and played the same track. The paired bridge confirmed the same Repeat and Shuffle changes and reported `standalone: false` for that launch. The [follow-up](#november-27-windows-installed-app-priority) covers app classification and selection priority. YouTube Music sign-in state requires separate verification.

Windows retained the test track and artwork in the single `last-track.json` record under the existing pairing after the test windows closed. Six linked-artwork key settings were present in the Windows profiles.

After the maintainer authorized restarting both applications, Chrome exited through its menu and reached zero Chrome processes before relaunching with session restoration. Stream Deck then exited through its tray confirmation and relaunched with a new bridge process. The pairing and last-track file hashes matched across the Stream Deck restart. Chrome re-established its loopback connection and the bridge reported protocol compatibility with the existing pair. With no live YouTube Music player, the actual Stream Deck + software preview showed the saved cover across six linked keys and displayed the cover and title on the Current Track Dial.

A follow-up run kept Windows Chrome at zero processes while Stream Deck and the bridge exited and restarted. The pairing and last-track file hashes still matched. The offline preview regions for the six linked keys and Current Track Dial were pixel-identical to the preceding no-player capture. Chrome then reopened and reconnected using the existing pair. Physical display and input behavior and PC reboot require separate observations.

### November 27 Windows mixed-version upgrade

The tests verified and unpacked the canonical [1.2.0 GitHub releases](releases.md#v120) and the `1.3.0-dev` build at `a512a7f`. Windows Chrome 158.0.8127.37 and Node 24.22.1 ran the two extension and plugin packages in a disposable Chrome profile and AppData directory with a custom loopback port. The fresh browser profile's public YouTube Music playback URL redirected to the Music Premium page. The playback checks used the repository's local player model.

The original test PIN paired both 1.2.0 components. Upgrading the plugin alone preserved protocol 1, the Chrome extension's saved port and credentials, and the plugin's auth and port configuration bytes. The real Chrome toolbar popup continued to send Play/Pause through the bridge. The test then returned the plugin to 1.2.0, replaced the unpacked extension at the same path, and selected Reload in Chrome's extension manager. The new worker retained the extension identity, pairing, port and bridge Play/Pause control. Repeat cycled Off → All → One → Off and Shuffle switched Off → On → Off through the Chrome-local route. Separate testing is needed for physical Stream Deck profile migration and the Marketplace-processed installer.

### November 27 Windows installed-app priority

Windows Chrome 158.0.8127.37 retrieved the live YouTube Music manifest with `display: minimal-ui`. A regular tab reported `display-mode: browser`. The earlier reader omitted `minimal-ui`. The regression test reproduced the false app classification before the fix and passed with app windows classified correctly and regular and fullscreen tabs retaining normal priority.

The Windows unpacked extension was updated in place and reloaded through Chrome's extension manager. All 47 runtime files matched `1.3.0-dev+ga512a7f992b9.local20261126211820291`. The existing pairing was preserved. A regular tab and the installed YouTube Music app played different tracks. The paired bridge selected the paused app while the regular tab kept playing and selected the regular tab after the test app closed. The local build passed 316 Node tests, three Chromium fixtures, two Python packaging tests and static checks.

### November 27 1.3.0-dev measured gaps and popup layout

An additional Qt 6.10.2 comparison used four 144-pixel tiles separated by a 36-pixel band on each axis. At 25% horizontal and vertical spacing, the four rendered tiles excluded the band and matched their source colors. The inspector fixture submitted independent horizontal and vertical percentages and kept the selected group's fit synchronized without echoing programmatic changes. The popup fixture verified the first and last control edges across all three rows.

### November 27 revised 1.3.0-dev artwork and queue controls

Node fixtures verified single-record retention by default, group-wide fit updates, four overlay positions and popup fallback on an older bridge. The Chromium fixture exercised Repeat and Shuffle from a Stream Deck action and from both paired and standalone toolbar popup routes. A modeled legacy shuffle reordered the queue without a persistent toggle. The real SDPI controls moved connection and port settings to the top while disconnected and restored their position after reconnecting without an active player. Qt compared 27 standalone key variants and four sparse crops under the two group fit modes. All 20 overlay images have transparent corners, and the Repeat off/all images differ only at the central marker.

### November 27 1.3.0-dev Repeat, linked artwork and retention

The full suite verified additive Repeat capability gating, mixed-version playback compatibility, dial scrolling across track IDs, group geometry and title/volume suppression in artwork-only mode. The SDK fixture booted the bundled plugin with a saved aligned title and cover on both plain and simulated opaque manifest paths. New pairing cleared the preceding saved track. Qt compared 27 standalone key variants, three sparse linked crops and 24 dial artwork outputs. The Chromium fixtures used real extension and inspector code with local inputs, including eight locale catalogs. An earlier local run also reproduced the intermittent startup-autoplay assertion previously documented below. The final full run passed that case.

### November 14 post-release popup opening fix

Source review confirmed that popup controls required a selected player and exposed no operation to open a missing Music tab. The empty player view now provides a localized Open YouTube Music button. A popup-only message calls the local service's coalesced Open operation, which uses the existing fixed-URL browser path, prefers the selected player, reuses/focuses existing tabs and sends no playback input. It needs no pairing token or extra server/permission. Error feedback permits an explicit retry and cannot replace newer control feedback.

The full 296-test Node run, static checks and both Python packaging cases passed. A subsequent request-revision guard and its late-error case passed all 33 popup tests. Browser-launch fixtures cover fixed-URL creation, concurrent requests, reuse of a loading tab and failure/retry; local-player fixtures cover selected-PWA preference; sender tests reject content-script Open requests. All three Chromium 156.0.8078.4 fixtures passed on the final implementation. The eight-language toolbar fixture additionally clicked Open with no Music tab in a fresh profile, observed one active Music tab, and verified a subsequent Open reused it. Its Music page was intercepted with a minimal fixture, not signed-in YouTube Music. Existing paired/standalone control and reconnection integration also passed.

The fix was initially prepared as an unsubmitted source revision and local review ZIP. It was then attached to the existing 1.2.0 release as **r1** at the maintainer's request. Exact-source [CI 43462436276](https://github.com/minjungw00/music-deck-bridge/actions/runs/43462436276) passed all **297 Node tests** on both Windows and Ubuntu, two Python cases, checks/audit/official packaging and all three Ubuntu browser fixtures. Source revision tag `v1.2.0-r1` identifies `8933d1cca5fb`; application version remains 1.2.0. [Release verification](releases.md#temporary-r1-chrome-revision-superseded) records that temporary r1 distribution and its six verified downloads. No new real-site, physical Stream Deck, PWA or Windows operation is claimed.

The maintainer subsequently authorized replacing the canonical 1.2.0 files/tag before store publication. Corrected source `86e66c2d36b9` passed [CI 43464167437](https://github.com/minjungw00/music-deck-bridge/actions/runs/43464167437) with 297 Node tests and both Python cases on each OS, checks/audit/official packaging and all three Ubuntu browser fixtures. The corrected public Chrome ZIP, reused plugin and checksum inventory plus the automatic source archive were verified. This publication change adds no new real-site or hardware observation; earlier local fixture outcomes retain their original scope.

### November 14 stable release checks

The authorized 1.2.0 promotion changed version labels/documentation while retaining the reviewed executable behavior. [Exact-source Windows/Ubuntu CI 43454249656](https://github.com/minjungw00/music-deck-bridge/actions/runs/43454249656) passed all 288 Node tests on each OS, both Python packaging cases, checks, zero reported audit vulnerabilities and official validation/packaging; Ubuntu passed three browser fixtures. Local static/audit/Python checks and all three Chromium 156.0.8078.4 fixtures also passed, including paired/token-free controls and synchronization after restarting the plugin. Modeled Pause timings were 35/33 ms, not hardware measurements. [Release verification](releases.md#v120) records source, archive/public-byte comparisons and publication separately.

The first local full stable-source Node run passed 286/288. The Play and Toggle ignored-startup-recovery cases expected success within an 1800 ms wall-clock budget but failed after approximately 969/243 ms of monotonic test duration. A subsequent separate 150-sample clock monitor observed wall-clock advances of 1104 ms and 1862 ms during 80.18 ms and 80.26 ms of monotonic time (approximately +1023.82/+1781.74 ms drift). These were measured in the local environment, not during the failed tests; they support a clock/deadline interpretation without proving the earlier failures' cause.

Controlled temporary-copy comparisons instrumented the same four startup-recovery cases and retry-autoplay-blocking case. All five passed with the normal wall clock, and all five passed with a process-local epoch clock backed by monotonic elapsed time. Production clocks, playback code and committed tests were not changed. No new passing local full stable-source Node run or playback-engine fix is claimed. The earlier refactor run's distinct failed-case observation remains in its original scope below. Release notes disclose both the CI passes and local limitations.

### November 14 code review and refactor

Review covered plugin composition/domain models, session persistence and revocation, HTTP origin/authentication gates, command delivery and port lifecycle, artwork/cache and SDK output; extension worker routing, MAIN controls, content lifecycle/metadata, popup and inspector; build/version/packaging code and regression fixtures. The implemented changes address duplicated artwork admission and state ownership rather than a newly reproduced playback failure.

- `artwork-policy.js` now supplies the same HTTPS image-host/credential/port validation to metadata, standalone selection, popup display and plugin downloads. Extraction previously checked only scheme/host; downstream restrictions now apply there too. Redirect/raster/size limits remain in the plugin adapter.
- Per-key feedback owns command/snapshot joining, cancellation and expiry; the controller delivers inputs and the renderer consumes frames. Device captions are separate from drawing.
- Popup volume editing/coalescing owns its captured player/track/route and closure cleanup. Added regressions cover dropping queued edits on close and preserving the original route through bridge recovery without replay. Fixtures, packaging checks and preview generation follow actual popup script references.

Static checks, the final 288-test Node run, both Python packaging tests and all three Chromium fixtures passed. The browser checks used Chromium 156.0.8078.4 against a local HTTPS player model, real MV3 toolbar targets, real bundled SDPI components (64 locale/action/settings combinations) and eight native extension catalog profiles. Generated English/Korean previews were separately exercised with labeled sample replies and a sample cover in a temporary directory. No store asset or existing preview was replaced.

The first full Node run passed 287/288 tests: `an autoplay block on a startup retry stops recovery without a toggle fallback` returned `playback-unconfirmed` after approximately 243 ms instead of `autoplay-blocked`. The playback function, test and player harness are unchanged by this revision. The same isolated test passed on the pre-refactor `a81d0c2` source and current source (approximately 1.13 s each); the subsequent full run passed 288/288. This comparison does not establish the cause or a playback fix; the initial intermittent outcome remains unresolved.

Version/protocol, action identities, permissions and credential paths remain fixed. These are implementation and fixture results; actual YouTube Music, physical Stream Deck and Windows operation were not independently observed for this refactor.

### November 13 popup overflow and playback report

In a Chromium rendering check with the real popup HTML/JS and labeled sample replies, expanding connection settings at 320×600 CSS px left the final version text at the viewport bottom (English 0px, Korean −0.06px). The body's 600px height cap excluded its bottom padding from the overflowing content. Moving the scroll/height constraint to the root preserved the body's padding: the same comparison measured 27px and 26.94px below the final text, with no horizontal overflow. Collapsed settings retained their existing height. These are local rendering measurements, not Windows toolbar observations.

The maintainer reported `playback-unconfirmed` after connecting an extension while YouTube Music was already open. The site's own Play button also failed; selecting another track restored control. This supports an unavailable/stalled site-player state rather than establishing an extension-only delivery failure. The underlying cause was not independently reproduced. No playback-engine fix, automatic reload/track change or independently observed real-site retest is claimed for this report.

The subsequent selected-button feedback revision passed 257 Node tests, two Python packaging tests, static checks and the existing Chromium MV3 integration. A temporary measurement added to that integration observed 27.06px/26.63px below the version text in the actual toolbar popup with settings expanded/collapsed, without horizontal overflow. English/Korean sample renders separately held each of the six control replies: only that control had opacity 0.4; the other five remained 1.0. Command interlocks and Pause during navigation remain intact. Unchanged status polls no longer reassign rating/mute image sources; a VM regression checks unchanged polls and actual rating/mute transitions. The real-site/hardware limits above still apply.

The later popup-frame comparison used the real toolbar popup with labeled sample replies in Chromium 156 at device scale 1, 1.25 and 1.5. With overflow, the preceding document expanded to 350–351 CSS px while its body stayed 320px wide. An explicit root width/background, automatic body width, removal of the redundant root height cap and a 6px dark scrollbar reduced that viewport to 326px (320px without overflow). Body side padding remained 17px. Removing the final paragraph's 10px margin yielded 16.63–17.35px below its line box across the native runs; English/Korean 320×600 sample renders measured 17px/16.94px with settings expanded. No horizontal overflow was measured, and existing selected-button feedback checks and MV3 integration passed.

The maintainer's white outer frame was not reproduced; these captures cover extension WebContents, not the entire OS/browser bubble. The root is now explicitly opaque dark instead of transparent. Chromium separately constructs the [popup bubble and its border](https://github.com/chromium/chromium/blob/main/chrome/browser/ui/views/extensions/extension_popup.cc); no Chrome/OS settings or browser frame were changed. This evidence establishes the document sizing correction, not complete removal of the reported white border on Windows.

### November 13 Stream Deck volume keys

The Mute key follow-up passed eight targeted SDK/render/manifest tests and static checks. The SDK fixtures, with plain and opaque mock manifests, observed the key matching the Volume Dial through unmuted → muted → unmuted state reports; a key press alone did not change the icon. Its initial manifest image is also the volume icon. These checks observe SDK output, not physical-device rendering.

The Volume Up / Down key revision passed 263 Node tests, two Python packaging tests and static checks. The SDK fixtures registered both new keypad actions with plain and opaque mock manifests and received ±3 `volume_delta` commands through the existing channel. HTTP fixtures confirmed immediate preview takes precedence over delayed saved settings for both directions and the existing dial. Additional fixtures cover independent/default/bounded steps, English/Korean per-press guidance and settings persistence. Eight new generated PNGs were visually inspected and passed palette/geometry/resource checks; all 60 previously generated files remained byte-identical. Actual Windows key operation remains unobserved.

The subsequent numeric-feedback revision passed 272 Node tests, two Python packaging tests and static checks. SDK fixtures with plain/opaque mock manifests confirmed numbers only after both successful browser ACK and fresh state, including unchanged 0/100 boundaries, optional percent signs, disabling feedback and timed restoration without another sync. Fake-clock fixtures additionally cover repeated inputs, out-of-order results, missing/failed replies, player changes, disappearance/reappearance and live per-key settings changes. Inspector fixtures cover English/Korean labels, defaults (numbers on, percent sign off), conditional option visibility and preservation alongside volume-step saves.

Qt 6.10.3 with locally registered Windows Arial fonts rendered all 101 values in both formats at 72px/144px: 404 outputs stayed centered inside the disc and preserved the original background pixels outside the text region. Sample 0/37/100 renderings were visually inspected; these are generated key images, not device captures. The generator reproduces all 69 assets; its 68 preceding outputs remain byte-identical. Physical key rendering, actual host settings persistence and signed-in YouTube Music operation were not independently observed for this revision.

The duration follow-up passed 276 Node tests, two Python packaging tests and static checks. Fake-clock cases cover 0/0.1/1.5/3 seconds, the two-second default for absent/invalid settings, independent keys, live interval changes and renewed inputs. Zero suppresses numbers while leaving volume commands active. SDK fixtures with plain/opaque mock manifests exercised 0.5/1-second restoration and zero duration. Inspector cases verify English/Korean units, immediate preview, delayed-save protection for both sliders and preservation of other settings. These establish fixture behavior, not physical-key timing or real host persistence.

### November 13 inspector initial localization

The maintainer reported English toggle descriptions on a fresh Korean installation until the controls were operated. A controlled Chromium run with the real bundled sdpi-components 4.0.1 reproduced this: `showTitle` had a Korean label attribute but still rendered “Show song name”; clicking it rendered “곡 이름 표시”. The bundled localized-label change comparator treats unequal labels as unchanged, so translating an already rendered label does not schedule a render. Earlier DOM-model tests checked attributes and did not establish the displayed Shadow DOM text.

The localizer now requests a component render after setting each translated item/checkbox label. The vendored bundle and checkbox values/defaults are not modified. The new real-component test passes 16 English/Korean × empty/saved settings × action combinations and verifies all eight checkboxes, item captions, preserved values and no settings writes on opening. Fifteen existing inspector Node cases, static checks and both browser integration fixtures passed. The browser suite now includes this regression alongside the existing MV3 fixture. Stream Deck is represented by a local WebSocket host; actual Windows host behavior remains unobserved for this revision.

A subsequent dropdown comparison reproduced English cached options despite Korean source option text (`artistPosition`, fresh Korean case). Refreshing the SDPI option data after localization passed the same 16-case browser matrix, comparing every rendered option and retaining saved/default selections without settings writes. Existing inspector Node cases also passed after adding their previously unused select node to the DOM model. This confirms the local component fix, not a physical-host result.

### November 13 eight-language UI

Following the maintainer's narrowed scope, UI coverage matches the eight languages in the [Stream Deck SDK language list](https://docs.elgato.com/streamdeck/sdk/guides/i18n/): `en`, `ko`, `zh_CN`, `zh_TW`, `ja`, `es`, `fr`, `de`. Brazilian Portuguese is excluded. Inspector strings/options, native action descriptions, device captions and Chrome catalogs are included. Support-language and legal-notice commitments, submitted store descriptions and translated installation guides are outside this change.

The revision passed 285 Node tests, two Python packaging tests and the browser fixtures. Catalog checks cover all keys, host locale aliases, unsupported-language fallback, native action/dial descriptions and packaged bytes. The real SDPI test passed 64 locale/action/settings combinations, including rendered dropdown options and unchanged selections without settings writes. A German background caption extended beyond the inspector viewport; inherited label wrapping corrected it and the 64-case edge check passed. Eight fresh Chromium profiles selected the native extension catalogs and opened actual toolbar popups; translated labels/ARIA text matched and text buttons had no clipping or horizontal overflow. The Spanish unlink label was shortened after that layout check. The existing MV3 fixture also passed.

Chrome's reported UI language stayed `en-US` in these automated profiles while `chrome.i18n.getMessage` correctly selected each requested catalog; the popup now takes its document language from the catalog itself. These are local Chromium/mock-host observations and authored translations. Native-speaker review, actual Windows Stream Deck language selection/device rendering and signed-in Music operation remain unobserved for this revision. UI language coverage does not establish support or legal-language coverage.

### November 13 popup refresh

The preceding popup queried status only at startup and on a Status click. The new periodic-refresh regression fails against that source because no automatic request occurs. Six added Node fixtures cover track/artwork changes, player disappearance, connection loss/recovery, non-overlapping reads, pending pair/unpair/port changes, stale replies, retained action feedback, hidden documents and popup cleanup. The updated MV3 test opens the actual toolbar popup through `chrome.action.openPopup()` and reads its CDP target while the local player metadata changes; it does not substitute an extension tab for the popup's runtime sender.

The Stream Deck inspector groups the extension installation button with PIN generation under Connection, with the generated PIN below its button. Chromium rendering with a temporary Windows Korean font confirmed the empty PIN is hidden and generated digits sit below the PIN button without clipping at 340/400 CSS px in English and Korean. This is a browser rendering check, not Stream Deck host validation. The fixed development target, protocol, pairing identity and image-download behavior are unchanged. Image failures remain separate from successful playback connectivity.

### November 13 popup controls

The maintainer explicitly retargeted the unreleased development work from 1.1.4-dev to 1.2.0-dev. New popup endpoints retain origin/token/protocol checks and bind commands/cache reads to the displayed selected player and track. Tests cover stale identity rejection, unavailable rating controls, invalid commands, cache revision matching, ACK-dependent results, credential-write ordering, non-blocking status/unpair during execution, duplicate-click suppression, Pause/mute/volume during navigation, volume bounds, tab-closure and pre-dispatch track checks, stale artwork replies, raster-only image handling and legacy capability fallback.

The real MV3 toolbar-popup fixture passed ten control actions and checked site state and subsequent popup state without optimistic state updates. English/Korean 320px sample-data renders verified raster image decoding, matching header/hint fonts, guidance beneath the corresponding PIN/port headers, no horizontal clipping, visible playback icons, volume/mute controls and reset after unpair. Ten popup PNGs match the existing Stream Deck assets byte-for-byte; packaging tests retain those exact bytes. The sample preview fixture was updated separately; its simulated button responses do not establish real-environment operation. New network behavior is limited to authenticated loopback requests; the popup reuses the plugin cache without new Chrome permissions or CDN access. Published packages/tags and prior development folders were preserved.

### November 13 standalone player and volume slider

The later revision keeps 1.2.0-dev and adds the explicitly authorized server-free local path. The actual toolbar test stopped the plugin process and removed the extension token, exercised local playback, absolute volume, mute and rating, and confirmed no bridge command ACKs were added. Restoring the valid saved pair and restarting the plugin returned the popup to the bridge route and synchronized playing=true, volume=37, muted=true and rating=LIKE through the existing content-state path. A separate protocol-mismatch fixture confirmed local input can execute under a temporary selected-tab lease while bridge inputs remain blocked. These are fixture results, not a universal no-regression or real-site claim.

Additional Node coverage checks standalone PWA preference, actual state reads, strict player/track revalidation, token-free selection, scoped execution leases, invalid volume/command/image rejection, absolute volume zero/endpoints, slider edit protection/coalescing, failed-input restoration and route changes without automatic replay. Strict popup inputs now await their own browser ACK even before the first channel poll; they cannot fall into the legacy queue during startup. That deterministic service test replaces the earlier HTTP fixture's timing delay.

English/Korean 320px sample renders confirmed six equal 44px circular media controls, hidden rating captions with accessible names, no horizontal overflow, a 0–100 slider, plugin guidance above PIN and Stream Deck-specific headers. CSS crops the original PNGs to their shared disc geometry; source pixels/files remain unchanged. Sample standalone artwork loaded from an intercepted approved-host URL with no Referer. The privacy record distinguishes standalone browser image requests from the connected plugin cache. No additional server, Chrome permissions, release promotion or store submission was added.

### October 29 pre-release review

Clean source `131b5ef3ebe23c9c34452e91cd82d0de2c3168be` passed a fresh `npm ci --ignore-scripts`, `npm run check`, all 218 Node tests, two Python packaging tests, Chromium integration and a separate `npm audit` (zero reported vulnerabilities). The stalled/no-seek Previous fixture observed later Pause in 34/34 ms; these are model timings. After recording this review, all 362 local links/images in 34 Markdown files resolved. The exact-source Windows/Ubuntu CI jobs and their non-expired source-named artifacts were also confirmed through read-only API calls.

Code review covered bounded Play recovery/cancellation, one-shot navigation, receipt/result delivery, diagnostic filtering, artwork geometry and the dependency override. No additional code change was identified. The scoped Zod override remains outside utils' declared major range, with the compatibility evidence and limits below; Chrome permissions/host permissions and its minimum version are unchanged from v1.1.2.

The new local build in the [inventory](#development-artifact-inventory) passed official CLI validation/packaging. SHA-256 checks, clean-source metadata, all 25 Chrome and 60 plugin payload files, versions and current legal notices matched source; the CLI-normalized plugin manifest was compared as JSON. The plugin runtime is byte-identical to the supplied refactor build. The initial restricted-environment build could not spawn Git; the permitted rerun succeeded without changing source. No development-version promotion, tag, release publication or store submission was performed. Final stable/tagged packages, actual Windows hardware/site coverage and identified Maker Console DRM coverage remain separate release steps.

### Limits of local evidence

Chromium uses temporary profiles and local HTTPS fixtures. Qt uses a reference renderer; popup renders use sample data. These do not establish signed-in Music internals, physical-device output, Windows native startup or Maker Console DRM. Loopback-listener permission was needed for integration runs; temporary Chromium/ALSA directories and Windows fonts were used without installing system packages or redistributing fonts.

## 1.1.3 dependency review

Checked October 29 on Linux with Node.js 24.19.0 and npm 11.17.0. During this dependency review the target was `1.1.3-dev` (Chrome numeric 1.1.3, plugin 1.1.3.0, protocol 1); the subsequently authorized [1.1.3 release](releases.md#v113) retains these dependencies.

| Dependency | Adopted change | Evidence and constraint |
| --- | --- | --- |
| Elgato SDK / CLI | 3.0.2 → 3.0.3 / 1.10.2 → 1.10.3; schemas 0.5.3 | [Upstream change](https://github.com/elgatosf/streamdeck/commit/6a57d80bae1a77313481d52d1447c82037297e74) adds Node 26 support; this project retains Node 24 |
| utils → Zod | Scoped `@elgato/utils@0.6.1` override selects 4.6.7 | Outside utils' declared `^3.25.24`; SDK/CLI patches alone leave [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). utils already uses `zod/v4-mini`; [subpath policy](https://zod.dev/v4/versioning) and local schema tests support compatibility |
| CLI → ajv → fast-uri | Lockfile 3.1.8 → 3.1.9 within `^3.0.1` | Addresses [scheme decoding](https://github.com/advisories/GHSA-w74x-v6f9-j3xg), [path normalization](https://github.com/advisories/GHSA-xhq7-xmqj-769h), [host canonicalization](https://github.com/advisories/GHSA-wjr9-j795-jxcr) and [suffix scheme injection](https://github.com/advisories/GHSA-333x-w4r6-6crp); no extra override |

The [4.6.6 → 4.6.7 comparison](https://github.com/colinhacks/zod/compare/v4.6.6...v4.6.7) contains version metadata changes only. At review, registry metadata still identified utils 0.6.1; reassess the override when upstream declares a patched range.

Controlled comparison: the three-element bounded-array fixture fails with Zod 3.25.76 (element errors precede the size error) and passes with 4.6.7 (size error only). Valid/malformed nested Elgato options are handled on both versions. No exhaustion attack or proof of a reachable vulnerable input path was established. Locked installation, audit with zero reported advisories, 156 Node tests, two Python tests and Chromium passed at that revision; those audit/compatibility results are dated evidence, not a standing security guarantee or DRM validation.

The November 7 [post-release CI run](https://github.com/minjungw00/music-deck-bridge/actions/runs/42381040754) at `ae5ed0b8bcff9ce310fb47b613ef69f2f7b94890` used SDK 3.0.4, CLI 1.10.4 and ws 8.22.1. Both platforms passed 220 Node tests, two Python packaging tests, code checks, packaging and audit, which reported zero vulnerabilities. Ubuntu also passed Chromium MV3. The tests added in [PR #8](https://github.com/minjungw00/music-deck-bridge/pull/8) exercise bounded arrays and JSON-RPC validation through the SDK's installed utils and Zod module.

## 1.1.3 artwork and transport fixes

### Artwork geometry

`091ebb5` preserves non-square Current Track key artwork through explicit centered aspect-ratio geometry and black margins, including text-backdrop variants. Existing dial geometry remains proportional. A controlled landscape comparison fails on the preceding helper and passes on the correction; Qt checks 27 generated combinations of square/landscape/portrait, PNG/JPEG/WebP and no/one-/two-line backdrop. These are fixtures, not screenshots or new physical-key confirmation.

<a id="follow-up-pending-previous-and-later-controls"></a>

### Dispatch, confirmation and later controls

`ce17e95` initially confirmed navigation and destination playback (164 Node tests plus packaging/Chromium). The maintainer still reported delayed Previous/Pause/Next and intermittent non-playing destinations. Inspection identified serial barriers in plugin delivery and worker polling while a final result could take ten seconds.

`7e0f61b` separates ordered dispatch from independent outcome verification, negotiates at most eight in-flight requests and cancels superseded checks. It also recovers same-item playback without inventing navigation evidence and observes state rather than awaiting a potentially unsettled site promise. Four playback and two command-service regressions fail on preceding `27dcf2c`; the corrected revision passes 176 Node tests, packaging and Chromium. Modeled Pause delays of 34/33 ms are local fixture measurements, not Windows/device latency. Later site failures below show these checks did not resolve every startup condition. [Architecture](../architecture.md#command-dispatch-and-confirmation) defines the current policy.

<a id="cold-start-readiness-follow-up"></a>

### Startup player error diagnosis

The following October 29 investigation records failed candidates as well as successful models. Private Music readiness conditions were not independently observed: anonymous Chromium returned unsupported-browser/Premium pages, not the signed-in player.

| Revision / observation | Local result and maintainer evidence |
| --- | --- |
| `f909efc`, usable-control bootstrap | 181 Node tests plus packaging/Chromium passed. Maintainer then reported site “An error occurred” and `player-error` on first Play/Current Track; manual site Play worked |
| `58f33e4`, bounded failure diagnostics | 185 tests plus packaging/Chromium passed. Instrumentation preserved behavior; a modeled TypeError verified diagnostic transport, not the actual site cause |
| Real site-event code 2 | State -1, API ready, media 0, no track at failure. [IFrame reference](https://developers.google.com/youtube/iframe_api_reference#Events) defines invalid parameters, but the actual Music argument and pre-click state were unknown |
| `b6859e1`, empty-player guard / input-time snapshot | 193 tests plus packaging/Chromium passed. Next real log showed track identity present before/after the ineffective click, still UNSTARTED with media 0: the guard did not address that case |
| `fd2d4d9`, explicit API startup | 198 tests plus packaging/Chromium passed; modeled Play/Toggle checks failed before the change. Manual Console `playVideo()` worked, but the maintainer still reported automatic failure |
| `40906db`, action/API/activation diagnostics | 198 tests and Chromium passed; automatic fixture calls had both activation flags false. Read-only site comparison found no bar API and a usable movie-player API, ruling out that object-selection difference in the checked state |
| Controlled activation comparison | Real local PCM playback rejected without CDP gesture and played with it. Music still played from Console with user-action evaluation disabled; a second Stream Deck input also played without site/Console interaction. Thus neither the local policy experiment nor initial Console success established the Music cause |
| `7145a38`, bounded startup recovery | Four new initial-input checks fail on isolated preceding `70f661e`; corrected source passes 211 tests, packaging and Chromium. Maintainer reports new-window playback now appears normal |

The code 2 snapshot was post-click; a site error could have cleared a prior selection. Input-time diagnostics were added to avoid that inference. The Console comparison controlled [Treat code evaluation as user action](https://developer.chrome.com/docs/devtools/settings/preferences#console); it still did not measure the earliest successful automatic retry time.

Current recovery retains Play intent only while the same ready API, valid track ID and queue position remain UNSTARTED without ready media. At most four explicit Play requests occur, with one-, two- and three-second retry gaps inside the original deadline. Progress, selection/API changes, disabled controls, errors or later playback intent cancel recovery. This is measured implementation behavior; it is not a diagnosis of the site's internal readiness rule.

### Navigation destination playback

After startup recovery, the maintainer reported intermittent Previous movement to another song without playback. Its real log showed UNSTARTED state, ready API, media 0, track present, `inputAction: play-api`, `inputApi: movie-player`, no error and `startupAttempts: 0`. Inspection found that outcome confirmation sent one Play but did not arm the bounded recovery used during preparation.

`4e525a0` applies that recovery to the first eligible destination after observed navigation/restart. Three destination checks fail before the change. Six focused checks cover Previous/Next, retry-time autoplay blocking, later Pause, no rearming after track changes and ambiguous same-item transitions. Full validation passed 217 Node tests, two Python tests and Chromium: navigation clicked once, ignored destination Play recovered, and later Pause remained paused beyond the retry interval. The maintainer subsequently confirmed operation and requested refactoring. Accept that reported scope without requesting repetition solely for omitted environment/package metadata; independent Windows observation was not established.

### Playback refactor

`c6b776a` moves playback into `background/player-playback.js`, with an unchanged-function source comparison, seven targeted checks and two packaging tests. `cbd1792` separates player observation, bounded diagnostics, event lifecycle, recovery state, ordered dispatch and independent playback/navigation confirmation. Helpers remain inside the serialized MAIN function; no extra injection stage or page-global helper is needed.

The refactor preserves sequence/results state, deadlines, polling, retry bounds, cancellation, evidence checks, filtering and cleanup. All 217 Node tests, two Python tests and Chromium passed. A prior focused run had one transient failure in a 500 ms cued-track case; it passed in isolation and the final full run, and its cause was not established. Its assertion gained diagnostic text without widening the deadline. Automated refactor checks are separate from accepted pre-refactor maintainer confirmation.

### Previous at the beginning of a restored selection

After the refactor, the maintainer reported a first Previous input with no visible effect. The real record shows healthy ongoing playback before/after: state 1, media 4, track/API ready, `inputAction: navigate-button`, no code/exception, `startupAttempts: 0`. No navigation/restart was observed; this differs from the earlier UNSTARTED playback failure.

The maintainer confirmed the browser button behaves similarly and, after more than five seconds, restarts the **same song** rather than changing its title. A restored-selection boundary/current-song restart is supported; actual queue/history contents, loop mode and input-time position were not captured. The [IFrame Previous contract](https://developers.google.com/youtube/iframe_api_reference#Playing_a_video_in_a_playlist) is context, not proof of Music's private behavior. A same-item restart at zero without a seek event can remain unconfirmed while music plays.

`7318a3a` adds a one-item/zero-position fixture followed by a six-second restart; all three targeted first-item/same-track tests pass. One click per input and no redundant Play are observed in the model. Runtime behavior is unchanged; no complete-suite or replacement-package result is claimed for this later review. The guide distinguishes an unconfirmed outcome from stopped playback or a proven dropped input.

### Development artifact inventory

All builds below are local, clean (`dirty: false`) and separate from public releases. Build IDs are `1.1.3-dev+g<source>.<suffix>` under `dist/development/`; suffix timestamps are UTC build identities, not KST observation dates. Each package/checksum and relevant archived source was verified when delivered. Official CLI validation/packaging passed. From `f909efc` onward, the plugin runtime remains byte-identical to `7e0f61b`; the playback changes are in the extension. The later pre-release packages also update bundled legal notices.

| Source (12 chars) | Build suffix | Purpose |
| --- | --- | --- |
| `ce17e95c54f6` | `local20261028155820921` | Artwork/navigation candidate; both components |
| `7e0f61ba651f` | `local20261028163626482` | Concurrent delivery; both components |
| `f909efcc2d42` | `local20261028174813965` | Cued-player bootstrap |
| `58f33e4f8266` | `local20261028183058944` | Site/media/exception diagnostics |
| `b6859e112ea8` | `local20261028184802811` | Empty-player guard and input snapshot |
| `fd2d4d962b04` | `local20261028191228513` | API startup |
| `40906dbf7dde` | `local20261028195102296` | Action/API/activation diagnostics |
| `7145a38d90ba` | `local20261028201730142` | Bounded startup recovery |
| `4e525a05c5b0` | `local20261028203136514` | Destination recovery; later maintainer confirmation |
| `cbd17925ad7d` | `local20261028210702553` | Supplied refactor build; archived entry point/imports match source |
| `131b5ef3ebe2` | `local20261028231413385` | Pre-release review build; full payloads and updated legal notices match source |

The pre-release review build's plugin SHA-256 is `2b1401e1c8a0cb13fe249ccf9bcaab163fd75d100b94ac8b3b192222f9115a06`; Chrome ZIP SHA-256 is `4619442b58be4513ca3eac94723ca42c1a983c68406480516b95fffff3eda80e`. Its `SHA256SUMS.txt` also covers `BUILD-INFO.json`. Previous build folders remain unchanged.

Earlier failed candidates and intermediate checks retain the outcomes summarized above; detailed chronological notes remain in Git history. Published tags/assets, already supplied build folders and submitted packages were not replaced.

## Protocol compatibility

The [protocol contract](../protocol.md) passed shared-engine, real HTTP bridge, SDK inspector and worker fixtures:

- Equal/overlapping ranges, different application versions and both implicit legacy-v1 directions.
- Malformed/incompatible metadata, authentication before negotiation and HTTP 409 without losing credentials.
- Poll/queue cleanup, no stale replay, retained-token recovery, explicit unpair and English/Korean feedback.
- Chromium explicit-v1 identity exchange, injected future-protocol rejection and compatible recovery.

Legacy tests model the prior contract; archived binaries were not installed. No production protocol-2 component exists, so browser mismatch responses were injected. Released-version maintainer confirmation does not itemize a Windows identity/status and retained-pairing matrix. Future wire changes need coverage for their implemented versions.

## 1.1.2 development refactor

All revisions below were checked on October 18 on branch `refactor/1.1.2-architecture`, at `1.1.2-dev` (Chrome numeric `1.1.2`, plugin `1.1.2.0`, protocol 1). They are local development evidence, separate from published/submitted v1.1.1 packages.

| Source | Node tests passed | Other completed checks |
| --- | --- | --- |
| `e67bca3` | 123 | Two Python tests; syntax/JSON/manifest; Chromium MV3; preview smoke; Qt artwork/text/backdrops |
| `97ac12f` | 126 | Two Python tests; targeted 15-test parallel HTTP/SDK run; Chromium MV3; preview smoke; Qt rendering |
| `e8379fd` | 135 | Two Python tests; syntax/JSON/manifest; Chromium MV3 |
| `d2e4c19` | 143 | Two Python tests; syntax/JSON/manifest; Chromium MV3; preview smoke; Qt text/backdrops |
| `a0f5877` | 154 | Two Python tests; syntax/JSON/manifest; Chromium MV3; English/Korean popup ordering checks |

The Chromium runs used 156.0.8078.4 and the existing nine-input fixture, including delayed readiness, MAIN-state sync, existing-tab reuse, receiver replacement and protocol recovery. Qt runs used 6.10.3.

The initial `e67bca3` cases cover one-shot command ordering, timeouts/session cancellation, credential-persistence failure recovery and concurrent per-source artwork requests. Worker fixtures load the real `importScripts` graph; packaging tests check the worker module allowlist. The preview exercised artwork/information modes, fit/text controls and Korean popup selection without page errors. Qt checked 24 fitted artwork outputs, full-width text and one-/two-line key backdrops using the presentation API.

### Follow-up service and output changes

At `97ac12f`, tests ran with four processes and temporary bridge ports, bounded shutdown and stdio closure. A missed WebSocket-listening event during fixture migration was corrected by allocating the temporary port before creating the server; this was a test initialization issue.

Failure injection covers failed/skipped SDK image/title writes, serialized/coalesced updates and action disappearance. Opaque/plain manifests, management/player-sync services, the complete content reinjection graph and inspector dependencies passed fixtures. Settings checks retain immediate volume preview, delayed-setting protection and other saved fields. Output assertions establish SDK submission/retry behavior, not physical rendering or failure frequency.

### Concurrent operations and page restoration

At `e8379fd`, nine new cases cover overlapping sync completion/failure, tab closure during observation, delayed/failed startup with queued port changes, repeated startup, persistence failure with listener grace expiry, repeated cached-page restoration and periodic sync without a DOM observer.

Controlled before/after fixtures reproduce early close notification, startup/change interference and missing observation after restoration in the preceding implementation. Updated cases wait for all snapshots, serialize listeners and restart observation. Grace expiry uses an injected clock; cached-page events use a VM loading the complete content manifest. The Chromium run did not independently establish real-browser back/forward-cache behavior.

### Pairing persistence and bounded dial output

At `d2e4c19`, two credential-write failure cases cover compatible and blocked sessions. Authentication, generation, diagnostics, blocking, pending commands and PIN stay unchanged until successful replacement storage. These cases fail against the preceding session implementation and pass with protocol evaluation separated from state changes.

A held layout followed by 20 updates submits the in-flight frame and latest pending frame: **2 frames versus 21 previously**. Six new dial cases and the updated rapid-mode case cover layout-before-content, latest artwork/text, rejected/skipped outputs, retry caching, return to the in-flight state and disappearance during submission. The preceding implementation fails coalescing and newer-success caching assertions. This is a controlled SDK-output comparison, not hardware latency measurement.

The preview also exercised rapid display-mode changes, artwork/title controls and Korean selection.

### Extension management and popup ordering

At `a0f5877`, four new management cases cover unpair during first/replacement pairing, delayed credential writes, overlapping port changes with following reads and continuation after failed revocation. Seven new popup cases cover superseded replies, startup reads, newer unsaved edits and validation superseding an older request. Before/after fixtures reproduce the preceding pairing/port and popup response failures; updated cases pass.

Separate Chromium checks load the real English/Korean popup with delayed mock extension replies. A late pairing reply preserves the newer unpair result; startup/save replies preserve newer port edits. The [local-evidence limits](#limits-of-local-evidence) apply to every revision above.

## Maintainer confirmation

These are maintainer reports, separate from automated fixtures and independent observation. Missing artifact/environment metadata does not require repeating completed validation solely to fill it in.

### 1.3.0-dev physical Stream Deck

On November 28, after the Now Playing icon update, the maintainer reported that the requested physical Stream Deck check was complete. The requested pass covered the Now Playing display modes, dial displays, linked artwork and Repeat and Shuffle when Chrome is closed. The report did not itemize individual observations or include an artifact checksum.

### 1.3.0-dev PC reboot

The maintainer confirmed that the saved state returned after a PC reboot. They also observed that pressing Play to open a new browser did not resume at the previous timestamp. The plugin retains the last observed position for its dial displays. When playback starts, the new YouTube Music player supplies its current position.

### Official store components

On October 24, the maintainer reported completed publication on both [Elgato Marketplace](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) and [Chrome Web Store](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca), supplied both URLs and confirmed normal operation. This extends the October 20 distribution scope to include Marketplace.

Exact installed versions/hashes, itemized installation/migration or control coverage and Console processing details were not supplied. Store runtime operation was not independently observed. Processed-package evidence is tracked in the [DRM record](marketplace-drm.md).

### Chrome Web Store extension

On October 20, the maintainer confirmed Chrome Web Store publication and operation of its extension with the released Stream Deck plugin. No itemized control/environment inventory or exact installed extension version/hash was supplied. Unpacked-to-store migration/new PIN pairing and Marketplace-installed/Console-processed plugin execution were not separately reported at that time; Marketplace was still Pending review. The October 24 report above updates that scope.

### 1.1.2 refactor

On October 18, the maintainer confirmed normal operation after the refactor and requested release 1.1.2. The latest supplied development source was `5f0d3f4`; no itemized environment or installed-artifact identity was supplied. This did not establish Console-processed DRM execution or clean-environment installation.

After [v1.1.2 publication](releases.md#v112), the maintainer confirmed operation of that release and reported both store submissions updated to 1.1.2, Pending review. The report did not identify a processed package or store-installed build. It adds released-version operation to the development sign-off.

### Earlier behavior confirmation

Before requesting protocol negotiation, the maintainer confirmed these development-build checks:

| Scope | Result |
| --- | --- |
| Physical displays: proportional artwork, full-width scrolling, artist placement, text/background choices | Complete |
| Independent settings and restoration after profile changes / host restart | Complete |
| Actual Chrome commands after opening a player, extension reinstall/fresh PIN, state-linked icons and ratings | Complete |
| Update/recovery: retained pairing, custom port, profile/action settings and rollback | Complete |

The latest supplied source was `896d4f13f646`; exact installed artifact/hash and an itemized environment inventory were not supplied. Protocol negotiation, later v1.1.1 popup changes, DRM and store installation/migration were outside this sign-off.

The installation conflict was not reproduced at sign-off. A later recurrence and successful Explorer-folder closure test in [installation verification](installation.md) supersede that non-reproduction status without changing the earlier validation's scope.
