# Store listing permissions and privacy

[한국어](listing.ko.md) · [1.3.0 descriptions and assets](drafts/v1.3.0/README.md) · [Submitted descriptions](../docs/verification/stores.md#submitted-description-history)

## Permission explanations

| Permission or host | Purpose |
| --- | --- |
| `storage` | Store the pairing token, bridge port and one last-track record locally in the Chrome profile. |
| `scripting` | Restore player scripts after Chrome starts or updates the extension. Read player state and perform and confirm controls in the YouTube Music page. |
| `alarms` | Periodically restore the player scripts and browser command connection. |
| `https://music.youtube.com/*` | Find YouTube Music tabs, read track and player state, and control playback and ratings. |
| `http://127.0.0.1/*` | Connect to the companion Stream Deck plugin on the configured port on the same computer. |

## Submission links and privacy review

Use the project, support and privacy URLs provided below. The versioned submission copy provides the companion links.

- [Project and installation](https://github.com/minjungw00/music-deck-bridge)
- [Support](https://github.com/minjungw00/music-deck-bridge/issues)
- [Privacy policy](https://github.com/minjungw00/music-deck-bridge/blob/main/PRIVACY.md)

Match the privacy declarations to the uploaded build. Include local last-track retention and requests to approved external artwork hosts in the data review. [Project privacy policy](../PRIVACY.md) · [Chrome privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
