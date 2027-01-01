# 설치 안내

[English](installation.en.md) · [문제 해결](troubleshooting.md)

**브라우저 팝업**은 확장 프로그램만 설치해도 사용할 수 있습니다. **Stream Deck**으로 제어하려면 같은 Windows PC에 플러그인과 확장 프로그램을 설치하고 [PIN으로 연결](#pairing)하세요. 배포 패키지를 설치할 때는 별도 개발 도구가 필요 없습니다.

스토어에서 업데이트를 받으려면 [공식 스토어](#method-1-official-stores)를, 1.4.1의 여러 브라우저 연결 기능이나 서명된 Firefox 확장을 사용하려면 [GitHub Releases](#method-2-github-releases)를 선택하세요. [재생목록 기능](#playlists)은 Actions 또는 소스에서 받은 **1.5.0-dev**에서 사용할 수 있습니다. [배포 경로별 버전 보기](release-readiness.md)

- [요구사항](#requirements)
- [방법 1: 공식 스토어](#method-1-official-stores)
- [방법 2: GitHub Releases](#method-2-github-releases)
- [방법 3: GitHub Actions](#method-3-github-actions)
- [방법 4: 소스에서 빌드](#method-4-build-from-source)
- [PIN 연결](#pairing)
- [버튼과 화면 설정](#controls-and-display)
- [1.5.0-dev 재생목록 설정](#playlists)
- [업데이트](#updating)
- [설치 경로 전환](#switching-installation-methods)
- [삭제 및 초기화](#uninstalling)

<a id="requirements"></a>

## 요구사항

| 구성요소 | 요구사항 |
| --- | --- |
| Windows | 10 / 11 |
| Google Chrome | 116 이상 |
| 다른 브라우저 | Edge, Brave, Vivaldi, Opera는 Chromium ZIP 사용, Firefox 142 이상은 서명된 XPI 사용 |
| Stream Deck 소프트웨어 | 7.1 이상; 플러그인용 Node.js 24 런타임 포함 |
| 장치 | 버튼 액션은 Stream Deck 키 모델 대상; 다이얼은 Stream Deck + 필요 |

<a id="method-4-official-stores"></a>
<a id="방법-4-공식-스토어"></a>
<a id="method-1-official-stores"></a>

## 방법 1: 공식 스토어

일반 사용자에게 권장하는 방법입니다. 각 공식 스토어에서 두 구성요소를 모두 설치하세요.

| 구성요소 | 배포 경로 | 설치 방법 |
| --- | --- | --- |
| Stream Deck 플러그인 | [Elgato Marketplace](https://marketplace.elgato.com/product/music-deck-bridge-044e81d9-9671-4277-bcb9-ce8b6d38c3fd) | 제품 페이지를 열고 Stream Deck의 설치 절차 진행 |
| Chrome 확장 프로그램 | [Chrome 웹 스토어](https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca) | 제품 페이지에서 **Chrome에 추가**를 누르고 설치 확인 |

설치 후 [PIN으로 연결](#pairing)하세요. 플러그인은 하나만 설치하고 브라우저마다 프로필 하나에서만 확장 프로그램을 활성화하세요. 기존 압축 해제 설치판이 있다면 [설치 경로 전환](#switching-installation-methods)을 참고하세요.

<a id="method-1-github-releases"></a>
<a id="방법-1-github-releases"></a>
<a id="method-2-github-releases"></a>

## 방법 2: GitHub Releases

[같은 안정 릴리스](https://github.com/minjungw00/music-deck-bridge/releases/latest)에서 필요한 패키지를 받고 [해시를 확인](#verify-downloaded-files)하세요. 자동 생성된 **Source code** 파일은 설치에 필요하지 않습니다.

1. Stream Deck을 사용한다면 `io.github.minjungw00.musicdeckbridge.streamDeckPlugin`을 더블클릭해 설치하고 액션 목록에서 **Music Deck Bridge**를 확인하세요.
2. 브라우저에 맞는 확장 프로그램을 설치하세요.
   - **Chrome, Edge, Brave, Vivaldi, Opera** — `music-deck-bridge-chrome-<version>.zip`을 `%LOCALAPPDATA%\MusicDeckBridge\chrome-extension` 같은 고정 폴더에 압축 해제하세요. 브라우저의 확장 프로그램 관리 화면(예: `chrome://extensions`, `edge://extensions`)에서 **개발자 모드**를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 선택하세요. `manifest.json`이 바로 들어 있는 폴더를 선택하고 설치 후에도 폴더를 유지하세요.
   - **Firefox 142 이상** — `about:addons`의 톱니바퀴 메뉴에서 **파일에서 부가 기능 설치**를 선택하고 서명된 `music-deck-bridge-firefox-<version>.xpi`를 여세요. YouTube Music 사이트 접근을 항상 허용하세요.
3. YouTube Music을 열고 팝업을 확인하세요. Stream Deck을 사용한다면 [PIN으로 연결](#pairing)하세요.

<a id="method-2-github-actions"></a>
<a id="방법-2-github-actions"></a>
<a id="method-3-github-actions"></a>

## 방법 3: GitHub Actions

개발 빌드는 불안정할 수 있습니다. 다운로드하려면 GitHub 로그인이 필요하며 산출물은 만료될 수 있습니다.

1. [CI 실행 목록](https://github.com/minjungw00/music-deck-bridge/actions/workflows/ci.yml)에서 Windows와 Ubuntu 작업을 모두 통과한 `main` 실행을 선택하세요. **Artifacts**에서 `music-deck-bridge-dev-windows-<commit-sha>`를 받으세요.
2. 바깥쪽 ZIP을 풀고 `BUILD-INFO.json`에서 `refs/heads/main`과 원하는 커밋인지 확인하세요. 오류 보고를 위해 이 파일을 보관하고 [해시를 확인](#verify-downloaded-files)하세요.
3. 같은 실행의 플러그인과 확장 프로그램을 사용하세요. Chromium 계열은 **내부 Chrome ZIP**을 [릴리스 설치 방법](#method-2-github-releases)에 따라 설치하세요. Firefox ZIP은 **서명되지 않은 시험용**입니다. 별도 시험 프로필에서 [임시로 로드](development.md#browser-development-builds)하세요. Firefox를 재시작하면 임시 설치가 종료됩니다.
4. [PIN 연결](#pairing) 후 재생을 확인하세요. 개발 빌드는 수동으로 업데이트합니다. 커밋이 달라도 버전이 같을 수 있습니다. 같은 버전의 플러그인은 [백업 후 파일 교체](#replacing-plugin-files)를 이용하세요. 압축 해제한 확장은 기존 폴더의 파일 전체를 갱신하고 다시 로드하세요.

<a id="method-3-build-from-source"></a>
<a id="방법-3-소스에서-빌드"></a>
<a id="method-4-build-from-source"></a>

## 방법 4: 소스에서 빌드

개발자·기여자용입니다. Git, **Node.js 24와 npm**을 설치한 뒤 실행합니다.

```sh
git clone https://github.com/minjungw00/music-deck-bridge.git
cd music-deck-bridge
npm ci --ignore-scripts
npm run build:player
npm run build:plugin
```

플레이어 스크립트와 플러그인 번들 `bin/plugin.js`를 생성합니다. 아래 Chromium과 플러그인 수동 설치 과정에는 Python이 필요하지 않습니다. Firefox는 [패키지를 만든 뒤](#소스에서-설치-패키지-만들기) 임시로 로드하세요.

1. 시스템 트레이 메뉴에서 Stream Deck을 완전히 종료합니다. 창만 닫으면 계속 실행될 수 있습니다. 기존 플러그인 폴더는 교체 전에 Plugins 디렉터리 밖에 백업하세요.
2. `streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin` 폴더 전체를 `%APPDATA%\Elgato\StreamDeck\Plugins`에 복사합니다. 파일 탐색기 주소 표시줄에 경로를 붙여넣을 수 있으며, `%APPDATA%`는 사용자 로밍 앱 데이터 폴더입니다. 설치 후 매니페스트 위치는 다음과 같아야 합니다.

   ```text
   %APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin\manifest.json
   ```

3. 저장소 루트의 `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `PRIVACY.md`를 설치된 플러그인 폴더에 복사한 뒤 Stream Deck을 다시 실행합니다.
4. Chromium 계열은 확장 프로그램 관리 화면에서 **개발자 모드**를 켜고 **압축해제된 확장 프로그램을 로드합니다**로 저장소의 `chrome-extension/` 폴더를 선택합니다. 폴더 안에 `manifest.json`이 있어야 합니다.
5. [PIN 연결](#pairing)을 수행합니다.

### 소스에서 설치 패키지 만들기

설치 패키지를 직접 만들려면 **Python 3.10 이상**(`python3`, `python`, Windows `py`)도 설치하고 다음을 실행합니다.

```sh
npm run build:streamdeck
npm run build:chrome
npm run build:firefox
```

패키지는 `dist/`에 생성됩니다. Firefox ZIP은 [임시 로드](development.md#browser-development-builds)용입니다. 검사와 패키징에 관한 자세한 내용은 [개발 안내](development.md)를 참고하세요.

<a id="pairing"></a>

## PIN 연결

1. Stream Deck에 Music Deck Bridge 버튼이나 다이얼을 배치하고 액션 설정에서 **PIN 생성**을 누르세요.
2. YouTube Music을 사용할 브라우저에서 확장 팝업의 **Stream Deck 연결 설정**을 펼치세요. 포트를 변경했다면 먼저 양쪽을 맞춘 뒤 6자리 PIN을 입력하고 **연결**을 누르세요. PIN은 10분 안에 한 번만 사용할 수 있습니다.
3. [YouTube Music](https://music.youtube.com/)에서 곡을 재생하세요. 등록된 브라우저와 연결 상태를 확인하고 Stream Deck에서 재생·일시정지와 음소거를 시험하세요. 팝업만 작동하면 [연결과 사이트 접근 권한](troubleshooting.md#connection-and-pairing--연결과-pin)을 확인하세요.

### 여러 브라우저 사용하기

양쪽 모두 1.4.1 이상이면 PIN 연결 시 브라우저를 자동으로 감지합니다. 브라우저마다 새 PIN을 발급하세요. 기존 연결과 저장된 곡을 교체할 때만 **브라우저 직접 지정**을 사용하세요.

액션 설정의 **제어 대상**은 모든 키와 다이얼에 적용되고 재시작해도 유지됩니다. 새 브라우저를 추가하거나 **설치 안내**를 열거나 대상 브라우저를 닫아도 바뀌지 않습니다. 대상의 연결을 해제하면 남은 브라우저 중 먼저 등록한 브라우저가 선택됩니다.

### 확장 프로그램 팝업

팝업은 Stream Deck의 연결 상태나 제어 대상과 관계없이 해당 브라우저를 제어합니다. **YouTube Music 열기**는 선택된 플레이어로 이동하거나 새 탭을 엽니다. 일반 탭과 설치형 앱이 함께 열려 있으면 앱을 우선합니다. 브라우저에서 사이트 접근을 허용하세요. Firefox에서는 **항상 music.youtube.com에서 허용**을 선택하세요.

**1.5.0-dev**에서는 스피커에 마우스를 올리거나 Tab 키로 이동하면 음량 슬라이더가 펼쳐집니다. 스피커를 누르면 음소거가 전환됩니다. 슬라이더를 드래그하거나 방향키로 조절하면 스피커 자리에 음량이 잠시 표시됩니다. 호버를 지원하지 않는 기기에서는 슬라이더가 항상 표시됩니다.

### 버전 호환성

연결 상태에는 플러그인과 확장 프로그램 버전이 표시됩니다. 1.4.1 이상에서는 이전 방식으로 연결하거나 호환 문제가 있을 때만 규약이 표시됩니다. 정상 연결 시에는 **진단 정보 복사**로 규약 버전을 확인할 수 있습니다. 프로그램 버전이 달라도 통신 규약이 호환되면 사용할 수 있습니다. 비호환 안내가 나오면 지정된 구성요소를 업데이트하세요. 호환되는 버전으로 교체하면 기존 연결 정보로 다시 통신하며, 규약 불일치 때문에 새 PIN을 발급할 필요는 없습니다. 자세한 정책은 [통신 호환성 문서](protocol.md)를 참고하세요.

### 포트 변경

기본 포트는 `17864`입니다. 액션 설정 또는 확장 프로그램 팝업에서 사용하지 않는 `1024~65535` 정수로 변경할 수 있습니다. 모든 플러그인 액션이 같은 포트를 사용합니다. 연결된 브라우저는 변경을 따라가며, 연결이 끊겼거나 절전 상태였다면 양쪽 포트를 수동으로 맞추세요.

<a id="controls-and-display"></a>

## 버튼과 화면 설정

별도 표시가 없는 항목은 1.4.1 이상에서 사용할 수 있습니다.

<a id="playlists"></a>

### 1.5.0-dev 재생목록 설정

선택한 브라우저에서 곡을 재생하세요. Stream Deck에서는 플러그인과 확장 프로그램 모두 개발판이 필요합니다. **재생목록에 추가** 키 설정에서 **재생목록 불러오기**를 누르고 저장할 목록을 지정하세요. 가요·팝·제이팝으로 분류하려면 키 세 개에 각각 다른 목록을 지정하면 됩니다.

- **추가만**은 등록된 곡을 확인하면 건너뜁니다. 등록 여부를 확인하지 못하면 한 번 저장을 요청하므로 중복될 수 있습니다.
- **추가 및 제거**는 누를 때마다 곡과 목록을 다시 확인합니다. **+**는 추가하고, 빼기 위의 체크는 현재 곡이 한 번만 등록된 경우 **별도 확인 없이 제거**합니다. **?**가 보일 때는 한 번 눌러 조회하고 결과가 표시될 때까지 기다리세요.
- **재생목록에서 제거**와 **재생목록 재생** 키도 각각 목록을 지정할 수 있습니다. **재생목록 다이얼**은 돌려서 선택하고 눌러서 재생합니다.
- **팝업**에서는 싫어요 옆의 재생목록 아이콘을 누르세요. 스크롤해 다른 목록을 볼 수 있습니다. **+**는 추가, **✓**는 확인 후 제거, **▶**는 목록 재생입니다.

자동 조회, 임시 탭, Chromium 설치형 앱만 열려 있을 때의 임시 창 설정은 [등록 여부 확인과 아이콘 안내](troubleshooting.md#playlist-key)를 참고하세요.

### YouTube Music 실행과 곡 평가

Music Deck Bridge 액션 목록에서 **YouTube Music 실행**, **좋아요**, **싫어요**를 추가하세요.

- **YouTube Music 실행**은 선택된 기존 플레이어 창으로 이동합니다. 설치형 앱도 재사용하며 플레이어가 없으면 대상 브라우저에 탭을 엽니다.
- **현재 곡**, **재생 / 일시정지**, 이전·다음 곡, 음소거, 곡 평가와 볼륨·현재 곡 다이얼 입력은 플레이어가 없으면 YouTube Music을 열고, 조작부가 준비되면 원래 입력을 수행합니다. 재생 입력은 새로 열린 일시정지 플레이어를 재생하며, 이미 재생이 복원됐다면 그대로 유지합니다. **YouTube Music 실행**은 창을 열거나 이동하는 동작만 수행합니다. 복원할 곡이 없으면 사이트에서 로그인하거나 곡을 선택하세요.
- **좋아요**와 **싫어요**는 현재 곡의 평가 버튼을 조작합니다. 같은 버튼을 다시 누르면 해당 평가를 취소합니다. Music에서 직접 변경한 상태도 반영하며, 사이트에서 선택이 확인되면 채워진 손 모양을 보여 줍니다. 로그인된 플레이어와 사용 가능한 평가 버튼이 필요합니다. 재생/일시정지·좋아요·싫어요·실행 버튼에는 기본 제목을 표시하지 않습니다.

좋아요와 싫어요는 곡 ID를 확인할 수 있고 YouTube Music이 평가 기능을 제공할 때 사용할 수 있습니다. 곡 전환 중 버튼이 비활성화되면 새 곡이 표시된 뒤 다시 시도하세요. 시작 시에는 저장된 곡과 복원된 곡이 일치해야 평가가 적용됩니다. 저장된 곡이 없거나 다른 곡이 복원됐다면 원하는 곡을 선택한 뒤 다시 누르세요. 제어 대상을 구분할 수 없다는 안내가 나오면 원하는 Music 탭만 남기고 다시 시도하세요. 대상 확인 기능을 업데이트하라는 안내가 나오면 플러그인과 확장을 함께 업데이트하세요.

플러그인은 표준 Windows 설치 경로에서 대상 브라우저를 실행할 수 있습니다. 사용자 지정 경로나 기본값이 아닌 프로필을 사용한다면 연결한 프로필을 직접 실행하세요.

대기 중인 입력은 45초 뒤 만료됩니다. 사이트에 사용 가능한 조작부가 없다면 수행할 수 없으며, 새 PIN으로 연결하면 이전 대기 입력은 취소됩니다.

이전 곡 버튼은 다른 곡으로 이동하는 대신 현재 곡을 처음부터 재생할 수 있습니다. 복원된 곡의 시작 지점에서는 사이트 자체에서도 변화가 보이지 않을 수 있습니다. 경고를 전달 실패로 판단하기 전에 사이트 버튼과 곡 위치·제목을 비교하세요. [버튼 경고 안내](troubleshooting.md#command-warnings--버튼-경고)를 참고하세요.

### 다이얼 조작과 화면 표시

- **볼륨 다이얼**: 한 칸당 1~5%p씩 볼륨을 조절하고, 다이얼을 누르거나 스크린을 터치하면 음소거를 켜거나 끕니다. 아이콘은 실제 음소거 상태를 따릅니다.
- **현재 곡 다이얼**: 한 칸당 한 곡씩 이전/다음 곡으로 이동하며(한 이벤트당 최대 5곡), 다이얼 누르기와 스크린 터치는 모두 재생/일시정지합니다. 재생 중에는 일시정지 아이콘, 일시정지 중에는 재생 아이콘을 표시합니다.

### 현재 곡 버튼의 텍스트

**현재 곡** 버튼은 누르면 재생 또는 일시정지합니다. **키 표시**의 **아이콘**, **앨범 이미지**, **연결 앨범 이미지**에서 곡 이름과 가수명을 각각 켤 수 있습니다. 이전 **곡 정보** 모드는 기존 텍스트 설정을 적용한 **앨범 이미지**로 표시됩니다.

**아이콘** 모드는 액션 목록의 **현재 곡**과 같은 모양의 아이콘을 사용합니다. 곡 이름이나 가수명을 켜도 아이콘 크기와 위치가 유지됩니다. 텍스트를 더 선명하게 보려면 **배경 표시**를 켜세요.

개별 앨범 이미지는 비율을 유지하고 남는 영역에 검은 여백을 둡니다. 텍스트 배경을 켠 경우에도 동일합니다.

각 버튼의 액션 설정에서 다음 항목을 독립적으로 선택할 수 있습니다.

| 설정 | 선택 사항 | 기본값 |
| --- | --- | --- |
| 곡 이름 표시 | 켜기 / 끄기 | 기존 기본 모드에서는 켜기 |
| 가수명 표시 | 켜기 / 끄기 | 기존 기본 모드에서는 켜기 |
| 가수명 위치 | 곡 이름 아래 / 곡 이름에 이어서 | 곡 이름 아래 |
| 배경 표시 | 하단 텍스트 뒤에 검은 띠 표시 | 끄기 |
| 텍스트 표시 | 말줄임 / 왼쪽으로 스크롤 | 말줄임 |

### 현재 곡 다이얼의 앨범 이미지

**화면 표시**에서 **곡 이름**, **아이콘 + 곡 이름**(기본값), **앨범 이미지**를 선택합니다. 곡 이름 모드는 재생 아이콘을 숨겨 제목을 더 넓게 표시합니다. 두 텍스트 모드에서는 곡 이름 위에 **YouTube Music**을 표시합니다. 앨범 이미지 모드에서는 다음 설정을 다이얼별로 저장합니다.

| 설정 | 선택 사항 | 기본값 |
| --- | --- | --- |
| 이미지 맞춤 | 상하에 맞추기 / 좌우에 맞추기 | 상하에 맞추기 |
| 곡 이름 표시 | 이미지 하단에 곡 이름 표시 | 끄기 |
| 가수명 표시 | 곡 이름 아래나 뒤에 가수명 표시 | 끄기 |
| 가수명 위치 | 곡 이름 아래 / 곡 이름에 이어서 | 곡 이름에 이어서 |
| 배경 표시 | 텍스트 뒤에 검은 띠 표시 | 끄기 |
| 텍스트 표시 | 말줄임 / 왼쪽으로 스크롤 | 말줄임 |

이미지는 원본 비율을 유지하며 높이 또는 너비에 맞추고, 화면 밖으로 넘치는 부분은 자릅니다. **곡 이름 표시**를 켜면 텍스트 옵션을 사용할 수 있으며, **가수명 표시**도 켜면 가수명 위치를 선택할 수 있습니다. 이미지가 없거나 불러오는 중이면 재생 상태 아이콘을 표시합니다.

**곡 이름**과 **아이콘 + 곡 이름** 모드에서 **텍스트 표시**의 **말줄임**(기본값) 또는 **왼쪽으로 스크롤**을 선택할 수 있습니다.

<a id="key-artwork-and-last-track"></a>

### 버튼의 앨범 이미지와 마지막 곡

1. 버튼 설정의 **키 표시**에서 **앨범 이미지** 또는 **연결 앨범 이미지**를 선택합니다. 기본값은 앨범 이미지만 표시하는 방식입니다. **아이콘 작게 표시**를 켜면 모서리 네 곳, 변의 중앙 네 곳과 정중앙에서 위치를 선택할 수 있습니다.
2. **이미지 그룹**을 비우면 대각선을 포함해 인접한 키를 자동으로 묶습니다. 같은 기기·페이지의 떨어진 키를 묶으려면 같은 이름을 입력합니다. 그룹의 어느 키에서든 **상하에 맞추기**(기본)나 **좌우에 맞추기**를 선택할 수 있습니다. 원본 비율을 유지해 선택한 축에 맞추고, 그룹 바깥으로 넘치는 부분을 잘라 키별 조각을 표시합니다. 중간의 빈칸은 그대로 유지합니다. 그룹에 키 하나만 있거나 멀티 액션 내부에 있는 키는 개별 표시를 사용합니다.
3. 실제 키 사이 여백을 반영하려면 **가로 간격 (%)**과 **세로 간격 (%)**을 입력하고 **적용**을 선택합니다. 각 방향의 간격을 같은 방향의 표시 영역 너비나 높이로 나눈 뒤 100을 곱해 정수로 반올림합니다. 키의 가로 표시 영역이 16 mm이고 사이 간격이 4 mm이면 25%입니다. 기본값은 가로·세로 모두 0%이며 값은 그룹 전체에 적용됩니다.
4. Stream Deck에서 지정한 제목이나 이미지가 있으면, 플러그인의 표시를 사용하려는 항목을 Stream Deck에서 기본값으로 되돌립니다.

브라우저가 닫혀 있거나 Stream Deck·Windows를 다시 시작해도 마지막으로 확인한 곡, 앨범 이미지, 볼륨, 음소거, 반복, 셔플과 평가 상태를 표시합니다. 현재 곡 다이얼의 두 텍스트 모드에는 마지막으로 확인한 재생 위치와 곡 길이도 표시합니다. 새 창에서 재생을 시작할 때의 위치는 YouTube Music이 결정하며, 플레이어가 다시 연결되면 다이얼은 실제 재생 위치로 갱신됩니다. 다른 기기에서 이어받은 곡도 YouTube Music 재생바에 곡명이 나타나면 재생 전부터 로컬 기록을 교체합니다. 페어링을 해제하면 저장한 기록을 지웁니다.

YouTube Music 탭을 닫은 뒤 확장 팝업을 열면 **마지막 곡**이 표시됩니다. 팝업은 YouTube Music을 다시 열고 표시된 곡과 일치하는지 확인한 뒤 명령을 실행합니다. 저장된 곡 ID가 불확실하면 마지막 곡의 조작 버튼이 비활성화됩니다. **YouTube Music 열기**를 눌러 원하는 곡을 직접 선택하세요. 반복·셔플·평가 기능은 다시 열린 플레이어가 해당 조작을 제공할 때 사용할 수 있습니다.

**반복**과 **셔플**은 현재 플레이어가 제공하는 조작을 사용합니다. 좁은 창에서는 플레이어 메뉴가 잠시 열릴 수 있습니다. 버튼이 숨겨졌다면 창을 넓혀 보세요.

<a id="updating"></a>

## 업데이트

설치본 변경 전 Stream Deck 프로필을 백업하세요. `%APPDATA%\MusicDeckBridge`는 유지합니다. 인증 정보(`auth.json`)와 공통 포트(`config.json`)는 플러그인과 별도로 저장됩니다. 일반적인 업데이트에서는 이 파일들과 Stream Deck 프로필을 유지합니다. 확장 프로그램 ID가 바뀌면 새 PIN 연결이 필요합니다.

| 설치 출처 | 업데이트 방법 |
| --- | --- |
| 공식 스토어 | 확장 프로그램은 Chrome 웹 스토어, 플러그인은 Elgato Marketplace의 업데이트를 사용합니다. |
| GitHub Releases | 같은 릴리스의 두 패키지를 다운로드합니다. 더 높은 버전의 플러그인은 기존 설치본 위에 설치합니다. Chromium은 기존 폴더에서 갱신하고 Firefox는 같은 프로필에 새 서명 XPI를 설치합니다. |
| GitHub Actions | 다른 성공한 `main` 실행에서 패키지를 받고 SHA를 기록합니다. 플러그인 버전이 더 높으면 일반 패키지 설치를 사용하고, 같은 버전의 개발 빌드 교체에는 아래 복구·파일 교체 절차가 필요할 수 있습니다. 자동 업데이트는 지원하지 않습니다. |
| 소스 | 원하는 리비전을 받은 뒤 `npm ci --ignore-scripts`, `npm run build:player`, `npm run build:plugin`을 실행합니다. Stream Deck을 종료하고 라이선스 문서와 함께 플러그인 폴더를 교체한 뒤 다시 실행합니다. |
| Chrome 웹 스토어 + GitHub Release 플러그인 | Chrome은 스토어 업데이트를 사용하고 플러그인은 GitHub Releases에서 갱신합니다. Elgato Marketplace로 전환하려면 설치 경로 전환 절차를 따르세요. |

압축 해제한 Chromium 확장 프로그램은 **폴더 절대 경로를 유지**하며 기존 폴더의 내용을 새 파일로 교체합니다. 소스 설치라면 같은 저장소 경로를 갱신하세요. 확장 프로그램 관리 화면에서 **새로고침**을 누르고 필요하면 YouTube Music도 새로고침합니다. 새 버전마다 별도 확장 프로그램으로 로드하지 마세요.

<a id="package-updates"></a>

### 더 높은 버전의 플러그인 패키지 설치

1. 프로필 백업과 함께 설치된 플러그인 폴더와 `%APPDATA%\MusicDeckBridge`를 비공개로 백업하고, [다운로드 체크섬](#verify-downloaded-files)을 확인합니다.
2. 기존 플러그인을 설치된 상태로 두고 더 높은 버전의 `.streamDeckPlugin`을 더블클릭합니다. Stream Deck에서 설치를 완료합니다. 일반 업데이트에 개발자 모드나 수동 플러그인 중지는 필수 절차가 아닙니다.
3. 실제 설치 버전이 목표 버전으로 바뀌었는지 확인한 뒤 기존 페어링·공통 포트·액션·프로필을 확인합니다. 확장 프로그램도 같은 프로필에서 갱신합니다. 일반 업데이트를 위해 페어링을 초기화하지 마세요.

패키지가 거부되면 오류·실제 설치 버전·호스트 로그를 기록한 뒤 아래 복구 절차를 사용하세요. 같은 버전이나 이전 버전의 패키지는 이미 설치된 것으로 처리될 수 있습니다. 의도적인 개발 빌드 교체나 다운그레이드에는 백업 후 파일 교체를 사용합니다.

<a id="replacing-plugin-files"></a>

### 설치 실패 시 플러그인 파일 교체로 복구

설치가 거부됐거나 같은 버전의 개발 빌드로 교체·다운그레이드할 때 사용합니다. 일반 업데이트에는 위의 패키지 설치 절차를 따르세요.

1. Stream Deck 프로필과 설치된 플러그인 폴더를 백업합니다. `%APPDATA%\MusicDeckBridge`도 비공개 위치에 백업합니다. 설치 오류를 조사 중이라면 파일 교체 전에 `%APPDATA%\Elgato\StreamDeck\logs\StreamDeck*.log`와 대응하는 JSON 로그, 플러그인 내부 `logs` 폴더가 있으면 함께 보관하세요. PIN·토큰이나 가리지 않은 개인 정보는 공유하지 마세요.
2. 창만 닫지 말고 **시스템 트레이 메뉴에서 Stream Deck을 완전히 종료**합니다. 플러그인 폴더를 연 탐색기·터미널도 닫으세요. 폴더 이동이 계속 접근 거부되면 반복 삭제하지 말고 열린 핸들·권한을 조사하며 백업을 유지합니다.
3. `%APPDATA%\Elgato\StreamDeck\Plugins\io.github.minjungw00.musicdeckbridge.sdPlugin` 폴더만 **Plugins 밖의 백업 위치로 이동**합니다. 이름을 바꾼 복사본도 `Plugins` 안에는 남기지 않습니다.
4. `%APPDATA%\MusicDeckBridge\auth.json`, `config.json`, Stream Deck 프로필과 기존 확장 프로그램은 유지합니다. 파일 교체이므로 **연결 해제나 확장 프로그램 삭제·초기화를 하지 않습니다.**
5. Stream Deck을 실행한 뒤 새로 받은 `.streamDeckPlugin`을 더블클릭합니다. 설치 성공을 확인하고, 설치된 매니페스트의 `Version`이 목표 버전인지 확인합니다(릴리스 `X.Y.Z`는 `X.Y.Z.0`). 다운로드 완료나 이전 액션의 복구만으로 업데이트 성공을 판단하지 마세요.
6. 같은 확장 프로그램 폴더를 새 파일로 갱신하고 새로고침합니다. 기존 인증·양쪽 포트·액션 설정·프로필 유지와 재생 제어를 확인합니다.

설치에 실패하면 Stream Deck을 완전히 종료하고, 불완전한 새 플러그인 폴더가 있으면 `Plugins` 밖으로 옮긴 뒤 백업 폴더를 원래 경로에 복원하고 재실행합니다. 필요하면 Chrome도 같은 확장 폴더에 이전 파일을 복원하고 새로고침합니다. 인증·포트·프로필은 유지하세요. 실제 설치 버전과 설치 로그를 확인하며, `Failed to fetch` 해결을 위해 반복 설치나 PIN 초기화부터 진행하지 마세요.

확장 프로그램에 `Failed to fetch`가 표시되면 [문제 해결](troubleshooting.md)을 따르세요. 페어링을 변경하기 전에 Stream Deck 실행 여부, 실제 설치 버전과 양쪽 포트를 확인합니다.

<a id="verify-downloaded-files"></a>

### 다운로드 파일 검증

Actions 빌드와 Releases에는 `SHA256SUMS.txt`가 포함됩니다. 릴리스 패키지와 함께 다운로드하거나 Actions 산출물에서 압축 해제하세요. 패키지 폴더에서 PowerShell을 열고 실행합니다.

```powershell
Get-ChildItem -Path .\* -File -Include *.streamDeckPlugin, music-deck-bridge-*.zip, music-deck-bridge-*.xpi, BUILD-INFO.json |
    Get-FileHash -Algorithm SHA256
```

각 파일의 해시를 `SHA256SUMS.txt`에서 같은 파일명의 행과 비교합니다. 대소문자는 무관합니다. 해시가 다르면 설치 전에 같은 릴리스·실행에서 다시 다운로드하세요.

<a id="switching-installation-methods"></a>

## 설치 경로 전환

모든 플러그인은 UUID `io.github.minjungw00.musicdeckbridge`를 사용하므로 한 버전만 설치합니다. 압축 해제 설치판과 스토어 확장 프로그램은 ID가 다를 수 있습니다. 연결 충돌을 피하려면 브라우저마다 하나의 프로필에서만 확장 프로그램을 활성화하세요.

| 전환 | 절차 |
| --- | --- |
| Actions → Releases | 안정 패키지의 플러그인 버전이 더 높으면 일반 업데이트로 설치하고, 같거나 낮으면 백업 후 파일 교체를 사용합니다. Chromium은 기존 폴더에서 갱신하고 Firefox는 서명된 정식 XPI를 사용합니다. |
| Releases → Actions | 같은 `main` 빌드의 두 패키지로 교체합니다. 수동 업데이트가 필요하고 안정성은 보장하지 않습니다. |
| GitHub → Elgato Marketplace | 프로필과 플러그인을 백업하고 Stream Deck을 종료한 뒤 [파일 교체 절차](#replacing-plugin-files)에 따라 기존 플러그인 폴더를 `Plugins` 밖으로 옮깁니다. 다시 실행하여 Marketplace 플러그인을 설치하고 기존 액션·설정을 확인합니다. |
| 압축 해제 Chrome → Chrome 웹 스토어 | Stream Deck과 기존 확장 프로그램이 연결된 상태에서 **해제** 성공을 확인한 뒤 기존 확장 프로그램을 삭제합니다. 승인된 스토어판을 설치하고 새 PIN으로 연결합니다. |
| 소스 → 배포 패키지 | 개발용 플러그인·확장 프로그램 사용을 중단하고 원하는 플러그인 패키지로 교체합니다. Chromium은 같은 폴더를 갱신하거나 개발용 확장 프로그램을 해제·제거한 뒤 다른 설치본을 로드합니다. |

기존 확장 프로그램을 사용할 수 없으면 제거하거나 비활성화한 뒤 새 설치본을 연결하세요. 새 PIN 연결은 같은 브라우저의 이전 인증만 폐기합니다. 일반적인 전환에서 `%APPDATA%\MusicDeckBridge`와 Stream Deck 프로필은 유지하며 의도적으로 초기화할 때만 삭제합니다. 전환 후 공통 포트와 기존 액션을 다시 확인하세요.

<a id="uninstalling"></a>

## 삭제 및 초기화

Stream Deck을 실행하고 양쪽 포트를 맞춘 상태에서 확장 프로그램 팝업의 **해제**를 누릅니다. 해당 브라우저의 인증을 폐기하고 대기 중인 명령을 종료합니다. 서버 인증 폐기에 실패하면 토큰을 유지하므로 연결 문제를 해결한 뒤 삭제 전에 재시도하세요. 포트 설정은 유지됩니다.

트레이에서 Stream Deck을 종료한 뒤 `%APPDATA%\Elgato\StreamDeck\Plugins`의 `io.github.minjungw00.musicdeckbridge.sdPlugin` 폴더를 제거하고 다시 실행합니다. 확장 프로그램은 브라우저의 확장 프로그램 관리 화면에서 별도로 삭제하며, 이후 압축 해제 폴더도 지울 수 있습니다.

**완전 초기화**하려면 Stream Deck을 종료한 상태에서 `%APPDATA%\MusicDeckBridge\auth.json`, `config.json`, `last-track.json` 및 `last-track-<브라우저>.json` 파일도 삭제하세요. Stream Deck 액션 설정·프로필은 별도로 관리합니다. 데이터 보존은 [개인정보 문서](../PRIVACY.md)를 참고하세요.
