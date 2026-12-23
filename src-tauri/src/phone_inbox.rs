//! 아이폰 단축어가 iCloud Drive에 남긴 파일을 읽어 기록에 반영한다.
//!
//! 버튼 한 번에 파일 하나: `2026-12-23T09-02-11_clock_in.txt`
//! 필요한 정보가 모두 파일 이름에 있어서 내용은 읽지 않는다(내려받기 전이어도 처리 가능).

use super::*;

const POLL_SECONDS: u64 = 5;
const STATUS_FILE: &str = "status.txt";
const SHORTCUTS_DIR: &str = "Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents";
/// 단축어 이름은 파일 이름을 따라간다.
const SHORTCUT_NAME: &str = "출퇴근 기록.shortcut";
const SHORTCUT: &[u8] = include_bytes!("../../shortcuts/commute.shortcut");
/// 폰과 맥의 시계 차이로 보고 받아들이는 한도
const MAX_FUTURE_MINUTES: i64 = 10;

#[derive(Debug, PartialEq, Eq)]
struct PhoneEvent {
    at: NaiveDateTime,
    action: &'static str,
}

#[derive(Debug, Default)]
struct Outcome {
    applied: Vec<String>,
    skipped: Vec<String>,
}

fn action_label(action: &str) -> &'static str {
    match action {
        "clock_in" => "출근",
        "clock_out" => "퇴근",
        "lunch" => "점심 시작",
        "dinner" => "저녁 시작",
        "outing" => "외출 시작",
        _ => "복귀",
    }
}

fn parse_event(file_name: &str) -> Option<PhoneEvent> {
    let stem = file_name.split('.').next()?;
    let (stamp, action) = stem.split_once('_')?;
    let at = NaiveDateTime::parse_from_str(stamp, "%Y-%m-%dT%H-%M-%S").ok()?;
    let action = match action {
        "clock_in" => "clock_in",
        "clock_out" => "clock_out",
        "lunch" => "lunch",
        "dinner" => "dinner",
        "outing" => "outing",
        "break_end" => "end_break",
        _ => return None,
    };
    Some(PhoneEvent { at, action })
}

/// 진행 중인 기록에 마지막으로 찍힌 시각
fn last_mark(record: &WorkRecord) -> Option<NaiveDateTime> {
    let clock_in = parse_local_dt(&record.date, &record.clock_in)?;
    record
        .lunch
        .iter()
        .chain(record.dinner.iter())
        .chain(record.outings.iter())
        .flat_map(|r| [Some(r.start.as_str()), r.end.as_deref()])
        .flatten()
        .filter_map(|hhmm| break_start_dt(clock_in, &record.date, hhmm))
        .chain(std::iter::once(clock_in))
        .max()
}

/// 앱 버튼에서 누를 수 있는 동작만 허용한다.
fn check(store: &AppStore, event: &PhoneEvent, at: DateTime<Local>) -> Result<(), &'static str> {
    if (event.at - Local::now().naive_local()).num_minutes() > MAX_FUTURE_MINUTES {
        return Err("시각이 미래예요");
    }
    let snap = compute_tray_snapshot(store, at);
    if snap.status != "idle" && snap.status != "done" {
        let active = find_active_record_key(store, &date_key(at.date_naive()))
            .and_then(|key| store.records.get(&key));
        if let Some(mark) = active.and_then(last_mark) {
            if to_minute_naive(at) < mark {
                return Err("이미 더 늦은 시각의 기록이 있어요");
            }
        }
    }
    match (snap.status.as_str(), event.action) {
        ("idle", "clock_in") => Ok(()),
        ("idle", _) => Err("출근 기록이 없어요"),
        ("done", _) => Err("이미 퇴근한 날이에요"),
        (_, "clock_in") => Err("이미 근무 중이에요"),
        (_, "clock_out") => Ok(()),
        ("working", "end_break") => Err("쉬는 중이 아니에요"),
        ("working", "lunch") if snap.lunch_done => Err("점심 기록이 이미 있어요"),
        ("working", "dinner") if snap.dinner_done => Err("저녁 기록이 이미 있어요"),
        ("working", _) => Ok(()),
        (_, "end_break") => Ok(()),
        _ => Err("이미 쉬는 중이에요"),
    }
}

fn apply_event(store: &mut AppStore, event: &PhoneEvent) -> Result<(), &'static str> {
    let at = event
        .at
        .and_local_timezone(Local)
        .earliest()
        .ok_or("시각을 읽지 못했어요")?;
    // 8시간 넘은 휴식의 자동 퇴근을 먼저 반영한 상태로 판단한다.
    apply_auto_clock_out(store, at);
    check(store, event, at)?;
    if apply_action_at(store, event.action, at) {
        Ok(())
    } else {
        Err("반영할 수 없는 기록이에요")
    }
}

fn list_events(dir: &Path, handled: &HashSet<String>) -> Vec<(String, PhoneEvent)> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut events: Vec<_> = entries
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| !handled.contains(name))
        .filter_map(|name| parse_event(&name).map(|event| (name, event)))
        .collect();
    events.sort_by(|a, b| a.1.at.cmp(&b.1.at).then_with(|| a.0.cmp(&b.0)));
    events
}

/// 새 파일을 시각 순서로 반영한다. `save`가 실패하면 기록도 파일도 그대로 두고 다음에 다시 시도한다.
fn process(
    dir: &Path,
    store: &mut AppStore,
    handled: &mut HashSet<String>,
    save: impl FnOnce(&AppStore) -> Result<(), String>,
) -> Result<Outcome, String> {
    let events = list_events(dir, handled);
    let mut outcome = Outcome::default();
    if events.is_empty() {
        return Ok(outcome);
    }

    let mut next = store.clone();
    let mut moves = Vec::new();
    for (name, event) in events {
        let label = format!(
            "{} {}",
            event.at.format("%-m/%-d %H:%M"),
            action_label(event.action)
        );
        let folder = match apply_event(&mut next, &event) {
            Ok(()) => {
                outcome.applied.push(label);
                "processed"
            }
            Err(reason) => {
                outcome.skipped.push(format!("{label}: {reason}"));
                "skipped"
            }
        };
        moves.push((name, folder));
    }

    if !outcome.applied.is_empty() {
        save(&next)?;
        *store = next;
    }
    for (name, folder) in moves {
        let target = dir.join(folder);
        let _ = fs::create_dir_all(&target);
        let _ = fs::rename(dir.join(&name), target.join(&name));
        // 옮기지 못했더라도 같은 파일을 두 번 반영하지 않는다.
        handled.insert(name);
    }
    Ok(outcome)
}

/// 단축어 메뉴 위에 보여 줄 현재 상태.
/// 맥이 꺼져 있어도 틀린 말이 되지 않게 경과 시간 대신 날짜와 시각만 적는다.
fn status_text(store: &AppStore, now: DateTime<Local>) -> String {
    let snap = compute_tray_snapshot(store, now);
    let today = date_key(now.date_naive());
    let record = find_active_record_key(store, &today).and_then(|key| store.records.get(&key));
    let day = |date: &str| {
        NaiveDate::parse_from_str(date, "%Y-%m-%d")
            .map(|d| d.format("%-m/%-d").to_string())
            .unwrap_or_default()
    };
    let Some(record) = record else {
        return format!("{} · 출근 전", day(&today));
    };

    let day = day(&record.date);
    let clock_in = &record.clock_in;
    let open_start = |range: Option<&TimeRange>| {
        range
            .filter(|r| r.end.as_deref().is_none_or(|e| e.trim().is_empty()))
            .map(|r| r.start.clone())
            .unwrap_or_default()
    };
    let resting = |label: &str, start: String| {
        format!("{day} · {label} 중 ({start}부터)\n{clock_in} 출근")
    };
    match snap.status.as_str() {
        "lunch" => resting("점심", open_start(record.lunch.as_ref())),
        "dinner" => resting("저녁", open_start(record.dinner.as_ref())),
        "outing" => {
            let open = record
                .outings
                .iter()
                .find(|o| o.end.as_deref().is_none_or(|e| e.trim().is_empty()));
            resting("외출", open_start(open))
        }
        "done" => {
            let minutes = compute_net_work_minutes(record, now);
            format!(
                "{day} · 퇴근함\n{clock_in}~{} · 근무 {}시간 {}분",
                record.clock_out.as_deref().unwrap_or_default(),
                minutes / 60,
                minutes % 60
            )
        }
        _ => format!("{day} · 근무 중\n{clock_in} 출근"),
    }
}

/// 내용이 다를 때만 쓴다. 폰이 적어 둔 "반영 대기" 문구도 여기서 실제 상태로 바뀐다.
fn sync_status(dir: &Path, text: &str) {
    let path = dir.join(STATUS_FILE);
    if fs::read_to_string(&path).is_ok_and(|current| current == text) {
        return;
    }
    let _ = fs::write(&path, text);
}

fn notify(message: &str) {
    let _ = std::process::Command::new("/usr/bin/osascript")
        .args([
            "-e",
            "on run argv",
            "-e",
            "display notification (item 1 of argv) with title \"출퇴근 기록\"",
            "-e",
            "end run",
            message,
        ])
        .status();
}

/// 이 폴더가 있으면 아이폰 연동을 켠 것으로 본다.
fn inbox_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(home.join(SHORTCUTS_DIR).join("commute"))
}

#[tauri::command]
pub fn is_phone_linked(app: tauri::AppHandle) -> bool {
    inbox_dir(&app).is_ok_and(|dir| dir.is_dir())
}

/// 연동 폴더를 만들고 단축어 추가 창을 연다. 추가 버튼은 macOS 정책상 사용자가 눌러야 한다.
#[tauri::command]
pub async fn link_phone(app: tauri::AppHandle) -> Result<(), String> {
    let dir = inbox_dir(&app)?;
    if !dir.parent().is_some_and(Path::is_dir) {
        return Err(
            "iCloud의 단축어 폴더를 찾지 못했어요. iCloud Drive를 켜고 단축어 앱을 한 번 연 뒤 다시 눌러주세요."
                .into(),
        );
    }
    let file = std::env::temp_dir().join(SHORTCUT_NAME);
    fs::write(&file, SHORTCUT).map_err(|e| format!("단축어 파일을 만들지 못했어요: {e}"))?;
    let opened = std::process::Command::new("/usr/bin/open")
        .arg(&file)
        .status()
        .is_ok_and(|status| status.success());
    if !opened {
        return Err("단축어 앱을 열지 못했어요.".into());
    }
    fs::create_dir_all(&dir).map_err(|e| format!("연동 폴더를 만들지 못했어요: {e}"))
}

pub fn watch(app: &tauri::AppHandle) {
    let (Ok(dir), Ok(store_file)) = (inbox_dir(app), store_path(app)) else {
        return;
    };
    let mut handled = HashSet::new();

    loop {
        std::thread::sleep(std::time::Duration::from_secs(POLL_SECONDS));
        if !dir.is_dir() {
            continue;
        }
        let result = {
            let state = app.state::<AppState>();
            let Ok(mut store) = state.store.lock() else {
                return;
            };
            process(&dir, &mut store, &mut handled, |next| {
                let data = serde_json::to_string_pretty(next).map_err(|e| e.to_string())?;
                write_store_atomic(&store_file, &data)
            })
            .map(|outcome| {
                let status = status_text(&store, Local::now());
                (outcome, serde_json::to_string_pretty(&*store).ok(), status)
            })
        };
        if let Ok((outcome, serialized, status)) = result {
            sync_status(&dir, &status);
            if !outcome.applied.is_empty() {
                if let Some(serialized) = serialized {
                    let _ = app.emit("store-updated", serialized);
                }
                refresh_tray(app);
                let _ = app.emit(
                    "phone-events",
                    format!("폰 기록을 반영했어요: {}", outcome.applied.join(", ")),
                );
            }
            if !outcome.skipped.is_empty() {
                notify(&format!(
                    "폰 기록을 건너뛰었어요. {}",
                    outcome.skipped.join(", ")
                ));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Inbox(PathBuf);

    impl Inbox {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("commute-{name}-{}", std::process::id()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn put(&self, names: &[&str]) {
            for name in names {
                fs::write(self.0.join(name), "x").unwrap();
            }
        }
        fn run(&self, store: &mut AppStore) -> Outcome {
            process(&self.0, store, &mut HashSet::new(), |_| Ok(())).unwrap()
        }
    }

    impl Drop for Inbox {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn parses_only_known_file_names() {
        let event = parse_event("2026-12-21T09-02-11_break_end.txt").unwrap();
        assert_eq!(event.action, "end_break");
        assert_eq!(format_naive_hhmm(event.at), "09:02");
        for bad in [
            ".DS_Store",
            "processed",
            "memo.txt",
            "2026-12-21T09-02-11_delete.txt",
            "2026-13-41T09-02-11_clock_in.txt",
        ] {
            assert_eq!(parse_event(bad), None, "{bad}");
        }
    }

    #[test]
    fn applies_a_full_day_in_time_order_using_pressed_time() {
        let inbox = Inbox::new("day");
        inbox.put(&[
            "2026-12-21T18-30-00_clock_out.txt",
            "2026-12-21T12-01-00_lunch.txt",
            "2026-12-21T09-02-11_clock_in.txt",
            "2026-12-21T15-20-00_break_end.txt",
            "2026-12-21T12-55-00_break_end.txt",
            "2026-12-21T15-00-00_outing.txt",
        ]);
        let mut store = AppStore::default();
        let outcome = inbox.run(&mut store);
        assert_eq!(outcome.applied.len(), 6);
        assert!(outcome.skipped.is_empty());

        let rec = &store.records["2026-12-21"];
        let range = |s: &str, e: &str| TimeRange {
            start: s.into(),
            end: Some(e.into()),
        };
        assert_eq!(rec.clock_in, "09:02");
        assert_eq!(rec.clock_out.as_deref(), Some("18:30"));
        assert_eq!(rec.lunch, Some(range("12:01", "12:55")));
        assert_eq!(rec.outings, vec![range("15:00", "15:20")]);

        assert_eq!(fs::read_dir(inbox.0.join("processed")).unwrap().count(), 6);
        assert!(inbox.run(&mut store).applied.is_empty());
    }

    #[test]
    fn skips_events_that_do_not_fit_and_keeps_existing_data() {
        let inbox = Inbox::new("skip");
        inbox.put(&[
            "2026-12-21T08-00-00_lunch.txt",
            "2026-12-21T09-00-00_clock_in.txt",
            "2026-12-21T09-00-05_clock_in.txt",
            "2026-12-21T12-00-00_lunch.txt",
            "2026-12-21T12-10-00_outing.txt",
            "2026-12-21T13-00-00_break_end.txt",
            "2026-12-21T13-00-09_break_end.txt",
            "2026-12-21T14-00-00_lunch.txt",
            "2026-12-21T18-00-00_clock_out.txt",
            "2026-12-21T18-00-07_clock_out.txt",
            "2026-12-21T19-00-00_clock_in.txt",
        ]);
        let mut store = AppStore::default();
        let outcome = inbox.run(&mut store);
        assert_eq!(outcome.applied.len(), 4, "{outcome:?}");
        assert_eq!(outcome.skipped.len(), 7, "{outcome:?}");
        let rec = &store.records["2026-12-21"];
        assert_eq!(rec.lunch.as_ref().unwrap().start, "12:00");
        assert_eq!(rec.lunch.as_ref().unwrap().end.as_deref(), Some("13:00"));
        assert_eq!(rec.clock_out.as_deref(), Some("18:00"));
        assert_eq!(fs::read_dir(inbox.0.join("skipped")).unwrap().count(), 7);
    }

    #[test]
    fn late_event_older_than_the_mac_record_is_skipped() {
        let inbox = Inbox::new("late");
        let mut store = AppStore::default();
        inbox.put(&[
            "2026-12-21T09-00-00_clock_in.txt",
            "2026-12-21T15-00-00_outing.txt",
        ]);
        inbox.run(&mut store);
        inbox.put(&["2026-12-21T14-00-00_break_end.txt"]);
        assert_eq!(inbox.run(&mut store).skipped.len(), 1);
        assert_eq!(store.records["2026-12-21"].outings[0].end, None);
    }

    #[test]
    fn overnight_clock_out_closes_the_previous_day() {
        let inbox = Inbox::new("night");
        inbox.put(&[
            "2026-12-21T14-00-00_clock_in.txt",
            "2026-12-21T23-50-00_outing.txt",
            "2026-12-22T00-10-00_break_end.txt",
            "2026-12-22T02-30-00_clock_out.txt",
        ]);
        let mut store = AppStore::default();
        assert_eq!(inbox.run(&mut store).applied.len(), 4);
        assert_eq!(store.records.len(), 1);
        assert_eq!(
            store.records["2026-12-21"].clock_out.as_deref(),
            Some("02:30")
        );
    }

    #[test]
    fn failed_save_leaves_files_and_records_for_retry() {
        let inbox = Inbox::new("fail");
        inbox.put(&["2026-12-21T09-00-00_clock_in.txt"]);
        let mut store = AppStore::default();
        let mut handled = HashSet::new();
        assert!(process(&inbox.0, &mut store, &mut handled, |_| Err("x".into())).is_err());
        assert!(store.records.is_empty());
        assert_eq!(inbox.run(&mut store).applied.len(), 1);
    }

    #[test]
    fn unmovable_file_is_not_applied_twice() {
        let inbox = Inbox::new("handled");
        inbox.put(&["2026-12-21T09-00-00_clock_in.txt"]);
        let mut store = AppStore::default();
        let mut handled = HashSet::from(["2026-12-21T09-00-00_clock_in.txt".to_string()]);
        let outcome = process(&inbox.0, &mut store, &mut handled, |_| Ok(())).unwrap();
        assert!(outcome.applied.is_empty() && store.records.is_empty());
    }

    #[test]
    fn status_text_follows_the_day() {
        let at = |hm: &str| {
            parse_local_dt("2026-12-21", hm)
                .unwrap()
                .and_local_timezone(Local)
                .unwrap()
        };
        let mut store = AppStore::default();
        assert_eq!(status_text(&store, at("08:00")), "12/21 · 출근 전");
        let mut press = |action: &str, hm: &str| {
            assert!(apply_action_at(&mut store, action, at(hm)));
            status_text(&store, at(hm))
        };
        assert_eq!(press("clock_in", "09:00"), "12/21 · 근무 중\n09:00 출근");
        assert_eq!(
            press("lunch", "12:00"),
            "12/21 · 점심 중 (12:00부터)\n09:00 출근"
        );
        assert_eq!(press("end_break", "13:00"), "12/21 · 근무 중\n09:00 출근");
        press("outing", "15:00");
        press("end_break", "15:10");
        assert_eq!(
            press("outing", "16:00"),
            "12/21 · 외출 중 (16:00부터)\n09:00 출근"
        );
        press("end_break", "16:20");
        assert_eq!(
            press("clock_out", "18:30"),
            "12/21 · 퇴근함\n09:00~18:30 · 근무 8시간 0분"
        );
    }

    #[test]
    fn status_of_an_overnight_shift_keeps_its_start_date() {
        let mut store = AppStore::default();
        let at = |date: &str, hm: &str| {
            parse_local_dt(date, hm)
                .unwrap()
                .and_local_timezone(Local)
                .unwrap()
        };
        apply_action_at(&mut store, "clock_in", at("2026-12-21", "22:00"));
        assert_eq!(
            status_text(&store, at("2026-12-22", "01:00")),
            "12/21 · 근무 중\n22:00 출근"
        );
    }

    #[test]
    fn status_file_replaces_the_pending_note_and_is_not_an_event() {
        let inbox = Inbox::new("status");
        inbox.put(&[STATUS_FILE]);
        sync_status(&inbox.0, "12/21 · 근무 중");
        let path = inbox.0.join(STATUS_FILE);
        assert_eq!(fs::read_to_string(&path).unwrap(), "12/21 · 근무 중");
        let before = fs::metadata(&path).unwrap().modified().unwrap();
        sync_status(&inbox.0, "12/21 · 근무 중");
        assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), before);
        assert_eq!(parse_event(STATUS_FILE), None);
    }
}
