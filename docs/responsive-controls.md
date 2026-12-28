# Responsive player controls

**1.4.1.** This design builds on the [compact player measurements](verification/runtime.md#compact-player-follow-up) and the existing [command lifecycle](architecture.md#command-dispatch-and-confirmation).

## Decision

Keep the selected browser, document and song fixed across a layout change. Resolve the active player inside that document, read its state and choose a safe way to perform each action. A change in width, zoom, focus, visibility or markup can trigger a fresh observation. It can never initiate playback or repeat a command.

Use a verified site API when its behavior matches the action. Keep the site's controls for operations whose semantics belong to the site, including volume scaling, queue order and ratings. The compact menu provides another route to some of those controls. This costs an extra UI interaction and may briefly expose the menu. Guessing API names or clicking the first hidden match risks changing a different player. Pixel thresholds would also break when the site changes its layout.

## Selecting one player

1. Preserve the existing browser session, tab, document and track checks. The Deck addresses its selected browser. A popup addresses its own browser. A layout change never authorizes another target.
   When the URL lacks a video ID, pair the title with the artist credit before the first byline separator (` • `). Preserve collaborators and their punctuation. Album and year fields can disappear in compact layouts.
2. Enumerate connected `ytmusic-player-bar` roots and the slot and expanded `ytmusic-miniplayer` roots. Exclude inert, hidden, accessibility-hidden and CSS-hidden roots, including hidden ancestors. Check for a rendered box. Do not require focus, viewport intersection or a foreground tab.
3. If several roots remain, prefer a single owner of a loaded media element or `#movie_player`. The existing track checks still apply. When identity evidence is partial, accept a single eligible root under the existing readiness rules. If two plausible roots remain, report ambiguity. Never break ties by DOM order, title alone, or by trying a second player.
   The compact classic layout can mirror the main bar in the player page's `#top-player-bar`. Treat this pair as one only within the same layout, with matching compact controls, player reference and song labels and a single external movie player.
4. Resolve the bar's controls, nested player controls, menu, rating renderer, sliders, title, byline and artwork within that scope. Associate detached controls only with positive evidence of ownership. Deduplicate nested matches. Preserve the existing media and Media Session fallbacks when no root is usable. Matching metadata alone cannot authorize a click.
   For compact playlist actions, check the main panel's context menu or the classic bar's CSS-folded menu. Require a unique save endpoint for the current video before opening either menu and verify the opened item again. Leave queue row menus alone.

The isolated metadata reader and the self-contained MAIN function both use `player/dom.mjs`. They resolve DOM references separately and keep them local. MAIN checks the live site API and media before offering compact mute and again immediately before input. The router keeps separate message allowlists, argument checks and response shapes. Never send nodes, executable code or page-supplied selectors through the bridge.

## State and available actions

For each action compute an observed value, a route (`api`, `button`, `menu`, `shortcut` or `none`) and a reason when unavailable. Polling, reconnection and popup rendering are read-only. Recompute the route immediately before input.

| Action | Read and dispatch | Confirm |
| --- | --- | --- |
| Play, Pause, Current Track | Prefer explicit Pause on a confirmed playing track. If the toggle selector disappears, allow explicit Play or Pause only for the unique loaded player owning the media, with matching identity, direction and no known control locks. Keep startup and buffering checks. | Existing media and API confirmation. A later Pause or manual intervention cancels pending resume work. |
| Previous, Next | Use the active enabled navigation control. If absent, admit an alternative only after verifying equivalent queue and restart behavior. | Track or queue movement, or the existing same-song seek evidence for Previous. |
| Repeat | Use the active repeat button or its classic menu equivalent. In the miniplayer, reconcile the owned queue mode, translated label and pressed state. | A valid mode change on the same queue. |
| Shuffle | Read explicit pressed state or the classic owner's `shuffleOn`. In the miniplayer, check the owned queue flag when available. Recognize both `.shuffle` and `#expand-shuffle`. | A boolean transition or the existing verified same-item queue permutation. Preserve one-shot shuffle semantics. |
| Like, Dislike | Use the verified classic renderer handler or the requested enabled button on the confirmed song. | Confirm the expected rating or undo on the original song. For an immediate skip, check the original ID as described below. |
| Mute, volume keys and dial | Prefer the same Music percentage controller across layouts. Keep the classic slider and compact menu paths. Resolve the miniplayer hover range only through an enabled trigger. | Confirm the percentage and mute state. Bind restoration to the same media, track and gain. |
| Open | Keep the existing browser and tab selection policy. | Tab open or focus only. Never issue Play. |

Only MAIN can resolve Music's player controller. Require one matching player API and a consistent store when available. On the compact miniplayer without volume controls and the classic mobile layout with a folded volume group, use the store percentage only with an enabled transport group, a ready controller, a single loaded media target and consistent mute evidence. Publish zero while muted and retain the underlying level. Otherwise an absent, hidden or ambiguous slider leaves the live percentage unknown.

A raw range write requires an explicitly linear site configuration and a matching unmuted gain reading. A missing gain or one coincidentally matching percentage cannot establish a conversion. Keep the classic slider event separate from the native range input.

Explicit disablement, unplayable media and applicable site restrictions take precedence over alternatives. Keep each action independent. A missing rating or queue control cannot block Pause.

### Compact alternatives

When Music folds its classic controls or omits the small miniplayer's queue buttons, [compact.mjs](../chrome-extension/player/compact.mjs) can invoke the site's registered Previous, Repeat and Shuffle handlers. It sends no keyboard events. Require the local player, its store and selected queue row to agree. Reject ads, casting, seek replacements, site restrictions and ambiguous ownership. Prefer visible buttons. Before opening a folded classic menu, prefer the verified queue handler so a background tab can act without waiting for a paint. Keep the menu as the fallback when the handler cannot be established.

- Previous uses Music's own restart or navigation decision. At the beginning of the first song, stop without a retry. After a shortcut, require movement to the expected destination before any Play request.
- Repeat and Shuffle keep the existing transaction and confirmation checks. If the original queue supplied the starting mode, check the mode on that same controller and queue after dispatch, even when the button has not repainted. An overdue confirmation timer may take a last reading inside the sender deadline. Never resend the input.
- Some Music queues shuffle once without switching modes. Report a reorder only when the same queue contains the same items, including duplicates, in a different order. A second Shuffle can reorder the items again. It does not guarantee restoration of the original order.
- Like and Dislike can use a pair of native buttons folded by Music's CSS. Require a known rating and both buttons enabled. If the small miniplayer omits the entire group, suggest widening the window. Never borrow another bar's buttons or call private account endpoints.

### Classic rating handler

[Rating dispatch](../chrome-extension/player/rating.mjs) can use the same `updateLikeStatus` method as Music's classic keyboard shortcuts. Require the active renderer, bar and app to share the model, the player and all three actions to target the confirmed song, and the current rating to agree. Pass Like or Dislike once. Music chooses whether to apply or undo it. Never follow an attempted call with a click.

When both buttons are absent, the isolated reader reports a candidate value. Publish it only if `MAIN` independently verifies the handler and the same value. Empty button shapes have no click action. Explicit locks and partially mounted pairs cannot authorize this alternative.

Music may advance the queue before a Dislike becomes visible. After a verified handler applies a new Dislike, require Music's per-song state to show Dislike for the original ID. For button clicks retain the mutation-order and final player ID checks. A successor's rating cannot confirm the input.

## Compact menu transaction

Use a visible enabled control first. If the user already opened the menu, use the visible item and leave the menu alone. For a closed menu, require an enabled opener on the active root, evidence of the matching menu action and a known starting state. A menu marked `hidden` or `aria-hidden="true"` can identify a possible route even while a CSS transition leaves it rendered. Only a visible, enabled target can receive the action.

1. Bind the player and song when Repeat or Shuffle enters the document's shared queue. If the API has no track ID, also check the original URL track ID, title, byline and media element for changes. A newly reported ID must agree with the captured URL ID or the existing source key. Keep this evidence local to the page. Read the mode when the request reaches the front. Pause stays independent.
2. If no verified shortcut is available, open once and allow up to 480 ms within the dispatch deadline for the menu and item to become visible. Observe both closure attributes so that closing and reopening between checks cancels the request. Recheck the root, track, baseline, locks and exact menu item before dispatch.
3. Mark the action dispatched immediately before the single click or API call. Confirm by reading the resulting state, even if the menu closes. Never fall through to another route after an uncertain response. Keep the existing bounded startup and buffering exceptions independent of layout recovery.
4. In cleanup, release observers and the shared queue. Close only the same still-open menu this request opened, while the document and owner match, the deadline permits and the user has not interacted with it. Never steal focus, send Escape, click outside the player or reopen a menu to clean up. A cleanup failure cannot replay the action.

Measure menu and volume render waits with a monotonic clock. Bound each operation by both the sender's absolute deadline and the time remaining at entry to the page. A clock adjustment can expire a command early. Leave an open menu or a rounded slider value untouched once the command expires.

If the user closes the menu or the layout changes during preparation, end the attempt without a media action. Once dispatched, a replacement control can supply confirmation only for the same logical player and expected transition. Otherwise report an unconfirmed outcome.

## Synchronization and compatibility

The isolated runtime watches the resolved root and its replacement. Coalesce resize, visibility, menu and relevant DOM changes into the existing synchronization scheduler. Rebind observers when the root changes, recheck on the existing periodic fallback and disconnect on teardown. Discard superseded reads after an asynchronous `MAIN` observation. Keep the existing track mismatch and page lifetime checks. Do not classify a slow or frozen tab as a compact layout.

Keep [protocol 1](protocol.md#optional-repeat-and-shuffle-controls), the current permissions and the existing browser capability flags. The following fields describe live state only.

- Publish `repeatMode` and `shuffleEnabled` only when known and usable. A verified menu route counts as usable while closed. Publish `rating` when known and at least one rating action is usable. Check Like and Dislike independently before dispatch. Otherwise keep the legacy value `null`.
- Add optional `controlIssues` to live `/sync` state, `/status` player and standalone popup snapshots. Keys are limited to `prev`, `next`, `toggle`, `mute`, `volume`, `like`, `dislike`, `repeat` and `shuffle`. Values are limited to `hidden`, `disabled`, `missing` and `ambiguous`. An omitted entry provides no additional information. Replace the map on each snapshot. Ignore unknown entries. Never persist it in last-track data or infer support from a saved player.
- The isolated reader owns rating issues, with the classic handler check above. `MAIN` owns the other actions. Merge both sets in `track-identity.js`. Attach live issues after standalone last-track normalization. Include them in the plugin registry's change signature and HTTP player projection.
- Apply the same decision to fresh Deck inputs, paired popups and standalone popups. Preserve stale refresh and cold-start preparation. A missing control may wait within the preparation budget. A confirmed layout restriction on a ready player fails promptly. Only an attempt with no input and no menu interaction may report a retryable preparation failure.
- Keep existing command failure codes for older peers. Use the bound live issue to explain the affected control in the popup and inspector. Capture the issue with its browser, action and failure record so changing targets cannot rewrite the explanation. If a command discovers a new restriction, schedule a fresh observation. Never attach a later unrelated snapshot to an old failure. Omitted fields retain the existing behavior.

The popup lists hidden buttons and the Deck inspector gives a width hint for the selected key before input. When an action fails during a resize, the optional `controlIssue` in `/browser-result` carries the restriction observed by that command. Only the four live issue values are accepted. The plugin uses the snapshot captured at input if the worker omitted the issue.

For example, a closed compact menu with a verified Repeat route and a hidden Like button can report `repeatMode: "NONE"`, `rating: null` and `controlIssues: {like: "hidden"}`. Repeat is enabled. Like can explain that the window needs more space. A real initialization failure continues to use the existing readiness guidance. Keep all eight locales aligned. Diagnostics use bounded enums and counts only, without page content, URLs, track identifiers or tokens.

## Verification matrix

| Step | Change together | Acceptance check |
| --- | --- | --- |
| 1. Player selection | `player/dom.mjs`, `player/metadata.mjs`, `content/runtime.js`, `player/entry.mjs` and `background/message-router.js` | With the hidden bar first or last, all reads and inputs agree on the active root. Ambiguous roots receive zero actions. A wide → narrow → wide cycle restores the original volume after mute, including when the inactive bar remains. |
| 2. Compact actions | `content/commands.js`, the injected functions and `background/tab-commands.js` | No polling opens a menu. Concurrent Repeat and Shuffle each take effect once. A user-owned menu stays open. A user close or target change before dispatch produces zero media inputs. A lost result produces no second click. |
| 3. State and feedback | `background/player-sync-service.js`, `background/local-player.js`, `popup/player-selection.js`, plugin normalization, registry change detection, HTTP projection, command service and inspector | A change in eligibility alone updates the UI. Check both popup paths, Deck keys and dials, missing fields, malformed issues, old/new peer combinations, stale refresh and saved-player startup. The inspector distinguishes layout restrictions from loading and preserves recovery history. |
| 4. Browser validation | Run [layout cases](../tests/browser/responsive.mjs), [paired controls](../tests/browser/controls.mjs) and [runtime tests](../tests/browser/runtime.mjs) against development builds | Exercise the matrix below. Record actual site observations separately from automated fixtures in [runtime verification](verification/runtime.md). |

Use the [local checks](development.md#local-checks) and browser suite for integration. Verify that the packaged function works after serialization in Chromium and Firefox.

- **Layouts** — sample both sides of the observed 1150, 936 and 616 CSS pixel boundaries, change zoom and cross multiple boundaries without reloading. Also vary the DOM independently of width. Include disabled ancestors, a collapsed menu, an already-open menu, a replaced control and a layout with no alternative.
- **Lifecycle** — switch tracks, tabs and browser targets before and after input. Include hidden tabs, minimized windows, a frozen tab, navigation, a delayed acknowledgment and worker restart. Confirm no focus change from ordinary layout recovery and no stale input on return.
- **Regressions** — verify the 26% and 27% mute cycles and four-point adjustments, delayed slider replacement, rating undo, Dislike with immediate skip and shuffle by permutation. On a local player, pause immediately after Next and observe for at least a minute and after reload. Require zero additional Play requests from reconciliation. Test separate physical dial behavior before claiming hardware coverage.
- **Site evidence** — repeat the compact checks with signed-in Chrome and signed Firefox. Include Edge before claiming its live-site behavior. For each action record the chosen route, actual outcome and restoration. Explicitly list layouts where no safe route was verified.
