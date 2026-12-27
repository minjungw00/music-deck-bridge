# Development

Use the [installation guides](installation.en.md) for normal use. This guide covers source changes, local checks, packaging and releases.

- [Developer requirements](#developer-requirements)
- [Local checks](#local-checks)
- [Source files](#source-files)
- [Firefox signing](#firefox-signing)
- [Firefox store submission](#firefox-store-submission)
- [Browser development builds](#browser-development-builds)
- [Browser integration regression](#browser-integration-regression)
- [Packaging](#packaging)
- [Release checklist](#release-checklist)

## Developer requirements

| Tool | Used for |
| --- | --- |
| Git, Node.js 24 and npm | Source builds, Node tests and the pinned SDK/CLI dependencies |
| Python 3.10+ | Packaging and Python tests; optional for a plugin bundle or manual folder installation |
| Playwright Chromium and OpenSSL | The Linux browser integration test |
| Pillow 12.0.0, optional | [Regenerating icons](branding.md#reproduction-and-validation) |

Packaging tries `python3`, `python` or the Windows `py` launcher. Use `python3` in the commands below if your system has no `python` alias.

## Local checks

From the repository root:

```sh
npm ci --ignore-scripts
npm run check
npm run check:firefox
npm test
python -m unittest discover -s tests -p "test_*.py"
npm run build:chrome
```

`check`, `test` and `test:browser` rebuild the player and plugin automatically. `npm ci` installs the pinned official SDK, esbuild and Elgato CLI.

| Check | Coverage |
| --- | --- |
| `npm run check` | JavaScript syntax, JSON, manifest resources, permissions, versions, action UUIDs, locale keys and limited accidental-secret patterns |
| `npm run check:firefox` | Mozilla lint and byte comparison of the local signing candidate |
| `npm test` | Node, HTTP, SDK, settings and rendering fixtures; four test processes |
| Python tests | Package allowlists, notices and preserved resource bytes |
| `npm audit` | npm dependency advisories; review the vendored sdpi-components/Lit bundle separately |

### Integration fixtures and CI

Node integration tests need permission to open local TCP/WebSocket listeners. They use temporary APPDATA directories and ports from `tests/helpers/bridge.mjs`, leaving the default bridge port free.

SDK fixtures use the pinned `ws` development dependency to emulate Stream Deck and launch a copied standalone bundle without `node_modules`. They exercise keys, dials, inspector messages, settings, rendering and opaque manifests. Cleanup requires a normal WebSocket close, bounded child shutdown and closed process/stdio before deleting temporary files. Failures report socket lifecycle, exit code/signal and stdout/stderr.

CI checks and packages both components on Windows and Ubuntu, including pull requests. Ubuntu artifacts demonstrate packaging; Linux runtime use is not supported. Opaque-manifest fixtures do not establish Maker Console DRM execution. Dated results belong in the [verification records](README.md#release-and-verification-records).

## Source files

| Path | Responsibility |
| --- | --- |
| `streamdeck/src/` | Plugin modules; `plugin.cjs` composes domain, application, adapter and presentation layers |
| `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/` | Plugin resources and generated `bin/plugin.js`; deployable after `npm run build:plugin` |
| `chrome-extension/` | Load unpacked after `npm run build:player`. Popup and manifest strings are in `_locales/<locale>/messages.json` for each supported UI language |
| `scripts/package.py` | Explicit package allowlists; add every new runtime resource here |
| `streamdeck/generate_assets.py` | Geometric brand/action icon source; committed PNGs need no Python packages to build or package |
| `store-assets/` | Listing copy, source captures, sample popup renderings and sized upload images |

`npm run build:plugin` bundles the official SDK and runtime dependencies into the ignored `bin/plugin.js`. Run `npm run build:player` before loading the unpacked extension and after editing `chrome-extension/player/`. Reload the extension and refresh existing Music tabs. Chrome and Firefox npm packaging commands build the player automatically.

The player build produces two ignored files. The worker loads `background/page-controls.js` and injects its self-contained function into MAIN. The manifest loads `content/player-reader.js` in the isolated world. Both use the DOM rules in `player/dom.mjs`. Edit the source modules and keep their generated bundles out of Git.

See [code boundaries](architecture.md#code-boundaries) for module ownership, [plugin identity](architecture.md#plugin-identity) for UUIDs/storage and the [versioning policy](versioning.md) for fixed development targets and build metadata. Identifier changes must keep manifests, paths, routing, locales, packaging and tests synchronized.

`MUSIC_DECK_BRIDGE_DEV_TEST=1` exposes deterministic test controls. Use it only in fixtures.

## Firefox signing

Use a separate Firefox profile for temporary builds when a signed copy with the same extension ID is installed. Removing a temporary build can clear the signed copy's site grant and pairing. Verify both after switching back.

`npm run check:firefox` stages the Firefox files in a temporary directory, runs Mozilla's linter with warnings treated as errors and checks the files in the ZIP produced by `web-ext`. CI only runs this local check. To test a specific AMO version locally, run `npm run check:firefox -- 1.3.0.1`. Neither command needs credentials or uploads files.

For a development build, choose an unused four-part Firefox version above the previous Firefox build and below the future release. For example, `1.3.0.1` sorts below `1.4.0`. Only the submission manifest changes. The bridge still reports `1.4.0-dev`. Check the [AMO Developer Hub](https://addons.mozilla.org/developers/) for earlier submissions, including pending ones. After release promotion the signing command uses the release version.

**Submitting to Mozilla** requires an explicit run of `npm run sign:firefox -- <unused-version>` with the chosen version. This repeats the checks, then requests the JWT issuer and secret with terminal echo disabled. Alternatively supply both `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` to the signing process through a secret manager. Keep credentials out of files, command arguments and logs. See [Mozilla's signing guide](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/).

The command submits for self-distribution only. It downloads into `dist/firefox-pending/<version>/`, checks the XPI payload and signature files, then writes the XPI, build metadata and checksums under `dist/firefox-unlisted/<version>/`. Firefox verifies the signature at installation. Use **Install Add-on From File** in `about:addons` and confirm the extension remains enabled after restart.

If verification fails, keep the original XPI. Use the same source files as the submission and run `npm run recover:firefox -- 1.3.0.1` for the pending download. If the download is missing, get the signed version from the Developer Hub and run `npm run recover:firefox -- 1.3.0.1 "/path/to/download.xpi"`. Recovery runs local checks without credentials or another submission. Resolve any reported file differences before distribution. A pending folder blocks another submission of that version. If AMO confirms no version was created, move the failed attempt aside before retrying.

Signing candidates require Firefox 142+ so the manifest can use [Firefox's built-in data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) on both desktop and Android without advertising Android support. The temporary ZIP retains its Firefox 128 minimum for local development. Older browsers may ignore the data declaration. Review [data handling](../PRIVACY.md) before submitting.

**한국어** `npm run check:firefox -- 1.3.0.1`은 로컬 검사만 수행합니다. 실제로 Mozilla에 비공개 서명을 요청할 때는 미사용 버전을 확인한 뒤 `npm run sign:firefox -- <미사용 버전>`을 실행하세요. 터미널에서 JWT issuer와 secret을 입력하면 화면에 표시되지 않습니다. 다운로드 후 검사에 실패하면 재제출하지 않고 `npm run recover:firefox -- 1.3.0.1`로 복구하세요. 직접 받은 XPI가 있으면 마지막에 파일 경로를 추가하세요. 서명된 XPI는 Firefox 142 이상에서 `about:addons`의 **파일에서 부가 기능 설치**로 설치할 수 있습니다.

## Firefox store submission

From a stable Git checkout with the locked development dependencies installed, check the version history in the [AMO Developer Hub](https://addons.mozilla.org/developers/addons). The local tool cannot check remote or pending AMO submissions. For the first public revision of the self-distributed 1.4.0 release, run

```sh
npm run package:amo -- 1.4.0.1
```

Use the stable product version for a new release or append a positive fourth number for a packaging revision. The fourth number affects only the Firefox manifest. If the matching unlisted product XPI is present locally, the tool checks that the extension payload differs only in that version. Use a new product release for functional changes.

The command runs Mozilla lint, extracts the review source in a separate temporary directory, installs its locked esbuild dependency and runs `npm run build-for-amo`. It checks every file against the unsigned upload. npm may need registry access. No AMO credentials or uploads are involved. A different existing output directory is preserved.

Use **Upload a New Version** on the existing Music Deck Bridge add-on and choose **On this site**. Under `dist/firefox-listed/<version>/` select the following files.

| File | Destination |
| --- | --- |
| `music-deck-bridge-firefox-<version>.zip` | Extension upload |
| `music-deck-bridge-firefox-source-<version>.zip` | Source code upload with reviewer README and pinned build script |
| `BUILD-INFO.json`, `SHA256SUMS.txt` | Keep locally with the submission record |

The review ZIP contains its own package files. After extraction, `npm ci` and `npm run build-for-amo` reproduce the extension ZIP under `dist/amo/`. In the repository, pass the revision explicitly, for example `npm run build-for-amo -- 1.4.0.1`, to rebuild only the extension. The [unlisted signing command](#firefox-signing) consumes a version on AMO and is unnecessary for a listed submission.

**한국어** 기존 확장 프로그램의 버전 목록에서 미사용 번호를 확인하고 `npm run package:amo -- 1.4.0.1`을 실행하세요. `dist/firefox-listed/1.4.0.1/`의 일반 ZIP은 확장 프로그램, `-source-` ZIP은 심사용 소스입니다. 기존 Music Deck Bridge의 새 버전 업로드에서 **On this site**를 선택하세요. 패키지 생성 과정에는 Mozilla 제출이나 JWT 입력이 없습니다.

## Browser development builds

Use matching development builds of both components for browser selection. The Windows plugin retains one pairing per browser. Select **Control browser** in any action’s settings to change the target for all keys and dials. Use an isolated test profile and bridge for comparisons.

- Chrome, Edge, Brave, Vivaldi and Opera use the extracted Chromium ZIP or the `chrome-extension/` directory. Load it from the browser's extensions page. Enter the PIN in the extension running in the intended browser. Check the name shown after pairing. If the name is wrong, unpair that profile, use **Specify browser** in Stream Deck and generate a new PIN. Use the same option to replace a registration after reinstalling the extension.
- Firefox 128+ uses the separate unsigned Firefox ZIP. Extract it and load its `manifest.json` through `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on**. Grant access to the Music site and loopback bridge. Temporary loading ends on browser restart. Use this build for development only.
- The launcher checks standard Windows installation paths. Start the paired profile manually for a custom installation or a non-default profile. Check [runtime verification](verification/runtime.md#december-23-browser-compatibility) for tested configurations.

**한국어** 브라우저별로 한 프로필씩 연결합니다. 모든 키와 다이얼이 공유하는 **제어 대상**은 액션 설정에서 전환합니다. Chromium 계열은 Chrome ZIP을 풀어 로드하고 해당 브라우저에서 PIN을 입력하세요. 표시된 이름이 잘못됐다면 그 프로필의 연결을 해제한 뒤 Stream Deck의 **브라우저 직접 지정**에서 실제 브라우저를 선택하고 새 PIN을 발급하세요. Firefox는 별도 ZIP을 풀고 `about:debugging#/runtime/this-firefox`에서 `manifest.json`을 임시로 로드하세요. 브라우저를 다시 시작하면 임시 설치가 종료됩니다.

### Tracing volume inputs

For a volume dial turn, the development plugin records signed SDK `dialTicks` and the requested percentage-point change (`amount`) on the `bridge-queued` line. One event can carry several ticks. Compare positive and negative tick totals separately, then check each command ID for delivery and result. These fields describe input reported by Stream Deck, not the physical movement itself.

In matching development builds, correlate the command ID in the plugin's `Playback trace` lines with the extension background console's `extension-received` and `volume-result` events. The latter shows the action, mute flags, displayed levels, intended slider target and number of slider writes. An ignored unmute can have a target but zero writes. A blocked step does not run later. Check the current mute state before retrying the toggle, or set an explicit level.

**한국어** 개발용 플러그인은 음량 다이얼을 돌리면 `bridge-queued`에 Stream Deck이 보고한 회전 방향과 칸 수(`dialTicks`), 요청한 음량 증감 폭(`amount`, %p)을 기록합니다. 여러 칸이 한 이벤트로 묶일 수 있으므로 양수와 음수의 합을 각각 비교한 뒤 명령 ID별 전달과 결과를 확인하세요. 실제 손으로 돌린 칸 수는 이 로그만으로 확인할 수 없습니다.

플러그인의 `Playback trace`와 확장 백그라운드 콘솔의 `extension-received`, `volume-result`를 같은 명령 ID로 대조하세요. `before`와 `after`는 표시 음량이고 `target`은 목표 음량, `writes`는 슬라이더에 쓴 횟수입니다. `blocked`로 거부된 증감은 나중에 실행되지 않습니다. 음소거 상태를 확인한 뒤 다시 해제하거나 음량을 직접 지정하세요.

## Browser integration regression

On Linux, install Chromium once, then run the MV3 and property-inspector fixtures:

```sh
npx playwright install --with-deps chromium
npm run test:browser
```

For a focused check, run `npm run build:player` and `npm run build:plugin` first. Run `node --test tests/browser/selection.mjs` for saved songs, overlapping tab closures and Deck ratings across URL changes. Run `node --test tests/browser/runtime.mjs` for startup, playback recovery, popup operation and receiver replacement. Each file uses the same temporary Chromium and loopback bridge setup.

Run `node --test tests/browser/responsive.mjs` for compact layout and menu cases. Use `MDB_TEST_BROWSER=firefox` with a Playwright Firefox installation to exercise the page code in Firefox. This fixture loads the scripts directly.

For a live layout comparison, prepare a paused track in a separate signed-in Music tab using the classic bar. Review and run [preview-miniplayer.js](../scripts/preview-miniplayer.js) in that tab's top-level DevTools console. Check the visible controls at each width and compare them with `currentPlayer` in the popup diagnostics for the same tab. Close the test tab to discard the preview. The script changes only the current page's view properties. It is excluded from extension packages and leaves the experiment assignment unchanged. A server response for the classic bar can omit the new rating controls, so report such checks separately from a native rollout.

To run the focused control fixture, build the player and plugin and run `node tests/browser/controls.mjs`. Set `MDB_TEST_BROWSER=edge` for installed Edge. For other Chromium builds set `MDB_TEST_BROWSER` to `brave`, `opera` or `vivaldi` and `MDB_TEST_EXECUTABLE` to the browser binary. `MDB_TEST_EXTENSION` selects an unpacked directory. Some vendor builds may require a different automation driver.

OpenSSL generates an ephemeral test certificate. Ubuntu CI runs this check automatically.

The inspector fixture loads the real bundled SDPI components and checks rendered labels and dropdown options in their Shadow DOM with a mock Stream Deck host. It covers fresh/saved settings in all supported UI locales without changing values to trigger rendering. A separate toolbar fixture opens native extension catalogs for all eight languages and checks text buttons for clipping.

The test uses a fresh temporary profile and local HTTPS fixture mapped to `music.youtube.com`. Certificate validation is disabled only in that test browser. It exercises real extension storage, authenticated loopback requests, cold-tab navigation, script injection, command/result messages and existing-tab reuse.

Nine inputs include the Now Playing key and Open YouTube Music. The fixture delays player readiness after visible controls, models stale media-element state and replaces a receiver during navigation. It does not establish signed-in YouTube Music behavior, Windows native startup or Marketplace DRM.

Playback cases also cover ignored initial/destination Play requests, one navigation click per input, bounded recovery, later Pause and superseded monitors. MAIN-world helpers must remain self-contained when serialized; add any new worker module to both the import graph and package allowlist. Keep actual-site comparisons in [runtime verification](verification/runtime.md).

## Packaging

### Local development builds

```sh
npm run build:dev
```

The Stream Deck plugin, Chromium ZIP, unsigned Firefox ZIP, source metadata and checksums go into a distinct `dist/development/<build-id>/` folder. Versions remain fixed during the development cycle; see [build identity and replacement](versioning.md#build-and-test-development-packages).

### Individual packages

These commands default to `dist/` and also run in clean CI checkouts:

```sh
npm run build:chrome
npm run build:firefox
npm run build:streamdeck
```

| Output | Packaging behavior |
| --- | --- |
| `music-deck-bridge-firefox-<version>.zip` | Packages an unsigned Firefox event page for development only |
| `music-deck-bridge-chrome-<version>.zip` | Stages the source allowlist with `manifest.json` at the ZIP root |
| `io.github.minjungw00.musicdeckbridge.streamDeckPlugin` | Bundles the SDK/bridge, stages under `dist/staging/`, then runs the pinned CLI 1.10.5 validator and packager |

All packages include LICENSE, NOTICE, THIRD_PARTY_NOTICES.md and PRIVACY.md. Review validation warnings before distribution. See the [official CLI packaging reference](https://docs.elgato.com/streamdeck/cli/commands/pack/).

### CI development artifacts

Artifacts are named `music-deck-bridge-dev-<windows|ubuntu>-<full-commit-sha>`. For testers, select successful `main` runs with both OS jobs passed. Downloads require GitHub sign-in and updates are manual. Retention follows repository settings, normally 90 days.

After packaging, `node scripts/artifacts.mjs development` uses GitHub Actions environment variables to create:

- `BUILD-INFO.json`: channel, source/numeric versions, build ID, SHA/ref, platform/architecture, run URL and attempt. Pull-request artifacts retain their merge ref/SHA.
- `SHA256SUMS.txt`: hashes of the plugin, both extension ZIPs and the metadata file.

Metadata stays alongside the packages and is not injected into either component.

### Release assets

After an authorized [version promotion](versioning.md#promote-a-release), build both packages into a clean `dist/` without old packages or development metadata, then run:

```sh
node scripts/artifacts.mjs release
node scripts/artifacts.mjs verify
```

The commands require the nonempty packages matching `package.json`, generate checksums and reject stale versions, unexpected files, malformed inventories or changed bytes. `dist/staging/` is allowed locally and excluded from uploads. No additional Node dependencies are required.

A GitHub release contains exactly:

```text
io.github.minjungw00.musicdeckbridge.streamDeckPlugin
music-deck-bridge-chrome-<version>.zip
SHA256SUMS.txt
```

Marketplace processing is separate. Review Elgato's [DRM distribution requirements](https://docs.elgato.com/streamdeck/sdk/introduction/distribution/), including official SDK v2+ for Node.js DRM, and retain processed-package evidence in the [DRM record](verification/marketplace-drm.md).

## Release checklist

Keep the selected development target fixed until a maintainer authorizes promotion. Record the target, exact source SHA, package checksums, CI results and outstanding checks in [release readiness](release-readiness.md) and its topic records. Preserve published tags/assets and submitted packages; later changes are separate revisions.

1. Review [repository security settings](security-readiness.md), the [reporting route](../SECURITY.md), bundled library versions/licenses and package notices.
2. Pass local/CI checks and the official validator/packager. For actual DRM coverage, download the Maker Console processed build with publishing disabled and record its install/run results; local SDK fixtures do not complete this step.
3. Verify relevant Windows 10/11 installation, removal, updates and reset on Stream Deck hardware. Cover keys/dials, supported UI languages, Chrome tab/app, artwork, idle recovery, reload/re-pairing, live ports and conflicts. Respect completed maintainer validation within its stated scope.
4. Prepare actual screenshots/video, store descriptions, permission/privacy declarations and upload assets.
5. When authorized, run `npm run version:release -- X.Y.Z` for the current target, update CHANGELOG, pass final checks and create the matching `vX.Y.Z` tag. Development versions cannot pass the release gate.
6. Choose the publication path below and verify downloaded asset names and checksums before publication. GitHub publication and store approval remain separate results.

| Publication path | Required evidence and behavior |
| --- | --- |
| Manual **Draft release** workflow | Tagged source includes current artifact scripts. Set readiness confirmation only when its checks are complete. The workflow reruns checks, builds packages, verifies transfer checksums and attaches only the three release assets to a draft. Review notes/files before publishing manually. |
| Maintainer-requested direct GitHub release | Use a successful Windows/Ubuntu CI run for the exact tagged commit, verify package checksums and describe outstanding manual checks in release notes. |
