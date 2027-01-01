# Store listing permissions and privacy

[한국어](listing.ko.md) · [1.3.0 descriptions and assets](drafts/v1.3.0/README.md) · [Submitted descriptions](../docs/verification/stores.md#submitted-description-history)

Reference for 1.5.0-dev. Match the text to the package before submission.

## Permission explanations

| Permission or host | Purpose |
| --- | --- |
| `storage` | Keep the pairing token, port and last track locally in Chrome. Use session storage for temporary recovery. |
| `scripting` | Restore player scripts after Chrome starts or updates the extension. Read player state and perform and confirm controls in the YouTube Music page. |
| `alarms` | Periodically restore the player scripts and browser command connection. |
| `https://music.youtube.com/*` | Find Music tabs, read player and playlist state, and perform playback, rating and playlist actions. |
| `http://127.0.0.1/*` | Connect to the companion Stream Deck plugin on the configured port on the same computer. |

## Submission links and privacy review

Use the project, support and privacy URLs provided below. The versioned submission copy provides the companion links.

- [Project and installation](https://github.com/minjungw00/music-deck-bridge)
- [Support](https://github.com/minjungw00/music-deck-bridge/issues)
- [Privacy policy](https://github.com/minjungw00/music-deck-bridge/blob/main/PRIVACY.md)

Review local track retention, playlist names and IDs stored in Deck settings, temporary Music visits that may enter browser history, account edits and external artwork requests. [Project privacy policy](../PRIVACY.md) · [Chrome privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
