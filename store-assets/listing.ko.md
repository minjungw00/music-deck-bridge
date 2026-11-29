# 스토어 등록 권한과 개인정보

[English](listing.en.md) · [1.3.0 문안과 이미지](drafts/v1.3.0/README.md) · [실제 제출 설명문](../docs/verification/stores.md#submitted-description-history)

## 권한 설명

| 권한 또는 호스트 | 사용 목적 |
| --- | --- |
| `storage` | 연결 토큰, 브리지 포트, 마지막 곡 기록 한 개를 Chrome 프로필에 로컬로 저장합니다. |
| `scripting` | Chrome 시작이나 확장 프로그램 업데이트 후 스크립트를 복원합니다. YouTube Music 페이지에서 플레이어 상태를 읽고 조작을 수행한 뒤 결과를 확인합니다. |
| `alarms` | 플레이어 스크립트와 브라우저 명령 연결을 주기적으로 복원합니다. |
| `https://music.youtube.com/*` | YouTube Music 탭을 찾고 곡과 플레이어 상태를 읽으며 재생과 평가를 제어합니다. |
| `http://127.0.0.1/*` | 같은 컴퓨터의 Stream Deck 플러그인에 설정한 포트로 접속합니다. |

## 제출 링크 및 개인정보 확인

프로젝트·지원·개인정보 항목에는 아래 URL을 사용합니다. 동반 구성요소 링크는 제출할 버전의 문안을 따릅니다.

- [프로젝트·설치 안내](https://github.com/minjungw00/music-deck-bridge)
- [지원](https://github.com/minjungw00/music-deck-bridge/issues)
- [개인정보 처리방침](https://github.com/minjungw00/music-deck-bridge/blob/main/PRIVACY.md)

개인정보 양식은 업로드한 빌드를 기준으로 작성합니다. 마지막 곡의 로컬 저장과 허용된 외부 앨범 이미지 서버로 보내는 요청을 반영합니다. [프로젝트 개인정보 처리방침](../PRIVACY.md) · [Chrome 개인정보 양식](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
