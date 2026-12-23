# 출퇴근 기록

macOS 메뉴 막대에서 쓰는 출퇴근 기록 앱입니다. 출근·퇴근과 점심·저녁·외출을 기록하면 실제 근무 시간을 계산해 줍니다. 아이폰 단축어로도 기록할 수 있습니다.

![캘린더 화면](docs/calendar.png)

## 기능

- 메뉴 막대와 앱 창에서 출근, 퇴근, 휴식 기록
- 주간·월간 목표 시간과 8시간 기준 퇴근 예정 시각
- 월별 기록을 목록이나 캘린더로 보기
- 자정을 넘기는 야간 근무 계산
- 8시간 넘게 복귀하지 않은 휴식은 휴식 시작 시각으로 자동 퇴근
- CSV 내보내기, JSON 백업과 복원
- 아이폰 단축어 연동 (선택)

기록은 `~/Library/Application Support/com.park.commutetracker/commute-records.json`에 저장됩니다. 별도 서버는 없습니다.

## 설치

아직 서명된 배포본이 없어서 직접 빌드해야 합니다. macOS, Node.js, Rust가 필요합니다.

```sh
npm install
npm run tauri build
cp -R "src-tauri/target/release/bundle/macos/출퇴근 기록.app" /Applications/
```

## 아이폰 연동

1. 맥 앱에서 **설정 → 아이폰 단축어 추가하기**를 누릅니다.
2. 단축어 앱에 뜬 창에서 **단축어 추가**를 누릅니다.
3. 아이폰 단축어 앱에 ‘출퇴근 기록’이 나타나면 실행합니다. 홈 화면에 추가해 두면 편합니다.

두 기기가 같은 Apple 계정으로 iCloud Drive를 쓰고, 단축어의 iCloud 동기화가 켜져 있어야 합니다.

### 동작 방식

단축어는 iCloud Drive의 `Shortcuts/commute`에 `2026-12-23T09-02-11_clock_in.txt` 같은 파일을 남깁니다. 맥 앱은 5초마다 이 폴더를 확인해 파일 이름의 시각으로 기록합니다. 맥이 꺼져 있었다면 다음에 앱을 켤 때 반영합니다.

- 반영한 파일은 `processed`로 옮깁니다. 이미 근무 중인데 다시 출근을 누른 것처럼 맞지 않는 기록은 `skipped`로 옮기고 알림을 띄웁니다.
- 현재 상태는 `status.txt`에 적어 단축어 메뉴에 보여 줍니다. 맥이 꺼져 있으면 예전 상태가 보일 수 있습니다.
- 연동을 끄려면 단축어와 `commute` 폴더를 지우면 됩니다. `commute` 폴더가 없으면 앱은 iCloud에 아무것도 쓰지 않습니다.

단축어를 고치는 방법은 [`shortcuts/make_shortcut.py`](shortcuts/make_shortcut.py)에 있습니다.

## 개발

```sh
npm run tauri dev                 # 앱 실행 (실제 기록 파일을 사용합니다)
npm run dev                       # 브라우저에서 화면만 실행
cd src-tauri && cargo test --lib  # 테스트
```

Tauri 2, React, TypeScript, Tailwind CSS로 만들었습니다. 디자인 기준은 [`DESIGN.md`](DESIGN.md)에 있습니다.

## 라이선스

[MIT](LICENSE)
