# Music Deck Bridge 1.4.1 update notes

Draft copy for the update from 1.4.0. Use the [changelog](../../../CHANGELOG.md) for the complete patch history. If a store still distributes an earlier version, include the intervening changes relevant to that store. See [release readiness](../../../docs/release-readiness.md) for verification status.

## Browser extension

### English

Fixes an issue where the song and artwork appeared but playback controls were unavailable on YouTube Music's new player bar. Improves volume and mute across layouts, checks ratings against the original song and handles Repeat and Shuffle more reliably in narrow or minimized windows. Copy diagnostics now includes the player layout and available controls. If a control is missing, try widening the Music window.

### 한국어

YouTube Music의 새 재생바에서 곡 정보와 앨범 이미지는 표시되지만 재생 버튼이 비활성화되는 문제를 수정했습니다. 화면 크기가 달라져도 음량과 음소거 상태를 유지하도록 개선했습니다. 곡이 바뀔 때는 원래 곡을 기준으로 좋아요와 싫어요를 확인합니다. 좁거나 최소화된 창에서는 반복과 셔플을 더 안정적으로 처리합니다. 진단 정보 복사에 재생바 유형과 사용 가능한 버튼 정보가 추가됐습니다. 일부 버튼이 표시되지 않으면 YouTube Music 창을 넓혀 보세요.

## Stream Deck plugin

### English

Reduces unnecessary idle warnings when YouTube Music is paused in the background. The plugin still checks for stale player information before sending commands. Update the companion browser extension as well for support for the new YouTube Music player bar.

### 한국어

백그라운드에서 YouTube Music을 일시정지했을 때 불필요한 유휴 안내가 나타나는 현상을 줄였습니다. 명령 실행 전에는 기존과 동일하게 플레이어 정보가 최신인지 확인합니다. YouTube Music의 새 재생바를 사용하려면 브라우저 확장 프로그램도 함께 업데이트해 주세요.
