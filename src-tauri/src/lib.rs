use chrono::{
    DateTime, Datelike, Duration as ChronoDuration, Local, NaiveDate, NaiveDateTime, NaiveTime,
    Timelike,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};

mod phone_inbox;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TimeRange {
    pub start: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkRecord {
    pub date: String,
    pub clock_in: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clock_out: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lunch: Option<TimeRange>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dinner: Option<TimeRange>,
    #[serde(default)]
    pub outings: Vec<TimeRange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "default_weekly_hours")]
    pub weekly_target_hours: f64,
    #[serde(default = "default_monthly_hours")]
    pub monthly_target_hours: f64,
}

fn default_weekly_hours() -> f64 {
    40.0
}

fn default_monthly_hours() -> f64 {
    160.0
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            weekly_target_hours: default_weekly_hours(),
            monthly_target_hours: default_monthly_hours(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStore {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default)]
    pub records: HashMap<String, WorkRecord>,
}

fn default_version() -> u32 {
    1
}

impl Default for AppStore {
    fn default() -> Self {
        Self {
            version: 1,
            settings: Settings::default(),
            records: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TraySnapshot {
    pub title: String,
    pub status: String,
    pub lunch_done: bool,
    pub dinner_done: bool,
}

const AUTO_CLOCK_OUT_MINUTES: i64 = 8 * 60;

struct AppState {
    store: Mutex<AppStore>,
    last_title: Mutex<String>,
    last_menu_key: Mutex<(String, bool, bool)>,
}

fn parse_hhmm(value: &str) -> Option<i32> {
    let trimmed = value.trim();
    let (h_str, m_str) = trimmed.split_once(':')?;
    if m_str.len() != 2 {
        return None;
    }
    let h: i32 = h_str.parse().ok()?;
    let m: i32 = m_str.parse().ok()?;
    if !(0..=23).contains(&h) || !(0..=59).contains(&m) {
        return None;
    }
    Some(h * 60 + m)
}

fn diff_minutes_overnight(start_min: i32, end_min: i32) -> i32 {
    if end_min < start_min {
        end_min + 24 * 60 - start_min
    } else {
        end_min - start_min
    }
}

fn range_duration_minutes(range: &TimeRange, fallback_end: Option<i32>) -> i32 {
    let Some(start_min) = parse_hhmm(&range.start) else {
        return 0;
    };
    let end_min = match range.end.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(end_str) => match parse_hhmm(end_str) {
            Some(m) => m,
            None => return 0,
        },
        None => match fallback_end {
            Some(m) => m,
            None => return 0,
        },
    };
    diff_minutes_overnight(start_min, end_min)
}

fn get_record_status(record: Option<&WorkRecord>) -> &'static str {
    let Some(r) = record else {
        return "idle";
    };
    if r.clock_in.trim().is_empty() {
        return "idle";
    }
    if r.clock_out.as_deref().is_some_and(|s| !s.trim().is_empty()) {
        return "done";
    }
    if r.lunch.as_ref().is_some_and(|l| {
        !l.start.trim().is_empty() && l.end.as_deref().is_none_or(|e| e.trim().is_empty())
    }) {
        return "lunch";
    }
    if r.dinner.as_ref().is_some_and(|d| {
        !d.start.trim().is_empty() && d.end.as_deref().is_none_or(|e| e.trim().is_empty())
    }) {
        return "dinner";
    }
    if r.outings.iter().any(|o| {
        !o.start.trim().is_empty() && o.end.as_deref().is_none_or(|e| e.trim().is_empty())
    }) {
        return "outing";
    }
    "working"
}

fn date_key(date: NaiveDate) -> String {
    format!("{:04}-{:02}-{:02}", date.year(), date.month(), date.day())
}

fn parse_local_dt(date_str: &str, hhmm: &str) -> Option<NaiveDateTime> {
    let date = NaiveDate::parse_from_str(date_str.trim(), "%Y-%m-%d").ok()?;
    let mins = parse_hhmm(hhmm)?;
    let time = NaiveTime::from_hms_opt((mins / 60) as u32, (mins % 60) as u32, 0)?;
    Some(NaiveDateTime::new(date, time))
}

fn to_minute_naive(now: DateTime<Local>) -> NaiveDateTime {
    let naive = now.naive_local();
    NaiveDateTime::new(
        naive.date(),
        NaiveTime::from_hms_opt(naive.hour(), naive.minute(), 0).unwrap_or(naive.time()),
    )
}

fn format_naive_hhmm(dt: NaiveDateTime) -> String {
    format!("{:02}:{:02}", dt.hour(), dt.minute())
}

fn break_start_dt(
    clock_in_dt: NaiveDateTime,
    date_str: &str,
    start_hhmm: &str,
) -> Option<NaiveDateTime> {
    let dt = parse_local_dt(date_str, start_hhmm)?;
    if dt < clock_in_dt {
        Some(dt + ChronoDuration::days(1))
    } else {
        Some(dt)
    }
}

fn open_break_duration_minutes(
    record: &WorkRecord,
    range: &TimeRange,
    now_dt: NaiveDateTime,
) -> i64 {
    if range.start.trim().is_empty() {
        return 0;
    }
    if range
        .end
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
    {
        return i64::from(range_duration_minutes(range, None));
    }
    let Some(clock_in_dt) = parse_local_dt(&record.date, &record.clock_in) else {
        return 0;
    };
    let Some(start_dt) = break_start_dt(clock_in_dt, &record.date, &range.start) else {
        return 0;
    };
    (now_dt - start_dt).num_minutes().max(0)
}

fn is_open_work_record(record: &WorkRecord) -> bool {
    !record.clock_in.trim().is_empty()
        && record
            .clock_out
            .as_deref()
            .is_none_or(|s| s.trim().is_empty())
}

fn has_open_work_record(store: &AppStore) -> bool {
    store.records.values().any(is_open_work_record)
}

fn find_active_record_key(store: &AppStore, today_str: &str) -> Option<String> {
    store
        .records
        .iter()
        .filter(|(_, r)| is_open_work_record(r))
        .map(|(k, _)| k.clone())
        .max()
        .or_else(|| {
            store
                .records
                .contains_key(today_str)
                .then(|| today_str.to_string())
        })
}

fn compute_net_work_minutes(record: &WorkRecord, now: DateTime<Local>) -> i64 {
    let clock_out_min = record
        .clock_out
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .and_then(parse_hhmm);

    if let Some(out_min) = clock_out_min {
        let Some(start_min) = parse_hhmm(&record.clock_in) else {
            return 0;
        };
        let total_span = diff_minutes_overnight(start_min, out_min);
        let fallback = Some(out_min);
        let lunch = record
            .lunch
            .as_ref()
            .map_or(0, |l| range_duration_minutes(l, fallback));
        let dinner = record
            .dinner
            .as_ref()
            .map_or(0, |d| range_duration_minutes(d, fallback));
        let outing: i32 = record
            .outings
            .iter()
            .map(|o| range_duration_minutes(o, fallback))
            .sum();
        return i64::from((total_span - (lunch + dinner + outing)).max(0));
    }

    let Some(clock_in_dt) = parse_local_dt(&record.date, &record.clock_in) else {
        return 0;
    };
    let now_dt = to_minute_naive(now);
    let total_span = (now_dt - clock_in_dt).num_minutes().max(0);
    let lunch = record
        .lunch
        .as_ref()
        .map_or(0, |l| open_break_duration_minutes(record, l, now_dt));
    let dinner = record
        .dinner
        .as_ref()
        .map_or(0, |d| open_break_duration_minutes(record, d, now_dt));
    let outing: i64 = record
        .outings
        .iter()
        .map(|o| open_break_duration_minutes(record, o, now_dt))
        .sum();
    (total_span - (lunch + dinner + outing)).max(0)
}

fn close_or_drop_break_at(
    range: Option<TimeRange>,
    clock_in_dt: NaiveDateTime,
    date_str: &str,
    target_dt: NaiveDateTime,
    clock_out_str: &str,
) -> Option<TimeRange> {
    let r = range?;
    if r.start.trim().is_empty() {
        return None;
    }
    if r.end.as_deref().is_some_and(|s| !s.trim().is_empty()) {
        return Some(r);
    }
    let start_dt = break_start_dt(clock_in_dt, date_str, &r.start)?;
    if start_dt >= target_dt {
        None
    } else {
        Some(TimeRange {
            start: r.start,
            end: Some(clock_out_str.to_string()),
        })
    }
}

fn find_earliest_open_break(
    record: &WorkRecord,
    clock_in_dt: NaiveDateTime,
) -> Option<NaiveDateTime> {
    let mut earliest: Option<NaiveDateTime> = None;
    let ranges = record
        .lunch
        .iter()
        .chain(record.dinner.iter())
        .chain(record.outings.iter());

    for r in ranges {
        if r.start.trim().is_empty() || r.end.as_deref().is_some_and(|e| !e.trim().is_empty()) {
            continue;
        }
        if let Some(start_dt) = break_start_dt(clock_in_dt, &record.date, &r.start) {
            earliest = Some(match earliest {
                Some(prev) if prev <= start_dt => prev,
                _ => start_dt,
            });
        }
    }
    earliest
}

fn close_record_at_target(
    record: &mut WorkRecord,
    clock_in_dt: NaiveDateTime,
    target_dt: NaiveDateTime,
) {
    let clock_out_str = format_naive_hhmm(target_dt);
    record.clock_out = Some(clock_out_str.clone());
    let lunch = record.lunch.take();
    let dinner = record.dinner.take();
    record.lunch = close_or_drop_break_at(
        lunch,
        clock_in_dt,
        &record.date,
        target_dt,
        &clock_out_str,
    );
    record.dinner = close_or_drop_break_at(
        dinner,
        clock_in_dt,
        &record.date,
        target_dt,
        &clock_out_str,
    );
    let old_outings = std::mem::take(&mut record.outings);
    record.outings = old_outings
        .into_iter()
        .filter_map(|o| {
            close_or_drop_break_at(Some(o), clock_in_dt, &record.date, target_dt, &clock_out_str)
        })
        .collect();
}

pub fn apply_auto_clock_out_to_record(record: &mut WorkRecord, now: DateTime<Local>) -> bool {
    if !is_open_work_record(record) {
        return false;
    }
    let Some(clock_in_dt) = parse_local_dt(&record.date, &record.clock_in) else {
        return false;
    };
    let now_dt = to_minute_naive(now);

    // 점심·저녁·외출 중 어떤 휴식이든 8시간을 넘겨 미복귀 상태면 해당 휴식 시작 시각으로 자동 퇴근
    if let Some(break_start) = find_earliest_open_break(record, clock_in_dt) {
        if (now_dt - break_start).num_minutes() > AUTO_CLOCK_OUT_MINUTES {
            close_record_at_target(record, clock_in_dt, break_start);
            return true;
        }
    }

    false
}

pub fn clock_out_record(record: &mut WorkRecord, now: DateTime<Local>) -> bool {
    if !is_open_work_record(record) {
        return false;
    }
    if let Some(clock_in_dt) = parse_local_dt(&record.date, &record.clock_in) {
        if let Some(break_start) = find_earliest_open_break(record, clock_in_dt) {
            close_record_at_target(record, clock_in_dt, break_start);
            return true;
        }
    }
    record.clock_out = Some(format_naive_hhmm(to_minute_naive(now)));
    true
}

pub fn apply_auto_clock_out(store: &mut AppStore, now: DateTime<Local>) -> bool {
    let mut changed = false;
    for rec in store.records.values_mut() {
        if apply_auto_clock_out_to_record(rec, now) {
            changed = true;
        }
    }
    changed
}

pub fn cancel_clock_out_record(record: &mut WorkRecord, now: DateTime<Local>) -> bool {
    let Some(clock_out_str) = record.clock_out.take() else {
        return false;
    };
    if clock_out_str.trim().is_empty() {
        return false;
    }
    let now_dt = to_minute_naive(now);
    if let Some(clock_in_dt) = parse_local_dt(&record.date, &record.clock_in) {
        if let Some(clock_out_dt) = break_start_dt(clock_in_dt, &record.date, &clock_out_str) {
            if now_dt > clock_out_dt {
                record.outings.push(TimeRange {
                    start: format_naive_hhmm(clock_out_dt),
                    end: Some(format_naive_hhmm(now_dt)),
                });
            }
        }
    }
    true
}

fn format_tray_title(status: &str, net_work_minutes: i32) -> String {
    let safe = net_work_minutes.max(0);
    let h = safe / 60;
    let m = safe % 60;
    let hm = format!("{h}:{m:02}");
    match status {
        "working" => hm,
        "lunch" => format!("점심 {hm}"),
        "dinner" => format!("저녁 {hm}"),
        "outing" => format!("외출 {hm}"),
        "done" => format!("퇴근 {hm}"),
        _ => "출근 전".to_string(),
    }
}

pub fn compute_tray_snapshot(store: &AppStore, now: DateTime<Local>) -> TraySnapshot {
    let today_str = date_key(now.date_naive());
    let active_key = find_active_record_key(store, &today_str);
    let active_record = active_key.as_deref().and_then(|k| store.records.get(k));

    let Some(record) = active_record else {
        return TraySnapshot {
            title: "출근 전".to_string(),
            status: "idle".to_string(),
            lunch_done: false,
            dinner_done: false,
        };
    };

    let status = get_record_status(Some(record));
    if parse_hhmm(&record.clock_in).is_none() {
        return TraySnapshot {
            title: "출근 전".to_string(),
            status: "idle".to_string(),
            lunch_done: false,
            dinner_done: false,
        };
    }

    let net_work_minutes = compute_net_work_minutes(record, now) as i32;

    let lunch_done = record.lunch.as_ref().is_some_and(|l| {
        !l.start.trim().is_empty() && l.end.as_deref().is_some_and(|e| !e.trim().is_empty())
    });
    let dinner_done = record.dinner.as_ref().is_some_and(|d| {
        !d.start.trim().is_empty() && d.end.as_deref().is_some_and(|e| !e.trim().is_empty())
    });

    TraySnapshot {
        title: format_tray_title(status, net_work_minutes),
        status: status.to_string(),
        lunch_done,
        dinner_done,
    }
}

fn store_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("데이터 경로를 찾지 못했습니다: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("데이터 폴더 생성 실패: {e}"))?;
    Ok(dir.join("commute-records.json"))
}

fn parse_store_str(raw: &str) -> AppStore {
    if raw.trim().is_empty() {
        return AppStore::default();
    }
    serde_json::from_str::<AppStore>(raw).unwrap_or_default()
}

fn write_store_atomic(path: &PathBuf, data: &str) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, data).map_err(|e| format!("임시 파일 저장 실패: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("기록 저장 실패: {e}"))?;
    Ok(())
}

fn build_tray_menu(
    app: &tauri::AppHandle,
    status: &str,
    lunch_done: bool,
    dinner_done: bool,
) -> tauri::Result<Menu<tauri::Wry>> {
    let show = MenuItem::with_id(app, "show", "창 열기", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;

    match status {
        "working" => {
            let lunch = MenuItem::with_id(app, "lunch", "점심 시작", !lunch_done, None::<&str>)?;
            let dinner =
                MenuItem::with_id(app, "dinner", "저녁 시작", !dinner_done, None::<&str>)?;
            let outing = MenuItem::with_id(app, "outing", "외출 시작", true, None::<&str>)?;
            let clock_out = MenuItem::with_id(app, "clock_out", "퇴근하기", true, None::<&str>)?;
            Menu::with_items(
                app,
                &[&show, &sep1, &lunch, &dinner, &outing, &clock_out, &sep2, &quit],
            )
        }
        "lunch" | "dinner" | "outing" => {
            let end_break = MenuItem::with_id(app, "end_break", "복귀하기", true, None::<&str>)?;
            let clock_out = MenuItem::with_id(app, "clock_out", "퇴근하기", true, None::<&str>)?;
            Menu::with_items(app, &[&show, &sep1, &end_break, &clock_out, &sep2, &quit])
        }
        "done" => {
            let cancel =
                MenuItem::with_id(app, "cancel_clock_out", "퇴근 취소", true, None::<&str>)?;
            Menu::with_items(app, &[&show, &sep1, &cancel, &sep2, &quit])
        }
        _ => {
            let clock_in = MenuItem::with_id(app, "clock_in", "출근하기", true, None::<&str>)?;
            Menu::with_items(app, &[&show, &sep1, &clock_in, &sep2, &quit])
        }
    }
}

fn refresh_tray(app: &tauri::AppHandle) {
    let now = Local::now();
    let state = app.state::<AppState>();
    let (store_snapshot, serialized_auto) = {
        let Ok(mut guard) = state.store.lock() else {
            return;
        };
        let changed = apply_auto_clock_out(&mut guard, now);
        let serialized = if changed {
            serde_json::to_string_pretty(&*guard).ok()
        } else {
            None
        };
        (guard.clone(), serialized)
    };

    if let Some(serialized) = serialized_auto {
        if let Ok(path) = store_path(app) {
            let _ = write_store_atomic(&path, &serialized);
        }
        let _ = app.emit("store-updated", serialized);
    }

    let snap = compute_tray_snapshot(&store_snapshot, now);

    let need_title = {
        let Ok(mut last) = state.last_title.lock() else {
            return;
        };
        if *last != snap.title {
            *last = snap.title.clone();
            true
        } else {
            false
        }
    };

    let menu_key = (snap.status.clone(), snap.lunch_done, snap.dinner_done);
    let need_menu = {
        let Ok(mut last) = state.last_menu_key.lock() else {
            return;
        };
        if *last != menu_key {
            *last = menu_key;
            true
        } else {
            false
        }
    };

    if !need_title && !need_menu {
        return;
    }

    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(tray) = app_handle.tray_by_id("main-tray") else {
            return;
        };
        if need_title {
            let _ = tray.set_title(Some(&snap.title));
        }
        if need_menu {
            if let Ok(menu) = build_tray_menu(
                &app_handle,
                &snap.status,
                snap.lunch_done,
                snap.dinner_done,
            ) {
                let _ = tray.set_menu(Some(menu));
            }
        }
    });
}

/// 지정한 시각(now)에 버튼을 누른 것으로 보고 기록을 바꾼다. 바뀐 것이 있으면 true.
fn apply_action_at(store: &mut AppStore, action: &str, now: DateTime<Local>) -> bool {
    let today_str = date_key(now.date_naive());
    let time_str = format!("{:02}:{:02}", now.hour(), now.minute());

    let mut changed = apply_auto_clock_out(store, now);
    let active_key = find_active_record_key(store, &today_str);

    match action {
        "clock_in" => {
            if !has_open_work_record(store) && !store.records.contains_key(&today_str) {
                store.records.insert(
                    today_str.clone(),
                    WorkRecord {
                        date: today_str,
                        clock_in: time_str,
                        clock_out: None,
                        lunch: None,
                        dinner: None,
                        outings: Vec::new(),
                    },
                );
                changed = true;
            }
        }
        "lunch" => {
            if let Some(key) = active_key {
                if let Some(rec) = store.records.get_mut(&key) {
                    if is_open_work_record(rec) {
                        rec.lunch = Some(TimeRange {
                            start: time_str,
                            end: None,
                        });
                        changed = true;
                    }
                }
            }
        }
        "dinner" => {
            if let Some(key) = active_key {
                if let Some(rec) = store.records.get_mut(&key) {
                    if is_open_work_record(rec) {
                        rec.dinner = Some(TimeRange {
                            start: time_str,
                            end: None,
                        });
                        changed = true;
                    }
                }
            }
        }
        "outing" => {
            if let Some(key) = active_key {
                if let Some(rec) = store.records.get_mut(&key) {
                    if is_open_work_record(rec) {
                        rec.outings.push(TimeRange {
                            start: time_str,
                            end: None,
                        });
                        changed = true;
                    }
                }
            }
        }
        "end_break" => {
            if let Some(key) = active_key {
                if let Some(rec) = store.records.get_mut(&key) {
                    if is_open_work_record(rec) {
                        let mut break_closed = false;
                        if let Some(l) = rec.lunch.as_mut() {
                            if l.end.as_deref().is_none_or(|e| e.trim().is_empty()) {
                                l.end = Some(time_str.clone());
                                break_closed = true;
                            }
                        }
                        if !break_closed {
                            if let Some(d) = rec.dinner.as_mut() {
                                if d.end.as_deref().is_none_or(|e| e.trim().is_empty()) {
                                    d.end = Some(time_str.clone());
                                    break_closed = true;
                                }
                            }
                        }
                        if !break_closed {
                            for o in &mut rec.outings {
                                if !o.start.trim().is_empty()
                                    && o.end.as_deref().is_none_or(|e| e.trim().is_empty())
                                {
                                    o.end = Some(time_str.clone());
                                    break_closed = true;
                                }
                            }
                        }
                        if break_closed {
                            changed = true;
                        }
                    }
                }
            }
        }
        "clock_out" => {
            if let Some(key) = active_key {
                if let Some(rec) = store.records.get_mut(&key) {
                    if clock_out_record(rec, now) {
                        changed = true;
                    }
                }
            }
        }
        "cancel_clock_out" => {
            if let Some(key) = active_key {
                if let Some(rec) = store.records.get_mut(&key) {
                    if cancel_clock_out_record(rec, now) {
                        changed = true;
                    }
                }
            }
        }
        _ => {}
    }

    changed
}

fn apply_tray_action(app: &tauri::AppHandle, action: &str) {
    let now = Local::now();

    let serialized_opt: Option<String> = {
        let state = app.state::<AppState>();
        let Ok(mut store) = state.store.lock() else {
            return;
        };
        if apply_action_at(&mut store, action, now) {
            serde_json::to_string_pretty(&*store).ok()
        } else {
            None
        }
    };

    if let Some(serialized) = serialized_opt {
        if let Ok(path) = store_path(app) {
            let _ = write_store_atomic(&path, &serialized);
        }
        refresh_tray(app);
        let _ = app.emit("store-updated", serialized);
    }
}

#[tauri::command]
fn update_tray(
    app: tauri::AppHandle,
    _title: String,
    _status: String,
    _lunch_done: bool,
    _dinner_done: bool,
) -> Result<(), String> {
    refresh_tray(&app);
    Ok(())
}

#[tauri::command]
fn load_store(app: tauri::AppHandle) -> Result<String, String> {
    let path = store_path(&app)?;
    if !path.exists() {
        return Ok(String::new());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("기록 읽기 실패: {e}"))?;
    let mut parsed = parse_store_str(&raw);
    let changed = apply_auto_clock_out(&mut parsed, Local::now());
    let output = if changed {
        let serialized =
            serde_json::to_string_pretty(&parsed).map_err(|e| format!("기록 직렬화 실패: {e}"))?;
        write_store_atomic(&path, &serialized)?;
        serialized
    } else {
        raw
    };
    if let Ok(mut guard) = app.state::<AppState>().store.lock() {
        *guard = parsed;
    }
    refresh_tray(&app);
    Ok(output)
}

#[tauri::command]
fn save_store(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let path = store_path(&app)?;
    write_store_atomic(&path, &data)?;
    let parsed = parse_store_str(&data);
    if let Ok(mut guard) = app.state::<AppState>().store.lock() {
        *guard = parsed;
    }
    refresh_tray(&app);
    Ok(())
}

#[tauri::command]
fn export_to_downloads(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    let safe_name = filename
        .replace('/', "_")
        .replace('\\', "_")
        .replace("..", "_");
    let dir = app
        .path()
        .download_dir()
        .map_err(|e| format!("다운로드 폴더를 찾지 못했습니다: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("다운로드 폴더 생성 실패: {e}"))?;
    let target = dir.join(safe_name);
    fs::write(&target, content).map_err(|e| format!("파일 내보내기 실패: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn get_data_path(app: tauri::AppHandle) -> Result<String, String> {
    let path = store_path(&app)?;
    Ok(path.to_string_lossy().to_string())
}

fn show_main_window(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let now = Local::now();
            let mut initial_store = match store_path(app.handle()) {
                Ok(path) if path.exists() => fs::read_to_string(&path)
                    .map(|raw| parse_store_str(&raw))
                    .unwrap_or_default(),
                _ => AppStore::default(),
            };
            if apply_auto_clock_out(&mut initial_store, now) {
                if let Ok(path) = store_path(app.handle()) {
                    if let Ok(serialized) = serde_json::to_string_pretty(&initial_store) {
                        let _ = write_store_atomic(&path, &serialized);
                    }
                }
            }
            let initial_snap = compute_tray_snapshot(&initial_store, now);

            app.manage(AppState {
                store: Mutex::new(initial_store),
                last_title: Mutex::new(initial_snap.title.clone()),
                last_menu_key: Mutex::new((
                    initial_snap.status.clone(),
                    initial_snap.lunch_done,
                    initial_snap.dinner_done,
                )),
            });

            let icon = Image::from_bytes(include_bytes!("../icons/tray-clock.png"))?;
            let menu = build_tray_menu(
                app.handle(),
                &initial_snap.status,
                initial_snap.lunch_done,
                initial_snap.dinner_done,
            )?;
            TrayIconBuilder::with_id("main-tray")
                .icon_templated(icon)
                .title(&initial_snap.title)
                .tooltip("출퇴근 기록")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| {
                    let id = event.id().as_ref();
                    match id {
                        "show" => {
                            show_main_window(app);
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        other => {
                            apply_tray_action(app, other);
                        }
                    }
                })
                .build(app)?;

            let bg_handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(5));
                refresh_tray(&bg_handle);
            });

            // iCloud 폴더 접근 허용 창이 떠 있는 동안 메뉴 막대 갱신이 멈추지 않도록 스레드를 나눈다.
            let phone_handle = app.handle().clone();
            std::thread::spawn(move || phone_inbox::watch(&phone_handle));

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                #[cfg(target_os = "macos")]
                {
                    let _ = window
                        .app_handle()
                        .set_activation_policy(tauri::ActivationPolicy::Accessory);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_store,
            save_store,
            export_to_downloads,
            get_data_path,
            update_tray,
            phone_inbox::is_phone_linked,
            phone_inbox::link_phone
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } = event
            {
                if !has_visible_windows {
                    show_main_window(app_handle);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn local_dt(y: i32, mo: u32, d: u32, h: u32, m: u32) -> DateTime<Local> {
        Local.with_ymd_and_hms(y, mo, d, h, m, 0).single().unwrap()
    }

    #[test]
    fn test_parse_and_overnight_diff() {
        assert_eq!(parse_hhmm("09:05"), Some(545));
        assert_eq!(parse_hhmm("23:59"), Some(1439));
        assert_eq!(parse_hhmm("24:00"), None);
        assert_eq!(diff_minutes_overnight(22 * 60, 2 * 60 + 30), 270);
        assert_eq!(diff_minutes_overnight(9 * 60, 18 * 60), 540);
    }

    #[test]
    fn test_snapshot_idle_working_and_breaks() {
        let mut store = AppStore::default();
        let now = local_dt(2026, 12, 10, 14, 30);

        let snap_idle = compute_tray_snapshot(&store, now);
        assert_eq!(snap_idle.title, "출근 전");
        assert_eq!(snap_idle.status, "idle");

        // Clocked in at 09:00, lunch 12:00~13:00, now 14:30 => 4h30m = 4:30
        store.records.insert(
            "2026-12-10".to_string(),
            WorkRecord {
                date: "2026-12-10".to_string(),
                clock_in: "09:00".to_string(),
                clock_out: None,
                lunch: Some(TimeRange {
                    start: "12:00".to_string(),
                    end: Some("13:00".to_string()),
                }),
                dinner: None,
                outings: vec![TimeRange {
                    start: "14:00".to_string(),
                    end: None,
                }],
            },
        );
        // Active outing 14:00~now(14:30) => net is 09:00~14:00 minus 1h lunch = 4:00
        let snap_outing = compute_tray_snapshot(&store, now);
        assert_eq!(snap_outing.status, "outing");
        assert_eq!(snap_outing.title, "외출 4:00");
        assert!(snap_outing.lunch_done);
        assert!(!snap_outing.dinner_done);
    }

    #[test]
    fn test_snapshot_overnight_carryover_and_done() {
        let mut store = AppStore::default();
        store.records.insert(
            "2026-12-09".to_string(),
            WorkRecord {
                date: "2026-12-09".to_string(),
                clock_in: "22:00".to_string(),
                clock_out: None,
                lunch: None,
                dinner: Some(TimeRange {
                    start: "23:30".to_string(),
                    end: Some("00:15".to_string()),
                }),
                outings: Vec::new(),
            },
        );

        let now = local_dt(2026, 12, 10, 2, 30);
        let snap = compute_tray_snapshot(&store, now);
        assert_eq!(snap.status, "working");
        // 22:00 -> 02:30 = 270m, minus 45m dinner = 225m = 3:45
        assert_eq!(snap.title, "3:45");

        store.records.get_mut("2026-12-09").unwrap().clock_out = Some("02:30".to_string());
        // Once clocked out yesterday, today (2026-12-10) should be idle
        let snap_next_day = compute_tray_snapshot(&store, now);
        assert_eq!(snap_next_day.status, "idle");
        assert_eq!(snap_next_day.title, "출근 전");
    }

    #[test]
    fn test_auto_clock_out_outing_over_8h_boundary_and_multiday() {
        let base_rec = WorkRecord {
            date: "2026-12-10".to_string(),
            clock_in: "04:48".to_string(),
            clock_out: None,
            lunch: None,
            dinner: None,
            outings: vec![TimeRange {
                start: "08:34".to_string(),
                end: None,
            }],
        };

        // Exactly 480 minutes since outing start (08:34 -> 16:34) stays open
        let mut at_480 = base_rec.clone();
        assert!(!apply_auto_clock_out_to_record(
            &mut at_480,
            local_dt(2026, 12, 10, 16, 34)
        ));
        assert!(at_480.clock_out.is_none());

        // 481 minutes since outing start (08:34 -> 16:35) closes at 08:34 and drops unreturned outing
        let mut at_481 = base_rec.clone();
        assert!(apply_auto_clock_out_to_record(
            &mut at_481,
            local_dt(2026, 12, 10, 16, 35)
        ));
        assert_eq!(at_481.clock_out.as_deref(), Some("08:34"));
        assert!(at_481.outings.is_empty());

        // Multi-day elapsed still closes cleanly at 08:34
        let mut multiday = base_rec;
        assert!(apply_auto_clock_out_to_record(
            &mut multiday,
            local_dt(2026, 12, 12, 17, 25)
        ));
        assert_eq!(multiday.clock_out.as_deref(), Some("08:34"));
        assert!(multiday.outings.is_empty());

        // Overnight outing: clock in 22:00, outing 01:00 -> +8h1m = 09:01 next day
        let mut overnight = WorkRecord {
            date: "2026-12-10".to_string(),
            clock_in: "22:00".to_string(),
            clock_out: None,
            lunch: None,
            dinner: None,
            outings: vec![
                TimeRange {
                    start: "23:00".to_string(),
                    end: Some("23:30".to_string()),
                },
                TimeRange {
                    start: "01:00".to_string(),
                    end: None,
                },
            ],
        };
        assert!(apply_auto_clock_out_to_record(
            &mut overnight,
            local_dt(2026, 12, 11, 9, 1)
        ));
        assert_eq!(overnight.clock_out.as_deref(), Some("01:00"));
        assert_eq!(overnight.outings.len(), 1);
        assert_eq!(overnight.outings[0].start, "23:00");
    }

    #[test]
    fn test_work_over_8h_does_not_auto_clock_out() {
        // Clock in 09:00, lunch 12:00~13:00 (60m) -> 10h net at 20:00 stays open
        let mut same_day = WorkRecord {
            date: "2026-12-10".to_string(),
            clock_in: "09:00".to_string(),
            clock_out: None,
            lunch: Some(TimeRange {
                start: "12:00".to_string(),
                end: Some("13:00".to_string()),
            }),
            dinner: None,
            outings: Vec::new(),
        };
        assert!(!apply_auto_clock_out_to_record(
            &mut same_day,
            local_dt(2026, 12, 10, 20, 0)
        ));
        assert!(same_day.clock_out.is_none());
        assert_eq!(
            compute_net_work_minutes(&same_day, local_dt(2026, 12, 10, 20, 0)),
            600
        );

        // Overnight shift > 8h also stays open
        let mut overnight = WorkRecord {
            date: "2026-12-10".to_string(),
            clock_in: "22:00".to_string(),
            clock_out: None,
            lunch: None,
            dinner: Some(TimeRange {
                start: "00:00".to_string(),
                end: Some("00:30".to_string()),
            }),
            outings: Vec::new(),
        };
        assert!(!apply_auto_clock_out_to_record(
            &mut overnight,
            local_dt(2026, 12, 11, 8, 30)
        ));
        assert!(overnight.clock_out.is_none());
        assert_eq!(
            compute_net_work_minutes(&overnight, local_dt(2026, 12, 11, 8, 30)),
            600
        );
    }

    #[test]
    fn test_midnight_independent_active_record() {
        let mut store = AppStore::default();
        // Open record from 2 days ago (not yesterday!) while on outing < 8h
        store.records.insert(
            "2026-12-10".to_string(),
            WorkRecord {
                date: "2026-12-10".to_string(),
                clock_in: "09:00".to_string(),
                clock_out: None,
                lunch: None,
                dinner: None,
                outings: vec![TimeRange {
                    start: "11:00".to_string(),
                    end: None,
                }],
            },
        );

        let now_2days = local_dt(2026, 12, 12, 12, 0);
        assert!(has_open_work_record(&store));
        let snap = compute_tray_snapshot(&store, now_2days);
        assert_eq!(snap.status, "outing");
        assert_eq!(snap.title, "외출 2:00");
    }

    #[test]
    fn test_cancel_clock_out_records_outing() {
        // Cancel after 9 minutes: 19:06 -> 19:15 appends outing 19:06~19:15
        let mut rec = WorkRecord {
            date: "2026-12-12".to_string(),
            clock_in: "08:35".to_string(),
            clock_out: Some("19:06".to_string()),
            lunch: None,
            dinner: None,
            outings: Vec::new(),
        };
        let pre_cancel_net = compute_net_work_minutes(&rec, local_dt(2026, 12, 12, 19, 15));
        assert!(cancel_clock_out_record(&mut rec, local_dt(2026, 12, 12, 19, 15)));
        assert!(rec.clock_out.is_none());
        assert_eq!(rec.outings.len(), 1);
        assert_eq!(rec.outings[0].start, "19:06");
        assert_eq!(rec.outings[0].end.as_deref(), Some("19:15"));
        assert_eq!(
            compute_net_work_minutes(&rec, local_dt(2026, 12, 12, 19, 15)),
            pre_cancel_net
        );
        assert_eq!(
            compute_net_work_minutes(&rec, local_dt(2026, 12, 12, 19, 25)),
            pre_cancel_net + 10
        );

        // Same-minute cancel: removes clock_out, does not append outing
        let mut same_min = WorkRecord {
            date: "2026-12-12".to_string(),
            clock_in: "08:35".to_string(),
            clock_out: Some("19:06".to_string()),
            lunch: None,
            dinner: None,
            outings: Vec::new(),
        };
        assert!(cancel_clock_out_record(&mut same_min, local_dt(2026, 12, 12, 19, 6)));
        assert!(same_min.clock_out.is_none());
        assert!(same_min.outings.is_empty());

        // Future clock_out cancel: removes clock_out, does not append outing
        let mut future_out = WorkRecord {
            date: "2026-12-12".to_string(),
            clock_in: "08:35".to_string(),
            clock_out: Some("20:00".to_string()),
            lunch: None,
            dinner: None,
            outings: Vec::new(),
        };
        assert!(cancel_clock_out_record(&mut future_out, local_dt(2026, 12, 12, 19, 15)));
        assert!(future_out.clock_out.is_none());
        assert!(future_out.outings.is_empty());
    }

    #[test]
    fn test_auto_clock_out_lunch_and_dinner_over_8h() {
        // Sunday exact scenario: 06:25 clock in, 08:28~11:10 outing, 12:52 lunch (open)
        let sunday = WorkRecord {
            date: "2026-12-13".to_string(),
            clock_in: "06:25".to_string(),
            clock_out: None,
            lunch: Some(TimeRange {
                start: "12:52".to_string(),
                end: None,
            }),
            dinner: None,
            outings: vec![TimeRange {
                start: "08:28".to_string(),
                end: Some("11:10".to_string()),
            }],
        };

        // At 20:52 (480m since 12:52), stays open
        let mut at_480 = sunday.clone();
        assert!(!apply_auto_clock_out_to_record(
            &mut at_480,
            local_dt(2026, 12, 13, 20, 52)
        ));
        assert!(at_480.clock_out.is_none());

        // At 20:53 (481m) and next day 09:55: closes at 12:52, drops lunch, preserves outing
        for check_dt in [
            local_dt(2026, 12, 13, 20, 53),
            local_dt(2026, 12, 14, 9, 55),
        ] {
            let mut rec = sunday.clone();
            assert!(apply_auto_clock_out_to_record(&mut rec, check_dt));
            assert_eq!(rec.clock_out.as_deref(), Some("12:52"));
            assert!(rec.lunch.is_none());
            assert_eq!(rec.outings.len(), 1);
            assert_eq!(rec.outings[0].start, "08:28");
            assert_eq!(rec.outings[0].end.as_deref(), Some("11:10"));
            assert_eq!(compute_net_work_minutes(&rec, check_dt), 225); // 3h 45m
        }

        // Open dinner > 8h also auto-closes at dinner start and drops dinner
        let mut dinner_rec = WorkRecord {
            date: "2026-12-13".to_string(),
            clock_in: "10:00".to_string(),
            clock_out: None,
            lunch: None,
            dinner: Some(TimeRange {
                start: "18:00".to_string(),
                end: None,
            }),
            outings: Vec::new(),
        };
        assert!(apply_auto_clock_out_to_record(
            &mut dinner_rec,
            local_dt(2026, 12, 14, 2, 1)
        ));
        assert_eq!(dinner_rec.clock_out.as_deref(), Some("18:00"));
        assert!(dinner_rec.dinner.is_none());
        assert_eq!(
            compute_net_work_minutes(&dinner_rec, local_dt(2026, 12, 14, 2, 1)),
            480
        );
    }

    #[test]
    fn test_manual_clock_out_during_break_uses_break_start() {
        // Manual clock out while on lunch (even next day >24h) uses 12:52 and removes lunch
        let sunday_lunch = WorkRecord {
            date: "2026-12-13".to_string(),
            clock_in: "06:25".to_string(),
            clock_out: None,
            lunch: Some(TimeRange {
                start: "12:52".to_string(),
                end: None,
            }),
            dinner: None,
            outings: vec![TimeRange {
                start: "08:28".to_string(),
                end: Some("11:10".to_string()),
            }],
        };

        for now_dt in [
            local_dt(2026, 12, 13, 14, 0),
            local_dt(2026, 12, 14, 9, 55),
        ] {
            let mut rec = sunday_lunch.clone();
            assert!(clock_out_record(&mut rec, now_dt));
            assert_eq!(rec.clock_out.as_deref(), Some("12:52"));
            assert!(rec.lunch.is_none());
            assert_eq!(rec.outings.len(), 1);
            assert_eq!(compute_net_work_minutes(&rec, now_dt), 225);
        }

        // Manual clock out while on outing uses outing.start and removes open outing
        let mut outing_rec = WorkRecord {
            date: "2026-12-13".to_string(),
            clock_in: "09:00".to_string(),
            clock_out: None,
            lunch: None,
            dinner: None,
            outings: vec![TimeRange {
                start: "15:10".to_string(),
                end: None,
            }],
        };
        assert!(clock_out_record(
            &mut outing_rec,
            local_dt(2026, 12, 13, 16, 0)
        ));
        assert_eq!(outing_rec.clock_out.as_deref(), Some("15:10"));
        assert!(outing_rec.outings.is_empty());

        // Manual clock out while working (no open break) uses now
        let mut working_rec = WorkRecord {
            date: "2026-12-13".to_string(),
            clock_in: "09:00".to_string(),
            clock_out: None,
            lunch: Some(TimeRange {
                start: "12:00".to_string(),
                end: Some("13:00".to_string()),
            }),
            dinner: None,
            outings: Vec::new(),
        };
        assert!(clock_out_record(
            &mut working_rec,
            local_dt(2026, 12, 13, 18, 5)
        ));
        assert_eq!(working_rec.clock_out.as_deref(), Some("18:05"));
    }
}
