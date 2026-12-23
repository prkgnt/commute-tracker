# 출퇴근 기록

**퇴근하고 다시 출근하는 사람들을 위한 작업 시간 기록 앱**

바이브 코딩은 시작이 쉬운 만큼 딴 길로 새기도 쉽습니다. AI가 답하는 사이 유튜브를 켜고, 프로젝트는 세 개로 늘고, 이번 주에 얼마나 했는지는 기억나지 않습니다.

그래서 개인 프로젝트에도 **출근 버튼**을 달았습니다. 누르면 작업 시작입니다. 그때부터 메뉴 막대에 오늘 쌓은 시간이 보입니다.

<img src="docs/menubar.png" alt="맥 메뉴 막대에 표시된 오늘 작업 시간 0:58" width="138">

[설치](#설치) · [아이폰 연동](#아이폰-연동) · [자주 묻는 질문](#자주-묻는-질문) · [English](#english)

![저녁과 주말에 쌓은 한 달 작업 기록](docs/calendar.png)

## 이렇게 도와줍니다

**시작을 분명하게.** 출근을 누르는 순간부터 작업 시간입니다. 할 일을 고르거나 프로젝트를 설정하는 단계는 없습니다.

**지금 작업 중이라는 걸 잊지 않게.** 에디터를 보든 AI의 답을 기다리든, 메뉴 막대에 `0:58`처럼 오늘 작업한 시간이 떠 있습니다. 자리를 비울 때 외출을 누르면 그 시간은 빠집니다.

**이번 주 목표가 보이게.** “주 15시간”처럼 목표를 정하면 얼마나 채웠고 얼마나 남았는지 보여 줍니다.

**쉬어 간 날도 보이게.** 캘린더에 작업한 날과 비어 있는 날이 한눈에 들어옵니다.

집중 타이머나 사이트 차단 기능은 없습니다. 시작한 시각과 쌓인 시간을 계속 보여 줄 뿐입니다.

## 이런 하루에 씁니다

| 시각 | 하는 일 |
|---|---|
| 21:10 | 퇴근하고 노트북을 열어 **출근** |
| 22:30 | 머리 식히러 나가면서 아이폰으로 **외출**, 돌아와서 **복귀** |
| 00:30 | 배포하고 **퇴근**. 자정을 넘겨도 어제 시작한 작업으로 계산 |

퇴근을 눌렀는데 아이디어가 떠올랐다면 같은 날에는 **퇴근 취소**로 이어서 하면 됩니다. 그사이 쉰 시간은 외출로 처리됩니다.

## 기능

- 메뉴 막대, 앱 창, 아이폰에서 출근·퇴근·점심·저녁·외출 기록
- 쉰 시간을 뺀 작업 시간 계산, 자정을 넘기는 작업 지원
- 주간·월간 목표와 진행률, 8시간 기준 퇴근 예정 시각
- 한 달 기록을 목록이나 캘린더로 보고 고치기 (기록 추가 단축키 `N`)
- 오래 작업해도 자동으로 퇴근시키지 않습니다. 외출이나 식사를 누르고 8시간 넘게 복귀하지 않았을 때만, 자리를 비운 시각에 퇴근한 것으로 정리합니다.
- CSV 내보내기, JSON 백업과 복원
- 회원 가입과 서버 없음. 기록은 내 맥에 파일 하나로 저장

물론 회사 출퇴근을 기록하는 데 써도 됩니다.

<details>
<summary>목록 화면 보기</summary>

![목록으로 본 한 달 기록](docs/list.png)

</details>

## 설치

아직 바로 내려받아 쓰는 배포본은 없습니다. 아래 순서로 직접 빌드해 주세요.

**필요한 것**
- macOS (Apple Silicon, macOS 27.3에서 확인했습니다. Intel 맥에서는 확인하지 못했습니다)
- Xcode Command Line Tools: `xcode-select --install`
- [Node.js](https://nodejs.org) 22.12 이상
- [Rust](https://rustup.rs) 최신 안정판

```sh
git clone https://github.com/prkgnt/commute-tracker.git
cd commute-tracker
npm install
npm run tauri build
cp -R "src-tauri/target/release/bundle/macos/출퇴근 기록.app" /Applications/
open "/Applications/출퇴근 기록.app"
```

창을 닫아도 앱은 메뉴 막대에 남아 있습니다. 완전히 끄려면 메뉴 막대 아이콘에서 **종료**를 누르세요.

## 아이폰 연동

앱을 따로 설치하지 않고 아이폰에 기본으로 있는 **단축어** 앱을 씁니다.

1. 맥 앱에서 **설정 → 아이폰 단축어 추가하기**를 누릅니다.
2. 단축어 앱에 뜬 창에서 **단축어 추가**를 누릅니다.
3. 잠시 뒤 아이폰 단축어 앱에 ‘출퇴근 기록’이 나타납니다. 실행하면 현재 상태와 함께 출근·퇴근·휴식 메뉴가 뜹니다.

자주 쓴다면 단축어를 길게 눌러 **공유 → 홈 화면에 추가**를 해 두세요. 처음 실행할 때 파일 접근과 알림을 물으면 허용해야 합니다.

<img src="docs/settings.png" alt="설정의 아이폰 연동 버튼" width="560">

**필요한 조건**
- 맥과 아이폰이 같은 Apple 계정을 씁니다.
- 두 기기에서 iCloud Drive와 단축어의 iCloud 동기화가 켜져 있습니다.
- 폰에서 누른 기록은 맥 앱이 켜져 있을 때 반영됩니다. 맥이 꺼져 있었다면 다음에 앱을 켤 때, **폰에서 누른 시각 그대로** 들어갑니다.

### 어떻게 동작하나요

```
아이폰 단축어  →  iCloud Drive/Shortcuts/commute/  →  맥 앱
              ←            status.txt            ←
```

단축어를 누를 때마다 `2026-12-23T09-02-11_clock_in.txt` 같은 파일이 하나 생깁니다. 맥 앱은 5초마다 폴더를 확인해 파일 이름에 적힌 시각으로 기록합니다.

| 위치 | 내용 |
|---|---|
| `commute/processed` | 기록에 반영한 파일 |
| `commute/skipped` | 건너뛴 파일. 이미 근무 중인데 또 출근을 누른 경우 등이며, 맥에 알림을 띄웁니다 |
| `commute/status.txt` | 단축어 메뉴에 보여 줄 현재 상태 |

연동을 끄려면 단축어와 `commute` 폴더를 지우세요. 이 폴더가 없으면 앱은 iCloud에 아무것도 쓰지 않습니다.

## 자주 묻는 질문

**기록은 어디에 저장되나요?**
`~/Library/Application Support/com.park.commutetracker/commute-records.json`입니다. 앱에는 기록을 외부 서버로 보내는 기능이 없습니다. 아이폰 연동을 켜면 누른 시각과 현재 상태가 본인의 iCloud Drive에도 저장됩니다.

**아이폰에 단축어가 안 보여요.**
단축어의 iCloud 동기화가 꺼져 있을 때가 많습니다. 두 기기의 설정을 확인하고 단축어 앱을 한 번 열어 보세요.

**단축어에 ‘맥에 반영되기를 기다리는 중’이라고 나와요.**
맥이 꺼져 있거나 앱이 실행 중이 아닐 때 그렇습니다. 누른 시각은 저장되어 있으니 다시 누르지 않아도 됩니다.

**프로젝트별로 시간을 나눌 수 있나요?**
아직 안 됩니다. 하루에 기록 하나로, 그날 작업한 시간을 모두 합쳐 보여 줍니다.

**왜 ‘출근’과 ‘퇴근’인가요?**
개인 프로젝트는 시작도 끝도 흐려지기 쉬워서입니다. 출근이 있으면 시작하게 되고, 퇴근이 있으면 쉴 수 있습니다.

**점심시간은 자동으로 빠지나요?**
아니요. 직접 기록한 휴식만 뺍니다.

**안드로이드나 윈도우에서도 되나요?**
아니요. macOS와 아이폰만 지원합니다.

## 개발

```sh
npm run dev                         # 브라우저에서 화면만 실행 (기록과 분리됨)
npm run tauri dev                   # 앱으로 실행 (실제 기록 파일을 씁니다)
(cd src-tauri && cargo test --lib)  # 테스트
```

| 경로 | 역할 |
|---|---|
| `src/` | 화면 (React, TypeScript, Tailwind CSS) |
| `src-tauri/src/lib.rs` | 메뉴 막대, 저장, 근무 시간 계산 |
| `src-tauri/src/phone_inbox.rs` | 아이폰 기록 받기 |
| `shortcuts/make_shortcut.py` | 아이폰 단축어 원본과 서명 방법 |
| `DESIGN.md` | 디자인 기준 |

이 앱도 AI와 함께 만들었습니다. 버그 제보와 제안은 [Issues](https://github.com/prkgnt/commute-tracker/issues)에 남겨 주세요. 코드를 보내실 때는 테스트가 통과하는지 확인해 주세요.

## English

A clock-in button for your side projects. Press it when you sit down to build, and today's hours stay in your macOS menu bar while you code or wait for your AI to answer. Log breaks, set a weekly goal, and see which days you showed up on a calendar. There is no focus timer or site blocker, just a clear start and a visible count. An Apple Shortcut lets you clock in and out from your iPhone. No account and no server: records live in one local JSON file, and iPhone entries travel through your own iCloud Drive. The interface is currently Korean only. To install, follow the build commands [above](#설치).

## 라이선스

[MIT](LICENSE)
