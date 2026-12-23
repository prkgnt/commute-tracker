# 출퇴근 기록

**맥 메뉴 막대와 아이폰에서 함께 쓰는 출퇴근 기록 앱**

출근할 때 한 번, 퇴근할 때 한 번 누르면 쉰 시간을 뺀 실제 근무 시간을 계산합니다. 회원 가입도 서버도 없고, 기록은 내 맥에 파일 하나로 남습니다.

[설치](#설치) · [아이폰 연동](#아이폰-연동) · [자주 묻는 질문](#자주-묻는-질문) · [English](#english)

![캘린더로 본 한 달 기록](docs/calendar.png)

## 이런 분께 맞습니다

- 출퇴근 시각이 매일 달라서 **오늘 몇 시에 퇴근하면 8시간인지** 궁금한 분
- 이번 주와 이번 달에 몇 시간 일했는지 직접 챙겨야 하는 분
- 근무 기록을 회사 시스템과 별개로 갖고 있고 싶은 분

혼자 쓰는 앱입니다. 팀원 근태를 관리하는 기능은 없습니다.

## 기능

**기록**
- 메뉴 막대나 앱 창에서 출근, 퇴근, 점심, 저녁, 외출을 기록합니다.
- 메뉴 막대에 오늘 일한 시간이 계속 표시됩니다.
- 잘못 누른 기록은 나중에 고칠 수 있습니다. 앱 창에서 `N`을 누르면 지난 날짜의 기록을 바로 추가합니다.

**계산**
- 8시간을 채우는 퇴근 예정 시각을 알려 줍니다.
- 주간·월간 목표 시간 대비 얼마나 일했는지 보여 줍니다.
- 자정을 넘긴 근무는 출근한 날의 기록으로 계산합니다.
- 휴식에서 8시간 넘게 돌아오지 않으면, 휴식을 시작한 시각에 퇴근한 것으로 정리합니다.

**보기와 내보내기**
- 한 달 기록을 목록이나 캘린더로 봅니다. 캘린더에서는 빠뜨린 날이 바로 보이고, 날짜를 누르면 기록을 추가하거나 고칠 수 있습니다.
- 월별 CSV로 내보내고, 전체 기록을 JSON으로 백업하고 복원합니다.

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

버그 제보와 제안은 [Issues](https://github.com/prkgnt/commute-tracker/issues)에 남겨 주세요. 코드를 보내실 때는 테스트가 통과하는지 확인해 주세요.

## English

A personal work-hours tracker for the macOS menu bar, with an iPhone companion built on Apple Shortcuts. Clock in and out, log breaks, see when you will reach eight hours, and review the month as a list or calendar. No account and no server: records live in one local JSON file, and iPhone entries travel through your own iCloud Drive. The interface is currently Korean only. To install, follow the build commands [above](#설치).

## 라이선스

[MIT](LICENSE)
