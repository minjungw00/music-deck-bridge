# Troubleshooting / 문제 해결

Never share real PINs, tokens or `auth.json`. Redact personal paths and listening data from screenshots/logs.

실제 PIN·토큰·인증 파일은 공유하지 말고, 스크린샷과 로그의 개인 경로·청취 정보를 가리세요.

- [Connection and pairing / 연결과 PIN](#connection-and-pairing--연결과-pin)
- [Player controls and display / 재생과 화면](#player-controls-and-display--재생과-화면)
- [Playlists and membership icons / 재생목록과 등록 여부 표시](#playlist-key)
- [Installation and updates / 설치와 업데이트](#installation-and-updates--설치와-업데이트)
- [Protocol compatibility / 통신 규약 호환성](#protocol-compatibility--통신-규약-호환성)
- [Command warnings / 버튼 경고](#command-warnings--버튼-경고)
- [Installation logs / 설치 로그](#installation-logs--설치-로그)
- [Bug reports / 오류 보고](#bug-reports--오류-보고)

## Connection and pairing / 연결과 PIN

**Waiting for the browser** means the plugin still has a pairing. Open the paired browser profile, check that the extension is enabled and match both ports. In **Control browser**, select the browser you want the Deck to control. Each popup controls its own browser, even when the Deck is disconnected.

**응답 대기 중**이면 플러그인에 연결 정보가 남아 있습니다. 연결한 브라우저 프로필을 열고 확장 프로그램 활성화 여부와 양쪽 포트를 확인하세요. **제어 대상**에서 Stream Deck으로 조작할 브라우저를 선택하세요. 팝업은 Stream Deck과 연결되지 않아도 해당 브라우저를 제어할 수 있습니다.

**PIN conflict or wrong browser** · With 1.4.1 or later on both sides, automatic pairing protects an occupied browser slot. If the detected name was wrong after a successful pairing, unpair that profile. If a PIN was rejected, keep the existing connection. Use **Specify browser** and generate a new PIN only when you intend to replace that browser’s pairing and saved track.

**PIN 충돌 또는 브라우저 오인식** · 양쪽 모두 1.4.1 이상이면 자동 감지 시 기존 연결을 보호합니다. 연결에 성공했지만 이름이 틀리면 해당 프로필의 연결을 먼저 해제하세요. PIN 연결이 거부됐다면 기존 연결을 유지하세요. 지정한 브라우저의 연결과 저장된 곡을 교체할 때만 **브라우저 직접 지정**으로 새 PIN을 발급하세요.

| Symptom / 증상 | English | 한국어 |
| --- | --- | --- |
| `site-access-required` | Allow access to `music.youtube.com` in the paired profile. In Firefox, grant ongoing access and reopen Music. A valid pairing needs no new PIN. | 연결한 프로필에서 `music.youtube.com` 접근을 허용하세요. Firefox는 항상 허용한 뒤 Music을 다시 여세요. 기존 연결이 유효하면 새 PIN이 필요 없습니다. |
| Connection refused / 연결 실패 | Start Stream Deck, confirm both components use the same port and check for a port conflict. | Stream Deck을 실행하고 양쪽 포트 및 충돌 여부를 확인하세요. |
| Failed to fetch after an update attempt / 설치 시도 후 Failed to fetch | Check whether Stream Deck rejected the installation and stopped the local bridge; restart and compare both ports before resetting pairing. The message alone does not identify a PIN error or new-code defect. | 설치 거부로 브리지가 중단됐는지 확인하고 재실행·포트 일치 여부부터 점검하세요. 이 메시지만으로 PIN 오류나 새 코드 결함을 확정할 수 없습니다. |
| Invalid or expired PIN / PIN 오류 | Generate a new PIN in any action's settings and enter it within ten minutes. After repeated failures wait a minute. | 새 PIN을 발급하고 10분 안에 입력하세요. 연속 실패 시 1분 후 재시도하세요. |
| Not paired or extension ID changed / 인증 해제 | Reloading from a different unpacked folder/profile can change the extension ID. Pair again. | 확장 프로그램 경로·프로필 변경 시 다시 연결하세요. |
| Connection alternates between installations / 설치본 간 연결 충돌 | Unpair and remove the old extension before switching sources. Use one active profile per browser and pair the replacement with a new PIN. | 출처 전환 전 기존 확장을 해제·제거하세요. 같은 브라우저의 다른 프로필도 확인하여 하나만 활성화하고 새 PIN으로 연결하세요. |

## Player controls and display / 재생과 화면

<a id="playlist-key"></a>

### Playlist controls / 재생목록 제어 (1.5.0-dev)

**Extension popup** · Open a song in YouTube Music and close its menus. Click the list icon next to Dislike. The popup reads the Music sidebar without opening the save menu and works without pairing. **+** adds the song, **✓** asks before removing it and **▶** plays the selected playlist.

The panel stays open when the song changes and checks up to three visible playlists. Scroll to check more. After a Stream Deck edit, the panel rechecks the affected playlist when visible and resumes interrupted checks. **?** checks one list again. A circled check means multiple entries. A check above three dots means a match in a partially loaded list. All three buttons only check membership.

The popup waits up to six seconds per playlist. It reuses open tabs without selecting or closing them. It can open temporary background tabs one at a time and closes them unless you take over. Indicators for closed playlists may reflect the last five minutes. **+** and confirmed **✓** recheck before editing. If the result is unclear, load the whole playlist in one tab and check again. A separate **Add** after an inconclusive check can save a duplicate.

**확장 프로그램 팝업** · YouTube Music에서 곡을 열고 메뉴를 닫은 뒤 싫어요 옆의 목록 아이콘을 누르세요. 저장 메뉴를 열지 않고 Music 사이드바에서 목록을 읽습니다. 플러그인 연결 없이도 작동합니다. **+**는 현재 곡 추가, **✓**는 확인 후 제거, **▶**는 선택한 목록 재생입니다.

곡이 바뀌어도 패널은 열린 상태로 유지되며, 화면에 보이는 목록을 최대 3개까지 자동으로 확인합니다. 스크롤하면 새로 보이는 목록을 확인합니다. Stream Deck에서 곡을 추가하거나 제거하면 해당 목록이 화면에 보일 때 다시 확인하고 중단된 조회도 이어갑니다. **?**를 누르면 해당 목록을 다시 확인합니다. 원 안의 체크는 중복 등록, 체크 아래 점 세 개는 일부만 불러온 목록에서 곡을 찾았다는 뜻입니다. 세 버튼 모두 등록 여부만 확인합니다.

목록마다 최대 6초간 기다립니다. 이미 열린 탭은 전환하거나 닫지 않습니다. 임시 탭은 한 번에 하나씩 열고 작업 후 닫습니다. 직접 선택하거나 이동한 탭은 유지합니다. 닫힌 목록의 아이콘에는 최대 5분 전 정보가 표시될 수 있습니다. **+**를 누르거나 **✓**에서 제거를 확인하면 편집 직전에 다시 조회합니다. 확인이 어려우면 목록을 한 탭에서만 열고 끝까지 불러온 뒤 다시 확인하세요. 확인하지 못한 상태에서 별도로 **추가**를 누르면 중복될 수 있습니다.

If a song you saved here was removed on another device and **?** persists, reopen the playlist panel at least ten seconds after saving. The extension may check two temporary copies in sequence before showing **+**.

여기서 저장한 곡을 다른 기기에서 제거했는데 **?**가 계속 표시되면 저장 후 10초가 지난 뒤 재생목록 패널을 다시 열어 보세요. 확장이 **+**를 표시하기 전에 임시 탭을 한 번에 하나씩 최대 두 번 열어 확인할 수 있습니다.

**Stream Deck**

Update both the plugin and extension. Open a song in the paired browser, close any menus and click **Load playlists** in each action's settings. The popup and settings read ordinary playlists from Music’s loaded sidebar. They can omit unloaded lists or show a playlist you cannot edit. If a list is missing, open the sidebar in Music and load the playlists again. Reload after changing playlists, accounts or browsers. When switching browsers, select the playlist again for each key. A dial keeps its starting playlist if its ID is in the new list.

플러그인과 확장 프로그램을 모두 업데이트하세요. 연결한 브라우저에서 곡을 열고 메뉴를 닫은 뒤 각 액션 설정에서 **재생목록 불러오기**를 누르세요. 팝업과 설정은 Music의 사이드바에 불러온 일반 재생목록을 읽습니다. 아직 로드되지 않은 목록이 빠지거나 편집 권한이 없는 목록이 표시될 수 있습니다. 목록이 빠지면 Music의 사이드바를 열고 다시 불러오세요. 목록이나 계정, 브라우저를 변경했다면 다시 불러오세요. 브라우저를 바꿨다면 키마다 사용할 목록을 다시 선택하세요. 다이얼은 같은 ID의 목록이 있으면 시작 목록을 유지합니다.

| Action / 액션 | English | 한국어 |
| --- | --- | --- |
| Add to Playlist / 재생목록에 추가 | Select a preset or **Choose in YouTube Music**. A known match in any loaded destination tab or the chooser stops a preset save. Unknown membership permits one attempt per press. Music can warn about duplicates, but duplicates are still possible. | 목록을 지정하거나 **YouTube Music에서 직접 선택**을 사용하세요. 지정한 목록을 열어 둔 탭 중 하나나 저장 창에서 등록을 확인하면 추가를 건너뜁니다. 등록 여부를 모르면 누를 때마다 한 번 저장을 요청합니다. Music이 중복을 경고하기도 하지만 중복될 수 있습니다. |
| Remove from Playlist / 재생목록에서 제거 | Press once to open the preset in the same tab and remove the current song without a confirmation step. The key stops if it cannot identify a single matching entry in the loaded rows. Long or background lists can load only partly. | 누르면 같은 탭에서 지정한 목록을 열고 별도 확인 없이 현재 곡을 제거합니다. 불러온 항목 중 대상이 하나로 확인되지 않으면 중단합니다. 긴 목록이나 백그라운드 탭은 일부만 불러올 수 있습니다. |
| Play Playlist / 재생목록 재생 | Select one playlist per key. Check Music if the browser blocks automatic playback. | 키마다 재생할 목록을 지정하세요. 브라우저에서 자동 재생을 차단하면 Music을 확인하세요. |
| Playlist Dial / 재생목록 다이얼 | Choose a starting playlist. Turn in either direction to cycle through the loaded names. Press to play the displayed selection. | 시작 목록을 지정하세요. 다이얼을 양방향으로 돌리면 이름과 순번이 바뀌고, 누르면 표시된 목록을 재생합니다. |

**Installed app only** · If you see **?** with only a Chrome or Edge Music app open, keep a regular browser window open or enable **Use a temporary tab** and **Allow a minimized temporary window for PWA checks** on that key. The temporary window can flash briefly. A missing track ID still prevents a check.

**설치형 앱만 열린 경우** · Chrome이나 Edge의 Music 앱만 열었을 때 **?**가 계속 보이면 일반 브라우저 창을 하나 열어 두세요. 또는 해당 키에서 임시 탭 사용을 선택하고 **고급 설정**의 **PWA에서 최소화된 임시 창 허용**을 켜세요. 임시 창이 잠시 보일 수 있습니다. 현재 곡 ID가 없으면 이 옵션을 켜도 조회할 수 없습니다.

**Check now** on a preset Add or Remove key reads the list without editing. If you see **?**, use this check to find out why. Wait for Music to identify the song, or follow the message about the playlist. Keep just one copy open and load the full list. Reload it after edits elsewhere.

추가·제거 키에 **?**가 보이면 설정에서 **지금 확인**을 누르세요. 조회만 하므로 곡이 추가되거나 제거되지 않습니다. 곡을 식별할 수 없다면 잠시 기다리세요. 목록을 확인할 수 없다면 탭 하나에만 열고 끝까지 불러오세요. 다른 곳에서 편집했다면 목록을 새로고침하세요.

**Key action** defaults to **Add only**. With **Add and remove**, the key always shows the status icon, even on artwork. A press rechecks the song and list. **+** adds a song and a check above a minus **removes it without confirmation** if the displayed state still matches. A changed state or **?** allows a check only. Duplicates block edits.

**버튼 동작**의 기본값은 **추가만**입니다. **추가 및 제거**를 선택하면 앨범 이미지에도 상태 아이콘이 항상 표시됩니다. 누를 때 곡과 목록을 다시 확인해 표시와 일치하면 **+**는 추가하고 빼기 위의 체크는 **확인 없이 제거**합니다. 표시와 다르거나 **?**가 보이면 조회만 합니다. 중복된 곡은 변경하지 않습니다.

**Membership** controls automatic checks on preset Add keys. **No automatic checks** is available only for **Add only**. Switching to **Add and remove** changes disabled checks to **Open tabs only**. Switching back keeps the active lookup setting. Keep one Music tab open for the playlist or choose **Use a temporary tab**. This opt-in setting can briefly open the list in the background for a new song, a retry, a manual check or a toggle press. Visits may appear in browser history. A temporary tab cannot identify a missing song ID.

**등록 여부 확인**에서 자동 조회 방식을 선택하세요. **자동 확인 안 함**은 **추가만**에서 선택할 수 있습니다. 자동 확인을 끄고 **추가 및 제거**로 전환하면 **열린 탭만 사용**으로 바뀝니다. **추가만**으로 돌아와도 사용 중인 확인 방식이 유지됩니다. 목록을 탭 하나에 열어 두거나 **임시 탭 사용**을 선택하세요. 임시 탭을 허용하면 곡 변경, 재시도, 수동 확인 또는 토글 입력 시 백그라운드에 목록을 잠시 열 수 있습니다. 방문 기록이 남을 수 있습니다. 곡을 식별하기 전에는 조회하지 않습니다.

Automatic checks run on song changes and about every 30 seconds. Routine checks of a known result only use open tabs. Repeated failures extend the interval up to four minutes. An inconclusive check preserves the last observation for the same song and list. Fresh popup results, playlist reloads and track count changes can also update visible keys.

자동 조회는 곡 변경 시와 약 30초마다 실행합니다. 이미 확인한 상태의 정기 조회는 열린 탭만 사용합니다. 조회에 계속 실패하면 간격이 최대 4분까지 늘어납니다. 같은 곡과 목록이라면 조회에 실패해도 마지막으로 확인한 표시를 유지합니다. 팝업 조회나 편집, 목록 새로고침, 곡 수 변경도 화면에 있는 키에 반영됩니다.

| Advanced settings / 고급 설정 | English | 한국어 |
| --- | --- | --- |
| Allow a minimized temporary window for PWA checks / PWA에서 최소화된 임시 창 허용 | With temporary tabs enabled, a Chromium app can use a temporary window when no regular window is open, even with Keep playlist tab open enabled. It may briefly appear on screen or on the taskbar. Restoring it leaves it open. | **임시 탭 사용**을 선택한 키에서만 설정할 수 있습니다. 일반 창이 없는 Chromium 앱에서는 **목록 탭 유지**를 켜도 임시 창으로 확인합니다. 화면이나 작업 표시줄에 잠시 나타날 수 있으며 직접 복원한 창은 닫지 않습니다. |
| Keep playlist tab open / 목록 탭 유지 | Takes priority over temporary tabs on a toggle press. The first press opens a missing list. Wait for the icon before pressing again. After confirmed edits the extension can refresh its own untouched background tab. Selecting the tab stops automatic refresh. | 토글을 누르면 임시 탭 옵션보다 우선합니다. 목록이 닫혀 있으면 첫 입력은 탭만 엽니다. 아이콘을 확인한 뒤 다시 누르세요. 편집이 확인되면 확장이 직접 열어 둔 백그라운드 목록 탭만 새로고침합니다. 탭을 직접 선택하면 자동 새로고침이 중단됩니다. |
| Allow tab switch for removal / 제거 시 탭 전환 허용 | If the removal menu stalls, briefly select the playlist tab. Choosing another tab interrupts the switch back. | 제거 메뉴가 뜨지 않으면 목록 탭으로 잠시 전환합니다. 도중에 다른 탭을 선택하면 원래 탭으로 돌아가지 않습니다. |
| Allow restoring minimized windows / 최소화된 창 복원 허용 | Restore the window needed for the edit once and leave it open. With this off, a Chrome or Edge toggle can remove a verified entry in a minimized playlist. Otherwise restore manually within 9 seconds. | 편집할 창을 한 번 복원하고 열린 상태로 둡니다. 꺼 두어도 Chrome·Edge에서는 최소화된 목록에서 제거할 항목과 명령이 확인되면 토글로 제거할 수 있습니다. 그 외에는 9초 안에 직접 창을 복원하세요. |

All advanced options default to off. If the selected PWA is paused while a different song plays in a tab, pause that tab or close the PWA before editing.

고급 설정은 기본적으로 꺼져 있습니다. 선택된 PWA가 일시정지된 상태에서 다른 탭이 다른 곡을 재생하면 편집이 차단됩니다. 해당 탭을 일시정지하거나 PWA를 닫은 후 사용하세요.

In Firefox, preset edits can run while another window covers the selected Music tab. If Music cannot supply a matching command, uncover the window within the original nine-second limit without pressing again. After a timeout, check the playlist before retrying. Keep the window visible when loading playlists in settings or choosing a playlist manually.

Chrome, Edge, Firefox에서 선택된 YouTube Music 탭이 다른 창에 완전히 가려져 있어도 지정 목록에 곡을 추가할 수 있습니다. Firefox에서는 이 상태로 곡을 제거할 수도 있습니다. Music에서 대상에 맞는 명령을 확인할 수 없으면 기존 명령 기한인 최대 9초 안에 창을 보이게 하세요. 이때 키를 다시 누르지 마세요. 시간이 초과되면 재생목록을 확인한 뒤 다시 시도하세요. 설정에서 목록을 불러오거나 Music에서 직접 선택할 때는 창을 보이게 두세요.

A confirmed edit or an “already added” response updates matching keys. If a toggle cannot read the list, **?** appears for two seconds before the previous icon returns. If an edit has no confirmation, a clock marks the pending result. Visible indicators check after half a second for a save or two seconds for a removal. If the result is unclear, they check once more. A slow first save check counts toward the five-second wait. Only reads are retried. If a separate tab still shows the previous count, a toggle press can ask Music to read that list once. Keep the player in front and close playlist menus. If the key shows **?**, the press only checks membership. Wait for **+** or the check above a minus before pressing to edit. Reload the playlist tab if the count remains wrong.

편집이 완료되거나 이미 등록된 곡이라는 안내가 오면 같은 곡과 목록을 가리키는 키의 표시가 함께 바뀝니다. 토글을 눌렀을 때 목록을 읽지 못하면 2초 동안 **?**가 표시된 뒤 이전 아이콘으로 돌아옵니다. 추가·제거 요청 후 완료 여부가 확인되지 않으면 시계 표시가 나타납니다. 화면에 보이는 항목은 추가 요청 후 0.5초, 제거 요청 후 2초가 지나면 다시 확인합니다. 여전히 불확실하면 5초 뒤 한 번 더 확인합니다. 추가 요청의 경우 첫 조회에 걸린 시간을 5초에서 빼되 최소 0.5초는 기다립니다. 편집 요청은 반복하지 않습니다. 별도 탭에 이전 항목이나 곡 수가 남아 있으면 토글을 눌렀을 때 목록을 한 번 다시 읽을 수 있습니다. 목록의 메뉴를 닫고 재생 창을 앞에 두세요. **?**가 표시된 상태에서는 조회만 합니다. **+** 또는 빼기 위의 체크가 표시된 뒤 눌러야 편집됩니다. 곡 수가 계속 맞지 않으면 목록 탭을 새로고침하세요.

**Long playlists.** A check above three dots means the current song was found in the loaded portion. A circled check can identify multiple entries even before loading finishes. A missing song remains **?** until the whole list is verified. These indicators allow a toggle press to check again only. Scroll to the end and select **Check now**. If the total still exceeds the loaded rows, try reopening the list. A regular Add key can still detect a match among loaded rows.

**긴 재생목록**에서 체크 아래에 점 세 개가 보이면 불러온 부분에서 현재 곡을 찾았다는 뜻입니다. 중복이 확인되면 원 안의 체크가 뜹니다. 곡을 찾지 못하면 전체 목록이 확인될 때까지 **?**로 표시합니다. 이 세 가지 표시에서는 토글을 눌러도 조회만 합니다. 끝까지 스크롤한 뒤 **지금 확인**을 누르세요. 총곡 수가 실제 불러온 곡보다 많으면 목록을 다시 열어 보세요. 일반 추가 키는 불러온 곡 중에서 중복을 감지할 수 있습니다.

| Icon / 아이콘 | English | 한국어 |
| --- | --- | --- |
| + | No match on a checked key, or Music confirmed removal. | 조회 결과 미등록 또는 제거 완료 |
| … | Waiting for a check or command | 조회 대기 또는 명령 처리 중 |
| Open ring / 열린 원 | Checking membership | 등록 여부 조회 중 |
| Clock / 시계 | Request sent, result unconfirmed | 편집 요청 전달 후 결과 미확인 |
| Check above minus / 빼기 위의 체크 | Toggle can remove after rechecking | 토글로 다시 확인한 뒤 제거 가능 |
| ✓ | Music reported a save or removal, or playback was observed. | Music의 저장·제거 안내 또는 재생 상태를 확인했습니다. |
| Check above dots / 점 세 개 위의 체크 | Song found in a partial list. Toggle checks only. | 불러온 부분에 현재 곡이 있습니다. 토글은 조회만 합니다. |
| Circled check / 원 안의 체크 | Already present or Music reported a duplicate. | 이미 등록된 곡을 감지했거나 Music에서 중복을 안내했습니다. |
| ? | Result unknown. Check Music before pressing again. | 요청 결과를 확인하지 못했습니다. 다시 누르기 전에 Music에서 확인하세요. |
| ! | Command failed. Check the connection and playlist. | 명령에 실패했습니다. 연결과 재생목록을 확인하세요. |

### Other controls / 기타 조작

| Symptom / 증상 | English | 한국어 |
| --- | --- | --- |
| Launch key shows an alert / 실행 버튼 경고 | Install matching plugin/extension builds and check pairing. For custom paths, start the selected browser profile manually. | 플러그인·확장 프로그램 빌드와 PIN 연결을 확인하세요. 설치 경로를 변경했다면 대상 브라우저 프로필을 직접 실행하세요. |
| Ratings do not change / 좋아요·싫어요가 바뀌지 않음 | Use the matching extension, sign in to YouTube Music and check its current-song rating controls. Commands for a changed track are discarded; retry for the intended song. | 맞는 확장 프로그램을 사용하고 로그인 및 현재 곡 평가 버튼을 확인하세요. 곡이 바뀌면 이전 평가 명령은 취소되므로 원하는 곡에서 다시 누르세요. |
| Paired but no track / 연결됐지만 곡이 없음 | Open `music.youtube.com` in the selected browser, start playback and refresh the player. | 선택한 브라우저에서 YouTube Music을 재생하고 새로고침하세요. |
| Idle/stale player / 유휴 상태·응답 지연 | Check Chrome Memory Saver/site exceptions, refresh the app and retry. Idle throttling may delay updates. | 메모리 절약의 사이트 예외 설정을 확인하고 앱을 새로고침하세요. |
| Wrong window controlled / 다른 창이 조작됨 | Installed Music app windows take priority over normal tabs. Close competing windows. | 설치형 앱이 우선입니다. 다른 플레이어 창을 닫으세요. |
| Missing artwork / 앨범 아트가 안 보임 | Check popup status, image-server access and supported image type/host. Playback may still work. | 팝업 상태와 이미지 서버 접근을 확인하세요. 재생 제어는 별도로 동작할 수 있습니다. |
| Extension updated but controls stopped / 업데이트 후 제어 안 됨 | Reload at `chrome://extensions`, then refresh the player if necessary. Keep the source path stable. | 확장 프로그램과 필요시 플레이어를 새로고침하고 경로를 유지하세요. |
| Dials unavailable / 다이얼 사용 불가 | Encoder actions require Stream Deck +. Volume adjusts the web player, not Windows system volume. | Stream Deck +가 필요하며 웹 플레이어의 볼륨을 조절합니다. |

## Installation and updates / 설치와 업데이트

| Symptom / 증상 | English | 한국어 |
| --- | --- | --- |
| No Music Deck Bridge actions / 액션이 안 보임 | Confirm Stream Deck 7.1+, the plugin directory name and installation path. Fully quit and restart Stream Deck. | 버전과 설치 경로를 확인하고 완전히 종료 후 재실행하세요. |
| Uninstall or update fails at `rename` / 제거·업데이트 중 폴더 이름 변경 실패 | Save your work and fully exit the browser started by the old plugin. Close Explorer windows or terminals in the plugin folder and retry. Restarting Stream Deck alone cannot release a browser's lock. | 작업을 저장하고 이전 플러그인이 실행한 브라우저를 완전히 종료하세요. 플러그인 폴더를 연 탐색기나 터미널도 닫고 다시 시도하세요. Stream Deck만 재시작하면 브라우저의 폴더 잠금은 유지됩니다. |
| Plugin installation rejected; old actions stop / 설치 거부 후 기존 액션 중단 | Restart Stream Deck and check the actual installed version. If the old version works again, the new install did not complete. Follow [file replacement](installation.en.md#replacing-plugin-files), preserving auth/config/profiles; save installation logs before removing files. | 재실행 후 실제 버전을 확인하세요. 이전 버전이 복구됐다면 업데이트 성공이 아닙니다. 인증·포트·프로필을 유지하는 [파일 교체 절차](installation.ko.md#replacing-plugin-files)를 따르고 교체 전 설치 로그를 보관하세요. |
| Chrome cannot find manifest.json / 매니페스트를 찾을 수 없음 | Extract both the Actions artifact ZIP and the inner Chrome ZIP. Load the folder containing manifest.json, not the outer artifact or a ZIP. | Actions 산출물 ZIP과 내부 Chrome ZIP을 각각 해제하고 manifest.json이 바로 들어 있는 폴더를 로드하세요. |
| Old extension folder deleted or moved / 확장 폴더 삭제·이동 | Unpacked extensions need their files to remain at the same absolute path. Restore/update that folder and reload; if its ID changes, pair again. | 압축 해제 폴더의 절대 경로를 유지하고 갱신 후 새로고침하세요. ID가 바뀌면 다시 연결하세요. |
| Build version is unchanged or download expired / 같은 버전·다운로드 만료 | Development builds can share a version. Record the run URL and commit SHA; download a recent successful main run when artifacts expire. | 개발 빌드는 버전이 같을 수 있으므로 실행 URL과 커밋 SHA를 기록하세요. 산출물이 만료되면 최근 성공한 main 실행에서 받으세요. |

See the [English installation guide](installation.en.md#switching-installation-methods) / [한국어 설치 안내](installation.ko.md#switching-installation-methods) before replacing packages or switching to stores. Back up Stream Deck profiles and keep `%APPDATA%\MusicDeckBridge` for ordinary updates.

## Protocol compatibility / 통신 규약 호환성

Update the plugin or extension named in an incompatibility message. Existing credentials and port are retained; protocol mismatch does not require a new PIN. If compatibility information is invalid, update both components and check again. See the [protocol policy](protocol.md).

비호환 안내에 지정된 플러그인 또는 확장 프로그램을 업데이트하세요. 기존 인증정보와 포트는 유지되므로 규약 불일치 때문에 새 PIN을 발급할 필요는 없습니다. 호환성 정보 자체가 올바르지 않다는 안내라면 양쪽을 업데이트한 뒤 다시 확인하세요.

## Command warnings / 버튼 경고

Select any Music Deck Bridge key or dial and expand **Last Stream Deck error** under **Browser connection**. It shows the latest failure across paired browsers, including the browser, local time, action, error code and recovery steps. **Clear record** removes this entry. Restarting the plugin or removing or replacing the affected pairing also clears it.

The record turns gray when a later Stream Deck command confirms recovery in the same browser. A connection error can be resolved by another command. A page receiver error requires a working player control. A feature error requires the same command, including the direction of a volume adjustment. After a successful Play/Pause, Previous or Next command, the plugin waits up to five seconds for confirmed playback on the same page to clear an autoplay warning. Buffering can continue during this check. Pausing, changing players or sending another playback command ends the check. Popup commands and cancelled inputs do not count.

For a yellow triangle, select the exact key or dial that sent the command. Its own warning clears after a successful input on that control or when another key or dial confirms recovery in the same browser. Pairing and protocol warnings apply to all controls. On older builds, check the message below the PIN button in **Browser connection** or **Chrome connection**.

Music Deck Bridge의 아무 키나 다이얼을 선택하고 **브라우저 연결** 아래의 **최근 Stream Deck 오류**를 펼치세요. 연결된 모든 브라우저를 통틀어 가장 최근에 실패한 명령 한 건의 브라우저, 현지 시각, 액션, 오류 코드와 해결 방법을 확인할 수 있습니다. **기록 삭제**를 누르면 이 항목이 지워집니다. 해당 브라우저의 연결을 해제하거나 다시 페어링할 때, 플러그인을 재시작할 때도 초기화됩니다.

오류가 발생한 브라우저에서 복구를 확인하면 기록이 회색으로 바뀌고 **이후 정상 동작 확인**이 표시됩니다. 연결 오류는 다른 명령이 성공해도 복구로 판단합니다. 페이지 수신 오류는 플레이어 제어가 성공해야 하고, 기능 오류는 같은 명령이 성공해야 합니다. 볼륨 조절은 방향까지 일치해야 합니다. 자동 재생 차단의 경우 재생/일시정지·이전 곡·다음 곡 명령이 성공하면 최대 5초 동안 같은 페이지에서 실제 재생이 확인되기를 기다립니다. 버퍼링 중에는 계속 기다리며 일시정지, 플레이어 전환 또는 새 재생 명령이 감지되면 기존 확인을 종료합니다. 확장 팝업 명령과 취소된 입력은 제외합니다.

노란 삼각형이 표시된 키나 다이얼을 선택하면 해당 입력의 오류 안내도 볼 수 있습니다. 같은 키나 다이얼에서 명령이 성공하거나 다른 키나 다이얼로 같은 브라우저에서 복구가 확인되면 이 안내가 사라집니다. 연결 및 통신 규약 경고는 모든 키와 다이얼에 표시됩니다. 이전 빌드에서는 **브라우저 연결** 또는 **Chrome 연결** 영역의 PIN 발급 버튼 아래를 확인하세요.

| Code | English | 한국어 |
| --- | --- | --- |
| `pairing-required`, `authorization-lost` | Pair with a new PIN. | 새 PIN으로 다시 연결하세요. |
| `extension-unavailable`, `bridge-unavailable`, `browser-api-failed` | Check the paired browser profile, ports and extension permissions. | 연결한 Chrome 프로필·양쪽 포트·확장 권한을 확인하세요. |
| `player-not-ready` | Wait for usable player controls; sign in or select a song if needed. | 플레이어 조작부가 준비될 때까지 기다리고 필요하면 로그인하거나 곡을 선택하세요. |
| `receiver-unavailable` | The receiver stayed unavailable during navigation; refresh the player and retry. | 페이지 이동 중 수신기가 연결되지 않았습니다. 플레이어를 새로고침한 뒤 재시도하세요. |
| `delivery-uncertain` | Check the player before repeating: the original input may have executed. | 이미 실행됐을 수 있으므로 플레이어 상태를 확인한 뒤 다시 누르세요. |
| `playback-unconfirmed` | Input was dispatched, but playback/track change was not observed. Check the player before retrying. | 입력 후 재생·곡 변경을 확인하지 못했습니다. 플레이어 상태를 먼저 확인하세요. |
| `player-error` | Resolve the reported player/media error in YouTube Music. | YouTube Music에서 플레이어·미디어 오류를 확인하세요. |
| `autoplay-blocked` | Play once in YouTube Music. For a recurring first-play block, see the site settings below. | YouTube Music에서 직접 한 번 재생하세요. 첫 재생이 반복해서 차단되면 아래 사이트 설정을 확인하세요. |

If the first Play fails, expand the popup's autoplay help. An unconfirmed command alone does not prove blocking. The optional exception below can start sound as soon as a song opens. Music Deck Bridge never changes these settings.

첫 재생이 안 되면 팝업에서 자동 재생 안내를 펼쳐 보세요. 재생 미확인만으로는 차단 여부를 알 수 없습니다. 아래 예외를 허용하면 곡을 열자마자 소리가 날 수 있습니다. Music Deck Bridge는 이 설정을 변경하지 않습니다.

| Browser | Optional site exception | 사이트별 예외 설정 |
| --- | --- | --- |
| Edge | Open `edge://settings/content/mediaAutoplay` and add `https://music.youtube.com` to Allow. Remove that entry to undo. | 주소창에 `edge://settings/content/mediaAutoplay`를 입력한 뒤 허용 목록에 `https://music.youtube.com`만 추가하세요. 복원하려면 해당 항목을 제거하세요. |
| Firefox | At `music.youtube.com`, click the blocked autoplay icon in the address bar and choose [Allow Audio and Video](https://support.mozilla.org/en-US/kb/block-autoplay). Restore the previous value in the same menu. | `music.youtube.com` 주소창의 자동 재생 차단 아이콘에서 [오디오 및 비디오 허용](https://support.mozilla.org/ko/kb/block-autoplay)을 선택하세요. 같은 메뉴에서 이전 값으로 되돌릴 수 있습니다. |

For Previous, compare track identity and playback position separately. The site's control may restart the current song rather than select another one. At the beginning of a restored selection, an unchanged song/position can provide no observable transition; `playback-unconfirmed` then does not establish a dropped input or stopped playback. Compare the site's own control before changing delivery behavior; a first queue position alone does not prove the absence of playable history or rule out looping.

이전 곡은 곡 변경과 현재 곡 재시작을 구분해서 확인하세요. 사이트의 이전 곡 버튼이 다른 곡으로 이동하지 않고 현재 곡 처음으로 돌아갈 수 있습니다. 복원된 곡의 시작 지점에서는 곡·위치가 그대로여서 동작을 관찰하지 못할 수 있으며, 이때 `playback-unconfirmed`만으로 입력 누락이나 재생 중단을 단정할 수 없습니다. 사이트 버튼의 동작도 비교하세요. 재생목록의 첫 위치라는 사실만으로 재생 가능한 이전 기록이 없거나 반복 재생이 꺼졌다고 확정하지는 않습니다.

<a id="development-playback-diagnostics--개발-빌드-재생-진단"></a>

### Playback diagnostics / 재생 진단

In 1.5.0-dev, check `bridge.playlistStage` for a playlist command rejected with `player-changed`. `conflict` means a different or unidentified song was playing in another tab. `tab` and `track` indicate a mismatch with the captured player. Other values identify the last check or operation reached. A toggle that only refreshes **?** does not record a failure.

1.5.0-dev에서 재생목록 명령이 `player-changed`로 중단되면 `bridge.playlistStage`를 확인하세요. `conflict`는 다른 탭에서 다른 곡이나 식별할 수 없는 곡이 재생 중인 경우입니다. `tab`과 `track`은 각각 입력 당시의 탭 또는 곡 정보와 일치하지 않았음을 뜻합니다. 그 외 값은 마지막으로 실행한 단계를 나타냅니다. **?** 상태에서 조회만 한 토글 입력은 오류로 기록되지 않습니다.

On 1.4.0 or later, reproduce one failed action, then choose **Copy diagnostics** in the extension popup. If clipboard access fails, copy the selected text. Share it with the action name and browser version. `bridge` and `standalone` show the last retained failure on each path. Check `ageSeconds` and `command` before drawing conclusions. A null entry can mean that the error occurred before dispatch or that the background context restarted.

1.4.0 이상에서 실패하는 버튼을 한 번 누른 뒤 확장 프로그램 팝업의 **진단 정보 복사**를 선택하세요. 자동 복사가 차단되면 표시된 내용을 직접 복사하세요. 해당 버튼 이름과 브라우저 버전을 함께 알려 주세요. `bridge`는 플러그인 경유, `standalone`은 확장 단독 경로의 마지막 실패입니다. `ageSeconds`와 `command`로 방금 발생한 오류인지 확인하세요. 명령이 전달되기 전에 실패했거나 백그라운드가 재시작되면 기록이 없을 수 있습니다.

In development builds, copy with the current song’s menu open. Only inspect **Save to playlist** if its chooser is already open. Invoking Save can change a playlist immediately. Under `currentPlayer.playlist`, `saveTarget` compares the menu item with the player (English and Korean labels). Compare visible rows (`options`), entries supplied to the chooser (`listedOptions`) and rows matched uniquely by ID (`linkedOptions`). A null count means unavailable. Focus changes may close a menu before capture. Zero `membershipSignals` leaves membership unknown. The report omits names and IDs.

On a playlist page, `pageLinked` compares the page ID with the chooser. Scroll to the last loaded row and copy again. Compare the header total (`declaredTracks`), loaded tracks (`modelTracks`) and rendered rows (`trackRows`). Of the rendered rows, `identifiedTracks` have unambiguous IDs. `repeatedTrackIds` counts distinct IDs seen more than once. Under `coverage`, `partial` indicates missing rows or a continuation marker. `aligned` means the counts and ordered video IDs agree locally. `unknown` means the evidence is inconclusive. Compare `modelTrackMatches` and `currentTrackMatches` for the current song. Zero matches cannot rule out an unloaded track.

`pageHidden` records whether the page was hidden. `scanMs` measures inspection of loaded rows only. If `scanStopped` shows `timeout` (500 ms budget) or `size` (5,000-row limit), the probe omits incomplete counts.

개발 빌드에서는 현재 곡 메뉴를 연 상태에서 **진단 정보 복사**를 누르세요. **재생목록에 저장**은 즉시 저장될 수 있으니 선택창이 이미 열려 있을 때만 확인하세요. `currentPlayer.playlist`의 `saveTarget`은 저장 메뉴의 대상과 현재 곡을 비교합니다(한국어·영어). 선택창에서는 표시된 행 수(`options`), 선택창이 받은 목록 수(`listedOptions`), ID가 일대일로 일치한 행 수(`linkedOptions`)를 비교하세요. 측정할 수 없는 값은 `null`이며 초점 이동으로 메뉴가 닫히면 감지되지 않을 수 있습니다. `membershipSignals`가 0이면 등록 여부를 알 수 없습니다. 진단 결과에 이름과 ID는 포함되지 않습니다.

재생목록 페이지에서 `pageLinked`는 페이지 ID와 선택창을 비교합니다. 마지막 행까지 스크롤한 뒤 다시 복사해 총곡 수(`declaredTracks`), 불러온 곡 수(`modelTracks`), 표시된 행 수(`trackRows`)를 비교하세요. `identifiedTracks`는 ID를 식별한 행 수이고 `repeatedTrackIds`는 두 번 이상 나타난 ID의 종류 수입니다. `coverage`가 `partial`이면 행이 부족하거나 다음 묶음 표시가 있습니다. `aligned`는 페이지에서 곡 수와 동영상 ID 순서가 일치한다는 뜻이고, `unknown`은 판정할 수 없는 경우입니다. 현재 곡과 일치하는 항목이 데이터(`modelTrackMatches`)와 화면(`currentTrackMatches`)에 모두 0개여도 아직 불러오지 않은 행에 같은 곡이 있을 수 있습니다.

`pageHidden`은 페이지가 숨겨져 있었는지 나타냅니다. `scanMs`는 이미 불러온 행의 검사 시간입니다. `scanStopped`가 `timeout`(500ms 제한)이나 `size`(5,000행 제한)이면 불완전한 집계는 제공하지 않습니다.

Copy while the problem is visible. `currentPlayer` describes the displayed Music tab at copy time, which may differ from the earlier failure. It includes the bar type, available controls and API methods. A null snapshot means the tab could not be inspected. If the layout is `compact`, widen the Music window and check which controls return.

문제가 보이는 상태에서 복사하세요. `currentPlayer`에는 복사 시점에 팝업에 표시된 Music 탭의 재생바 종류, 버튼 상태, API 지원 여부가 담깁니다. 앞선 오류 발생 시점과 다를 수 있으며, 탭을 확인할 수 없으면 `null`입니다. 레이아웃이 `compact`라면 Music 창을 넓힌 뒤 어떤 버튼이 다시 나타나는지 확인하세요.

`hostPermissions` shows the grants **when you copy the report**. `music` covers `music.youtube.com` and `bridge` covers `127.0.0.1`. Values are `true` (granted), `false` (withheld) or `null` (unknown). A working bridge can report `false`. If the connection also fails, check that Stream Deck is running, both ports match and the extension has access to the local address.

`hostPermissions`는 **진단 정보를 복사한 시점**의 권한입니다. `music`은 `music.youtube.com`, `bridge`는 `127.0.0.1`에 해당합니다. 값은 `true`(허용), `false`(미허용), `null`(확인 불가)입니다. `bridge`가 `false`여도 통신이 가능할 수 있습니다. 연결도 실패한다면 Stream Deck 실행 여부, 양쪽 포트 일치 여부, 확장 프로그램의 로컬 주소 접근 권한을 확인하세요.

Both stable and development builds retain the latest supported playback failure in the extension worker. The record survives successful commands until the worker restarts.

정식 빌드와 개발 빌드 모두 지원하는 재생 실패의 마지막 진단 기록을 확장 프로그램 워커에 보관합니다. 명령이 나중에 성공해도 워커가 재시작되기 전까지 기록이 남습니다.

| Step | English | 한국어 |
| --- | --- | --- |
| 1 | Open `chrome://extensions`, enable Developer mode and open Music Deck Bridge's **service worker** inspector. | `chrome://extensions`에서 개발자 모드를 켜고 Music Deck Bridge의 **서비스 워커** 검사를 엽니다. |
| 2 | Reproduce the action and copy the `Music Deck Bridge playback diagnostic:` line from **Console**. If reproducing requires Chrome to close, open the inspector after Chrome reopens. | 동작을 재현하고 **Console**에서 `Music Deck Bridge playback diagnostic:` 줄을 복사합니다. Chrome을 닫아야 재현된다면 다시 열린 뒤 검사 창을 엽니다. |

With both components on a development build, run `JSON.stringify(browserChannel.playbackTrace, null, 2)` in **Console** for Play/Pause tracing. Match each `id` to the `Playback trace` entries in the plugin log. The worker keeps up to 48 entries.

두 구성요소가 모두 개발 빌드라면 **Console**에서 `JSON.stringify(browserChannel.playbackTrace, null, 2)`를 실행해 재생·일시정지 입력을 추적합니다. 각 `id`를 플러그인 로그의 `Playback trace`와 비교합니다. 워커에는 최대 48개 항목이 남습니다.

If the line is no longer visible, the read-only console expression `JSON.stringify(browserChannel.lastFailure, null, 2)` displays the retained record. `null` means no retained failure in this worker. Only fixed phase/source names, bounded numbers and booleans are recorded; account/track data, URLs, PINs/tokens and raw exception messages/stacks are excluded. `source` identifies the numeric code's namespace: `site-event` is a player event, `media` an HTML media error, and `exception` a script exception. These are evidence for diagnosis, not a cause or repair by themselves.

The `inputState`, `inputApiReady`, `inputMediaReady` and `inputHasTrack` fields capture the most recent playback control immediately before dispatch. Their counterparts without `input` describe the failure observation; a site error may already have cleared the track/media by then. Null input fields mean no control was dispatched.

`inputAction` distinguishes Play and Pause button clicks (`play-button` and `pause-button`), explicit Play and Pause API calls, and navigation clicks. `inputApi` identifies the player-bar or movie-player object. Compare `inputMediaPaused` and `mediaPaused` with the site API states when the reports disagree. `inputUserActive` and `inputUserEverActive` record transient/sticky user activation at dispatch; null means unavailable or no dispatch. Absence of activation alone does not establish autoplay blocking. For a Console comparison, control DevTools' [Treat code evaluation as user action](https://developer.chrome.com/docs/devtools/settings/preferences#console) setting: it can make a manual API call differ from automatic extension execution.

`phase: result` with `missing-result`, `script-execution` or `result-transport` identifies a failure reading the command outcome. `phase: confirm` with `observation` identifies a player state that did not reach the requested outcome in time.

`startupAttempts` counts explicit API requests in the most recent eligible UNSTARTED playback-recovery sequence (0–4), either before navigation or on its observed destination. Zero means no such sequence was armed; an ordinary one-shot Play may still have been sent. Navigation clicks and ordinary playback requests are not counted. Recovery ends on progress, changed selection/player, errors or superseding playback intent and never repeats a toggle/navigation click.

로그가 보이지 않으면 읽기 전용 Console 명령 `JSON.stringify(browserChannel.lastFailure, null, 2)`로 남아 있는 기록을 확인할 수 있습니다. `null`은 현재 워커에 실패 기록이 없다는 뜻입니다. 기록에는 정해진 단계·출처 이름, 제한된 숫자와 참/거짓 값만 포함되며 계정·곡 정보, URL, PIN·토큰, 원본 예외 메시지·스택은 포함하지 않습니다. `source`의 `site-event`는 플레이어 이벤트, `media`는 미디어 오류, `exception`은 스크립트 예외입니다. 이 정보 자체만으로 원인이나 해결을 확정하지 않습니다.

`inputState`, `inputApiReady`, `inputMediaReady`, `inputMediaPaused`, `inputHasTrack`은 마지막 재생 제어 호출 직전의 상태입니다. `input`이 없는 대응 필드는 실패를 관찰한 시점의 상태이며, 사이트 오류로 곡·미디어가 이미 사라졌을 수 있습니다. 제어 호출이 없으면 `input` 필드는 `null`입니다. `phase: result`는 명령 결과를 읽는 단계, `phase: confirm`은 플레이어 상태를 확인하는 단계입니다.

`inputAction`은 재생 버튼(`play-button`), 일시정지 버튼(`pause-button`), 재생 및 일시정지 API 호출, 곡 이동 버튼을 구분합니다. `inputApi`는 사용한 플레이어 객체를 나타냅니다. `inputUserActive`, `inputUserEverActive`는 호출 시점의 일시적·누적 사용자 활성화 상태이며, 확인할 수 없거나 호출이 없으면 `null`입니다. 활성화가 없다는 사실만으로 자동 재생 차단을 확정하지 않습니다. Console에서 비교할 때는 **Treat code evaluation as user action** 설정도 통제해야 합니다. 이 설정으로 수동 API 실행과 확장 프로그램의 자동 실행 조건이 달라질 수 있습니다.

`startupAttempts`는 가장 최근 미시작 상태 재생 복구의 API 요청 횟수(0~4)입니다. 곡 이동 전 초기화나 이동이 확인된 곡의 재생 복구에 적용됩니다. `0`은 해당 복구가 시작되지 않았다는 뜻이며, 일반적인 1회 재생 요청은 보냈을 수 있습니다. 곡 이동 클릭이나 일반 재생 요청은 횟수에 포함하지 않습니다. 상태 진행, 곡·플레이어 변경, 오류, 후속 재생 제어가 확인되면 복구를 중단하며 토글·곡 이동 클릭은 반복하지 않습니다.

`button` reports `missing`, `hidden`, `disabled` or `enabled`. `buttonCount` counts candidates up to 100. `queue` distinguishes `ready`, `empty`, `error` and `unknown`. An absent queue API yields `unknown` and does not block startup by itself. `readinessRetries` counts waits for readiness in the player or retries of an undelivered input in the worker. These counts are separate from `startupAttempts`. A null field means no observation was available.

`button`은 관측한 버튼 상태(없음·숨김·비활성·활성), `buttonCount`는 찾은 버튼 수(최대 100), `queue`는 대기열 상태(준비·비어 있음·조회 오류·확인 불가), `readinessRetries`는 플레이어 준비를 다시 기다린 횟수 또는 워커에서 입력 전달을 재시도한 횟수입니다. 재생 요청 횟수인 `startupAttempts`와 구분하세요. 관측 정보가 없으면 `null`입니다.

The plugin leaves Chrome's autoplay and security settings unchanged. See Chrome's [autoplay policy](https://developer.chrome.com/blog/autoplay/).

플러그인은 Chrome의 자동 재생·보안 설정을 변경하지 않습니다.

## Installation logs / 설치 로그

Before retrying a rejected installation / 설치 재시도 전:

| Step | English | 한국어 |
| --- | --- | --- |
| 1 | Save `%APPDATA%\Elgato\StreamDeck\logs\StreamDeck*.log`, matching JSON logs and the plugin's `logs` folder if present. | 같은 경로의 호스트 로그·대응 JSON 로그와 플러그인 `logs` 폴더가 있으면 보관하세요. |
| 2 | Record the error time, actual installed version and package source/checksum. | 오류 시각·실제 설치 버전·패키지 출처·체크섬을 기록하세요. |
| 3 | Back up profiles, `%APPDATA%\MusicDeckBridge` and plugin files, then follow [recovery](installation.en.md#replacing-plugin-files). | 프로필·인증/포트·플러그인 파일을 백업한 뒤 [복구 절차](installation.ko.md#replacing-plugin-files)를 따르세요. |
| 4 | If moving the stopped plugin folder is denied, close windows/terminals using it and inspect open handles/permissions. Keep the Chrome path/ID. | 폴더 이동이 거부되면 해당 폴더를 쓰는 창·터미널을 닫고 핸들·권한을 확인하세요. Chrome 경로·ID는 유지합니다. |

SDK logs in the installed plugin's `logs` directory include command failure codes. Host logs can contain device and account identifiers; review and redact them before sharing.

설치된 플러그인의 `logs` 폴더에는 명령 실패 코드가 기록됩니다. 호스트 로그에는 장치·계정 식별 정보가 포함될 수 있으므로 검토하고 가린 뒤 공유하세요.

## Bug reports / 오류 보고

Include OS, browser, plugin and extension, Stream Deck software/device versions, tab versus installed app, steps, expected/actual behavior and redacted diagnostics. Use [SECURITY.md](../SECURITY.md) for private vulnerability reports.

운영체제·브라우저·플러그인·확장 프로그램·Stream Deck 소프트웨어·장치 버전, 탭 또는 설치형 앱 여부, 재현 절차, 예상·실제 결과와 가린 로그를 포함하세요. 보안 취약점은 [비공개 신고 경로](../SECURITY.md)를 사용합니다.
