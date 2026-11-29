# 1.3.0 스토어 제출 자료

Chrome 상세 설명은 제품 UI와 동일한 8개 로케일로 준비했습니다. Elgato에는 영어 제품 설명과 별도 What's new 문안을 사용합니다. [Chrome 상세 설명 현지화 안내](https://developer.chrome.com/docs/webstore/cws-dashboard-listing#localize-your-listing) · [Elgato 제품 설명 기준](https://docs.elgato.com/guidelines/products/#description)

| 로케일 | Chrome 상세 설명 | 팝업 스크린샷 |
| --- | --- | --- |
| `en` | [English](chrome-en.txt) | [1280 × 800 PNG](chrome-screenshot-en-1280x800.png) |
| `ko` | [한국어](chrome-ko.txt) | [1280 × 800 PNG](chrome-screenshot-ko-1280x800.png) |
| `zh_CN` | [简体中文](chrome-zh_CN.txt) |  |
| `zh_TW` | [繁體中文](chrome-zh_TW.txt) |  |
| `ja` | [日本語](chrome-ja.txt) |  |
| `es` | [Español](chrome-es.txt) |  |
| `fr` | [Français](chrome-fr.txt) |  |
| `de` | [Deutsch](chrome-de.txt) |  |

Elgato Maker Console에는 [제품 설명](elgato-en.txt)과 [What's new](elgato-whats-new.en.txt)를 각각 입력합니다. 설명 길이는 LF 기준 1,130자입니다.

Chrome 이미지 두 장은 `394b941`과 동일한 제품 소스의 임시 1.3.0 출시 빌드에 샘플 곡을 표시한 결과입니다. 320 × 551 픽셀의 팝업을 배율 1에서 캡처해 내보냈고, 앨범 이미지 영역에는 프로젝트 아이콘을 넣었습니다. [Chrome 스크린샷 기준](https://developer.chrome.com/docs/webstore/images#screenshots)

## 스토어별 소개 이미지

Elgato용 영어 PNG는 `9b866cd`에서 확정한 1920 × 960 이미지입니다. Stream Deck +는 앱 프로필 캡처에 투명 터치 스트립 아이콘을 반영했고, MK.2와 XL은 각 기기의 키 배열에 맞춘 프로필 예시입니다. 제품 아이콘은 288 × 288 PNG를 사용합니다. [Elgato 갤러리 기준](https://docs.elgato.com/guidelines/products/#gallery) · [제품 아이콘](../../elgato/listing/app-icon-288.png) · [이미지 출처](../../../docs/verification/media.md#november-28-revised-130-elgato-gallery)

Chrome용 영어 PNG는 같은 구도를 1280 × 640으로 비례 축소하고, 배경을 위아래 80픽셀씩 이어 1280 × 800으로 만든 결과입니다. Chrome은 스크린샷을 최대 다섯 장까지 받습니다. 위 표의 언어별 팝업 스크린샷은 목록에 추가할 때 해당 언어의 소개 이미지 중 하나와 교체합니다. [Chrome 스크린샷 기준](https://developer.chrome.com/docs/webstore/images#screenshots)

| 내용 | Elgato Marketplace · 1920 × 960 | Chrome 웹 스토어 · 1280 × 800 |
| --- | --- | --- |
| **제품 소개.** Stream Deck 플러그인과 Chrome 확장 프로그램을 `+`로 묶고 `→`로 YouTube Music과 연결합니다. 볼륨 다이얼과 현재 곡 다이얼에 같은 스타일로 **YouTube Music**을 표시합니다. | [Elgato PNG](elgato-gallery-01-overview-1920x960.png) | [Chrome PNG](chrome-gallery-01-overview-1280x800.png) |
| **Stream Deck 키 기능.** MK.2와 Stream Deck +의 프로필을 나란히 배치해 재생, 반복·셔플, 볼륨·평가 매핑과 두 다이얼의 터치 스트립을 보여줍니다. | [Elgato PNG](elgato-gallery-02-controls-1920x960.png) | [Chrome PNG](chrome-gallery-02-controls-1280x800.png) |
| **연결 방법.** Stream Deck과 Chrome 확장의 설정 화면에 여백을 두어 예시 PIN, 로컬 서버 포트와 버튼이 모두 보이도록 했습니다. 마지막에 YouTube Music 브라우저를 보여줍니다. | [Elgato PNG](elgato-gallery-03-connection-1920x960.png) | [Chrome PNG](chrome-gallery-03-connection-1280x800.png) |
| **Chrome 단독 제어.** 확장 팝업과 YouTube Music 브라우저를 함께 보여줍니다. | [Elgato PNG](elgato-gallery-04-chrome-1920x960.png) | [Chrome PNG](chrome-gallery-04-chrome-1280x800.png) |
| **연결 앨범 이미지.** MK.2와 XL에서 선택한 키에 앨범 이미지를 연결하고, 다른 키에는 재생·볼륨 등의 동작 아이콘을 표시하거나 비워 둡니다. | [Elgato PNG](elgato-gallery-05-linked-artwork-1920x960.png) | [Chrome PNG](chrome-gallery-05-linked-artwork-1280x800.png) |

## 제출 파일 및 개인정보

Elgato의 **Related Download**에는 영어 설명에 있는 Chrome 웹 스토어 링크를 사용합니다. **Setup Guide**에는 영어 설치 안내를 사용합니다. [영어 설치 안내](https://github.com/minjungw00/music-deck-bridge/blob/main/docs/installation.en.md) · [지원·개인정보 링크](../../listing.ko.md#제출-링크-및-개인정보-확인)

Chrome의 권한 및 호스트 범위는 1.2.0과 동일합니다. 개인정보 양식은 이번 버전이 마지막 곡 한 개와 플레이어 상태를 로컬에 보존하고 Google·YouTube 이미지 서버에서 앨범 이미지를 가져오는 동작을 반영해야 합니다. [개인정보 처리방침](../../../PRIVACY.md)

제출용 정식 파일은 [Chrome ZIP](https://github.com/minjungw00/music-deck-bridge/releases/download/v1.3.0/music-deck-bridge-chrome-1.3.0.zip)과 [Stream Deck 설치 파일](https://github.com/minjungw00/music-deck-bridge/releases/download/v1.3.0/io.github.minjungw00.musicdeckbridge.streamDeckPlugin)입니다. 공개 파일은 [SHA-256 목록](https://github.com/minjungw00/music-deck-bridge/releases/download/v1.3.0/SHA256SUMS.txt)과 대조했습니다. 실제 제출과 Console 처리 결과는 [스토어 검증 기록](../../../docs/verification/stores.md)과 [Maker Console 처리본 기록](../../../docs/verification/marketplace-drm.md)에 남깁니다.
