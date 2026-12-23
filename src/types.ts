export interface TimeRange {
  start: string; // "HH:mm"
  end?: string;  // "HH:mm" (진행 중이면 undefined)
}

export interface WorkRecord {
  date: string;         // "YYYY-MM-DD" (출근 기준일)
  clockIn: string;      // "HH:mm"
  clockOut?: string;    // "HH:mm"
  lunch?: TimeRange;
  dinner?: TimeRange;
  outings: TimeRange[];
}

export interface Settings {
  weeklyTargetHours: number;  // 주 기준 (월~일)
  monthlyTargetHours: number; // 월 기준 (1일~말일)
}

export interface AppStore {
  version: 1;
  settings: Settings;
  records: Record<string, WorkRecord>; // key: "YYYY-MM-DD"
}

export type WorkStatus =
  | "idle"
  | "working"
  | "lunch"
  | "dinner"
  | "outing"
  | "done";

export interface RecordStats {
  status: WorkStatus;
  isOvernight: boolean;
  totalSpanMinutes: number;
  lunchMinutes: number;
  dinnerMinutes: number;
  outingMinutes: number;
  totalBreakMinutes: number;
  netWorkMinutes: number;
}
