import type { AppStore, RecordStats, TimeRange, WorkRecord, WorkStatus } from "../types";

const DAY_MINUTES = 24 * 60;
const MS_PER_MINUTE = 60_000;
const WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"];

export const AUTO_CLOCK_OUT_MINUTES = 8 * 60;
export type BreakKind = "lunch" | "dinner" | "outing";
export type AutoClockOutReason = BreakKind;

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatHHMM(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function getDateStr(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseHHMM(value?: string): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function parseLocalDateTime(dateStr: string, hhmm: string): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const minOfDay = parseHHMM(hhmm);
  if (!dateMatch || minOfDay === null) return null;
  const y = Number(dateMatch[1]);
  const m = Number(dateMatch[2]);
  const d = Number(dateMatch[3]);
  const h = Math.floor(minOfDay / 60);
  const min = minOfDay % 60;
  const dt = new Date(y, m - 1, d, h, min, 0, 0);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

export function toMinuteDate(now: Date): Date {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
    0,
    0
  );
}

export function getRecentTimeRange(
  minutesAgo: number,
  now: Date = new Date()
): { start: string; end: string } {
  const endDt = toMinuteDate(now);
  const startDt = new Date(endDt.getTime() - minutesAgo * MS_PER_MINUTE);
  return {
    start: formatHHMM(startDt),
    end: formatHHMM(endDt),
  };
}

export function getBreakStartDateTime(
  clockInDt: Date,
  dateStr: string,
  startHHMM: string
): Date | null {
  const dt = parseLocalDateTime(dateStr, startHHMM);
  if (!dt) return null;
  if (dt.getTime() < clockInDt.getTime()) {
    return new Date(dt.getTime() + DAY_MINUTES * MS_PER_MINUTE);
  }
  return dt;
}

export function openBreakDurationMinutes(
  record: WorkRecord,
  range?: TimeRange,
  now: Date = new Date()
): number {
  if (!range || !range.start?.trim()) return 0;
  if (range.end?.trim()) {
    return rangeDurationMinutes(range);
  }
  const clockInDt = parseLocalDateTime(record.date, record.clockIn);
  if (!clockInDt) return 0;
  const breakStartDt = getBreakStartDateTime(clockInDt, record.date, range.start);
  if (!breakStartDt) return 0;
  const nowDt = toMinuteDate(now);
  return Math.max(
    0,
    Math.round((nowDt.getTime() - breakStartDt.getTime()) / MS_PER_MINUTE)
  );
}

/**
 * 시작 시각(start)과 종료 시각(end)의 경과 분 계산.
 * 퇴근/복귀가 시작보다 이른 시각이면 다음 날(+24h)로 계산한다.
 */
export function diffMinutesOvernight(startMin: number, endMin: number): {
  minutes: number;
  overnight: boolean;
} {
  if (endMin < startMin) {
    return { minutes: endMin + DAY_MINUTES - startMin, overnight: true };
  }
  return { minutes: endMin - startMin, overnight: false };
}

export function rangeDurationMinutes(
  range?: TimeRange,
  fallbackEndMin?: number
): number {
  if (!range) return 0;
  const startMin = parseHHMM(range.start);
  if (startMin === null) return 0;

  const endMin = range.end ? parseHHMM(range.end) : fallbackEndMin ?? null;
  if (endMin === null) return 0;

  return diffMinutesOvernight(startMin, endMin).minutes;
}

export function getRecordStatus(record?: WorkRecord): WorkStatus {
  if (!record || !record.clockIn) return "idle";
  if (record.clockOut) return "done";
  if (record.lunch && record.lunch.start && !record.lunch.end) return "lunch";
  if (record.dinner && record.dinner.start && !record.dinner.end) return "dinner";
  if (record.outings.some((o) => o.start && !o.end)) return "outing";
  return "working";
}

export function calculateRecordStats(
  record?: WorkRecord,
  now: Date = new Date()
): RecordStats {
  if (!record || !record.clockIn) {
    return {
      status: "idle",
      isOvernight: false,
      totalSpanMinutes: 0,
      lunchMinutes: 0,
      dinnerMinutes: 0,
      outingMinutes: 0,
      totalBreakMinutes: 0,
      netWorkMinutes: 0,
    };
  }

  const status = getRecordStatus(record);
  const startMin = parseHHMM(record.clockIn);
  if (startMin === null) {
    return {
      status: "idle",
      isOvernight: false,
      totalSpanMinutes: 0,
      lunchMinutes: 0,
      dinnerMinutes: 0,
      outingMinutes: 0,
      totalBreakMinutes: 0,
      netWorkMinutes: 0,
    };
  }

  let totalSpanMinutes = 0;
  let isOvernight = false;
  let lunchMinutes = 0;
  let dinnerMinutes = 0;
  let outingMinutes = 0;

  if (record.clockOut) {
    const outMin = parseHHMM(record.clockOut);
    if (outMin !== null) {
      const diff = diffMinutesOvernight(startMin, outMin);
      totalSpanMinutes = diff.minutes;
      isOvernight = diff.overnight;
    }
    const fallbackEnd = outMin ?? undefined;
    lunchMinutes = rangeDurationMinutes(record.lunch, fallbackEnd);
    dinnerMinutes = rangeDurationMinutes(record.dinner, fallbackEnd);
    outingMinutes = record.outings.reduce(
      (sum, o) => sum + rangeDurationMinutes(o, fallbackEnd),
      0
    );
  } else {
    const clockInDt = parseLocalDateTime(record.date, record.clockIn);
    const nowDt = toMinuteDate(now);
    if (clockInDt) {
      totalSpanMinutes = Math.max(
        0,
        Math.round((nowDt.getTime() - clockInDt.getTime()) / MS_PER_MINUTE)
      );
      isOvernight =
        record.date !== getDateStr(now) &&
        nowDt.getTime() >= clockInDt.getTime();
      lunchMinutes = openBreakDurationMinutes(record, record.lunch, now);
      dinnerMinutes = openBreakDurationMinutes(record, record.dinner, now);
      outingMinutes = record.outings.reduce(
        (sum, o) => sum + openBreakDurationMinutes(record, o, now),
        0
      );
    }
  }

  const totalBreakMinutes = lunchMinutes + dinnerMinutes + outingMinutes;
  const netWorkMinutes = Math.max(0, totalSpanMinutes - totalBreakMinutes);

  return {
    status,
    isOvernight,
    totalSpanMinutes,
    lunchMinutes,
    dinnerMinutes,
    outingMinutes,
    totalBreakMinutes,
    netWorkMinutes,
  };
}

export function isOpenWorkRecord(record?: WorkRecord): boolean {
  return Boolean(record && record.clockIn?.trim() && !record.clockOut?.trim());
}

export function hasOpenWorkRecord(records: Record<string, WorkRecord>): boolean {
  return Object.values(records).some(isOpenWorkRecord);
}

export function findActiveRecord(
  records: Record<string, WorkRecord>,
  todayStr: string
): WorkRecord | undefined {
  const openRecords = Object.values(records).filter(isOpenWorkRecord);
  if (openRecords.length > 0) {
    return openRecords.sort((a, b) => b.date.localeCompare(a.date))[0];
  }
  return records[todayStr];
}

function closeOrDropBreakAt(
  range: TimeRange | undefined,
  clockInDt: Date,
  dateStr: string,
  targetDt: Date,
  clockOutStr: string
): TimeRange | undefined {
  if (!range || !range.start?.trim()) return undefined;
  if (range.end?.trim()) return range;
  const startDt = getBreakStartDateTime(clockInDt, dateStr, range.start);
  if (!startDt || startDt.getTime() >= targetDt.getTime()) {
    return undefined;
  }
  return { start: range.start, end: clockOutStr };
}

function findEarliestOpenBreak(
  record: WorkRecord,
  clockInDt: Date
): { kind: BreakKind; startDt: Date } | null {
  const candidates: Array<{ kind: BreakKind; range?: TimeRange }> = [
    { kind: "lunch", range: record.lunch },
    { kind: "dinner", range: record.dinner },
    ...record.outings.map((range) => ({ kind: "outing" as const, range })),
  ];

  let earliest: { kind: BreakKind; startDt: Date } | null = null;
  for (const { kind, range } of candidates) {
    if (!range || !range.start?.trim() || range.end?.trim()) continue;
    const startDt = getBreakStartDateTime(clockInDt, record.date, range.start);
    if (!startDt) continue;
    if (!earliest || startDt.getTime() < earliest.startDt.getTime()) {
      earliest = { kind, startDt };
    }
  }
  return earliest;
}

function closeRecordAtTarget(
  record: WorkRecord,
  clockInDt: Date,
  targetDt: Date
): WorkRecord {
  const clockOutStr = formatHHMM(targetDt);
  return {
    ...record,
    clockOut: clockOutStr,
    lunch: closeOrDropBreakAt(
      record.lunch,
      clockInDt,
      record.date,
      targetDt,
      clockOutStr
    ),
    dinner: closeOrDropBreakAt(
      record.dinner,
      clockInDt,
      record.date,
      targetDt,
      clockOutStr
    ),
    outings: record.outings
      .map((o) =>
        closeOrDropBreakAt(o, clockInDt, record.date, targetDt, clockOutStr)
      )
      .filter((o): o is TimeRange => Boolean(o)),
  };
}

export function applyAutoClockOutToRecord(
  record: WorkRecord,
  now: Date = new Date()
): { record: WorkRecord; reason: AutoClockOutReason } | null {
  if (!isOpenWorkRecord(record)) return null;
  const clockInDt = parseLocalDateTime(record.date, record.clockIn);
  if (!clockInDt) return null;
  const nowDt = toMinuteDate(now);

  // 점심·저녁·외출 중 어떤 휴식이든 8시간을 넘겨 미복귀 상태면 해당 휴식 시작 시각으로 자동 퇴근
  const openBreak = findEarliestOpenBreak(record, clockInDt);
  if (openBreak) {
    const elapsed = Math.round(
      (nowDt.getTime() - openBreak.startDt.getTime()) / MS_PER_MINUTE
    );
    if (elapsed > AUTO_CLOCK_OUT_MINUTES) {
      return {
        record: closeRecordAtTarget(record, clockInDt, openBreak.startDt),
        reason: openBreak.kind,
      };
    }
  }

  return null;
}

export function clockOutRecord(
  record: WorkRecord,
  now: Date = new Date()
): { record: WorkRecord; clockOut: string; closedAtBreak?: BreakKind } | null {
  if (!isOpenWorkRecord(record)) return null;
  const clockInDt = parseLocalDateTime(record.date, record.clockIn);
  const nowDt = toMinuteDate(now);

  if (clockInDt) {
    const openBreak = findEarliestOpenBreak(record, clockInDt);
    if (openBreak) {
      const closed = closeRecordAtTarget(record, clockInDt, openBreak.startDt);
      return {
        record: closed,
        clockOut: closed.clockOut ?? formatHHMM(openBreak.startDt),
        closedAtBreak: openBreak.kind,
      };
    }
  }

  const clockOutStr = formatHHMM(nowDt);
  return {
    record: {
      ...record,
      clockOut: clockOutStr,
    },
    clockOut: clockOutStr,
  };
}

export function applyAutoClockOut(
  store: AppStore,
  now: Date = new Date()
): {
  store: AppStore;
  changed: boolean;
  closed: Array<{ date: string; clockOut: string; reason: AutoClockOutReason }>;
} {
  let changed = false;
  const nextRecords: Record<string, WorkRecord> = { ...store.records };
  const closed: Array<{ date: string; clockOut: string; reason: AutoClockOutReason }> = [];

  for (const [key, rec] of Object.entries(store.records)) {
    const result = applyAutoClockOutToRecord(rec, now);
    if (result) {
      changed = true;
      nextRecords[key] = result.record;
      closed.push({
        date: result.record.date,
        clockOut: result.record.clockOut ?? "",
        reason: result.reason,
      });
    }
  }

  if (!changed) {
    return { store, changed: false, closed: [] };
  }

  return {
    store: {
      ...store,
      records: nextRecords,
    },
    changed: true,
    closed,
  };
}

export function cancelClockOutRecord(
  record: WorkRecord,
  now: Date = new Date()
): { record: WorkRecord; addedOuting?: TimeRange } | null {
  if (!record.clockOut?.trim()) return null;
  const { clockOut, ...rest } = record;
  const updated: WorkRecord = {
    ...rest,
    outings: [...record.outings],
  };
  const clockInDt = parseLocalDateTime(record.date, record.clockIn);
  const nowDt = toMinuteDate(now);
  const clockOutDt = clockInDt
    ? getBreakStartDateTime(clockInDt, record.date, clockOut)
    : null;
  if (clockOutDt && nowDt.getTime() > clockOutDt.getTime()) {
    const addedOuting: TimeRange = {
      start: formatHHMM(clockOutDt),
      end: formatHHMM(nowDt),
    };
    updated.outings.push(addedOuting);
    return { record: updated, addedOuting };
  }
  return { record: updated };
}

export function formatDuration(totalMinutes: number, padMinutes = false): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}시간 ${padMinutes ? pad2(m) : m}분`;
}

export function formatShortBreak(totalMinutes: number): string {
  if (totalMinutes <= 0) return "-";
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

export function formatDateWithWeekday(dateStr: string): {
  label: string;
  weekday: string;
  isWeekend: boolean;
} {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const day = dt.getDay();
  return {
    label: `${m}월 ${d}일`,
    weekday: WEEKDAYS_KO[day],
    isWeekend: day === 0 || day === 6,
  };
}

/**
 * 월요일~일요일 주간 범위 반환 (YYYY-MM-DD)
 */
export function getWeekBounds(base: Date = new Date()): {
  start: string;
  end: string;
} {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = d.getDay(); // 0=일, 1=월, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: getDateStr(monday), end: getDateStr(sunday) };
}

export function getMonthPrefix(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

/**
 * 월요일 시작 달력 칸 목록. 해당 월에 속하지 않는 앞뒤 칸은 null.
 */
export function getMonthGrid(year: number, month: number): Array<string | null> {
  const leading = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const cellCount = Math.ceil((leading + daysInMonth) / 7) * 7;
  return Array.from({ length: cellCount }, (_, i) => {
    const day = i - leading + 1;
    return day >= 1 && day <= daysInMonth
      ? `${getMonthPrefix(year, month)}-${pad2(day)}`
      : null;
  });
}

export function getBreakDetailText(record: WorkRecord): string {
  const parts: string[] = [];
  if (record.lunch?.start) {
    parts.push(`점심 ${record.lunch.start}~${record.lunch.end ?? "진행 중"}`);
  }
  if (record.dinner?.start) {
    parts.push(`저녁 ${record.dinner.start}~${record.dinner.end ?? "진행 중"}`);
  }
  record.outings.forEach((o, i) => {
    if (o.start) {
      const label = record.outings.length > 1 ? `외출${i + 1}` : "외출";
      parts.push(`${label} ${o.start}~${o.end ?? "진행 중"}`);
    }
  });
  return parts.join(" · ");
}

export function getProjectedClockOut(
  stats: RecordStats,
  now: Date,
  targetMinutes = 480
): {
  label: string;
  remainingMinutes: number;
  reached: boolean;
  isNextDay: boolean;
} {
  if (stats.netWorkMinutes >= targetMinutes) {
    return {
      label: "",
      remainingMinutes: 0,
      reached: true,
      isNextDay: false,
    };
  }
  const remainingMinutes = targetMinutes - stats.netWorkMinutes;
  const eta = new Date(now.getTime() + remainingMinutes * 60_000);
  return {
    label: formatHHMM(eta),
    remainingMinutes,
    reached: false,
    isNextDay: getDateStr(eta) !== getDateStr(now),
  };
}

export function recordsToCSV(records: WorkRecord[], now: Date = new Date()): string {
  const header = ["날짜", "요일", "출근", "퇴근", "자정넘김", "점심(분)", "저녁(분)", "외출(분)", "총휴식(분)", "순수근무(분)", "순수근무"];
  const rows = [...records]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => {
      const stats = calculateRecordStats(r, now);
      const { weekday } = formatDateWithWeekday(r.date);
      return [
        r.date,
        weekday,
        r.clockIn,
        r.clockOut ?? "",
        stats.isOvernight ? "Y" : "",
        String(stats.lunchMinutes),
        String(stats.dinnerMinutes),
        String(stats.outingMinutes),
        String(stats.totalBreakMinutes),
        String(stats.netWorkMinutes),
        formatDuration(stats.netWorkMinutes),
      ];
    });

  const csvBody = [header, ...rows]
    .map((cols) => cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
    .join("\n");

  return `\uFEFF${csvBody}\n`;
}
