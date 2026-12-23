# Installation investigation

Times are in Asia/Seoul. See the [installation guide](../installation.en.md#replacing-plugin-files) and [troubleshooting guide](../troubleshooting.md) for recovery.

## December 23, 2026 — Browser working directory

Stream Deck logged ten failed attempts to rename the installed plugin to `.sdPlugin.uninstall` across two host sessions. The plugin runtime had stopped. A read-only check found Firefox and its helpers holding the plugin root. The main process started two seconds after a queued playback request, consistent with the paired launch delay.

Stream Deck's Windows Node.js 24.22.1 ran the launcher from a temporary `.sdPlugin` directory with isolated headless profiles. After launch, the test parent left the directory before attempting the rename. With the previous launcher Firefox held the directory open (`EBUSY`) until it exited. With the browser executable's parent directory set as `cwd`, the rename succeeded while Firefox was running. The same check passed while Chrome and Edge opened the store listing. Both returned the expected page title.

The test exercised a temporary directory rename. It did not uninstall the user's plugin. Brave, Opera and Vivaldi launch options were checked with mock processes.

## October 17–18, 2026 — Explorer folder handles

### Evidence summary

The inspected environment used Windows 11 Education 10.0.26300 and Stream Deck 7.6.0.23012. Failures occurred when Stream Deck renamed the installed `.sdPlugin` root to `.sdPlugin.uninstall`, after stopping the old Node runtime.

A stopped bridge's `Failed to fetch` was a consequence of the rejected update, not evidence of a Chrome-version incompatibility.

| Time (KST) | Observation |
| --- | --- |
| Oct 17, 16:58–17:05 | Four host-log rename/access-denied failures after runtime exit. The exact failed-attempt installer bytes and lock owner were not captured. A later 17:15 AllOk/SDK reconnect confirmed installation success. |
| Oct 18, 02:28 | v1.0.1 → v1.0.2 development candidate: root rename denied after Node exit; DELETE-access open succeeded. Owner still unidentified. |
| 02:45 | Same candidate/host succeeded after official plugin stop in developer mode, using recursive old-folder removal instead of root rename. |
| 02:58 and 03:07 | Fresh-baseline, running-plugin updates succeeded in developer mode and normal mode respectively. Neither developer mode nor manual plugin stop is universally necessary. |
| 03:12–03:13 | Explicit uninstall → public v1.0.1 install → running-plugin candidate update succeeded in normal mode; all 45 installed files matched. |
| 15:00–15:01 | Development v1.0.2 → public v1.1.0: five root-rename denials, including with Node absent and after host restart. Destination absent; DELETE-access opens succeeded. |
| 15:04:52 | Live inspection found Explorer PID 11800 holding two handles to the installed `imgs\plugin` directory, with an Explorer window open there. |
| 15:06:48 → 15:06:56 | User closed only that Explorer folder. Both handles closed; the same host PID 12736 then renamed the root successfully using the same installer, without host exit or plugin deletion. |

### Decisive comparison

The two user-provided captures were inspected with `procmon-parser` 0.4.0 and raw status/destination checks, alongside read-only live handle inspection. They were read from the Windows `Downloads/ProcessMonitor` directory:

| PML | Bytes | SHA-256 |
| --- | --- | --- |
| `music-deck-update-102-to-110-1.PML` | 2043783281 | `a769bd399c39d1131d2fe382ffed25150875b97815f323ecccace34b0341b1da` |
| `music-deck-update-102-to-110-2.PML` | 494063284 | `50f3a3a125b6762dda5d3deca3407c433ac72741dbe2222f7742a77472f8b315` |

In the retry, Explorer handle-close events occurred at **15:06:48.299150/.299344**, followed by successful root rename at **15:06:56.851602**, new Node startup, AllOk and SDK connection. All 62 installed files matched the public v1.1.0 package.

A later read-only probe's sharing violation occurred after the new runtime started and was not an installer failure.

The earlier public v1.0.0/v1.0.1 package comparison found identical paths and runtime/inspector/locale bytes; only version manifests and brand PNGs changed. Both checksum inventories passed. This provides no evidence of a newly introduced runtime regression.

### Conclusion and limits

Explorer's descendant-folder handles are a supported cause of the final recurrence, with a measured close-folder recovery. Protected processes were not exhaustively inspectable. The evidence does not identify every earlier denial's owner or establish how frequently other installations fail. Successful fresh-baseline updates show the failure is conditional; they do not erase the failed cases.

Pairing/settings retention and rollback were separately [confirmed by the maintainer](runtime.md#maintainer-confirmation). Maker Console DRM and store-install migration remain separate. Detailed intermediate traces and the former redacted host-log excerpt are retained in Git history; raw PMLs and private state are not committed.
