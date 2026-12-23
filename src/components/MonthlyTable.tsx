import { useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  List,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { WorkRecord } from "../types";
import {
  calculateRecordStats,
  formatDateWithWeekday,
  formatDuration,
  formatShortBreak,
  getBreakDetailText,
} from "../utils/time";
import { MonthlyCalendar } from "./MonthlyCalendar";

type ViewMode = "list" | "calendar";

const VIEW_MODE_KEY = "commute-tracker-month-view";

const VIEW_OPTIONS = [
  { mode: "list", label: "목록", Icon: List },
  { mode: "calendar", label: "캘린더", Icon: CalendarDays },
] as const;

interface MonthlyTableProps {
  year: number;
  month: number;
  isCurrentMonth: boolean;
  records: WorkRecord[];
  now: Date;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onGoCurrentMonth: () => void;
  onAddRecord: (date?: string) => void;
  onEditRecord: (record: WorkRecord) => void;
  onDeleteRecord: (date: string) => void;
}

function getBreakTags(record: WorkRecord): string {
  const tags: string[] = [];
  if (record.lunch?.start) tags.push("점심");
  if (record.dinner?.start) tags.push("저녁");
  if (record.outings.length > 0) {
    tags.push(
      record.outings.length > 1 ? `외출 ${record.outings.length}` : "외출"
    );
  }
  return tags.join("·");
}

export function MonthlyTable({
  year,
  month,
  isCurrentMonth,
  records,
  now,
  onPrevMonth,
  onNextMonth,
  onGoCurrentMonth,
  onAddRecord,
  onEditRecord,
  onDeleteRecord,
}: MonthlyTableProps) {
  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    localStorage.getItem(VIEW_MODE_KEY) === "calendar" ? "calendar" : "list"
  );

  const handleChangeView = (mode: ViewMode) => {
    setViewMode(mode);
    setConfirmDeleteDate(null);
    localStorage.setItem(VIEW_MODE_KEY, mode);
  };

  const sorted = [...records].sort((a, b) => b.date.localeCompare(a.date));

  const totalMinutes = sorted.reduce(
    (sum, r) => sum + calculateRecordStats(r, now).netWorkMinutes,
    0
  );
  const workDays = sorted.length;
  const avgMinutes = workDays > 0 ? Math.round(totalMinutes / workDays) : 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-[#E5E2DA] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DA] px-6 py-3.5">
        <div className="flex items-center gap-3">
          <h2 className="text-[13px] font-semibold text-[#171717]">월별 기록</h2>
          <div className="inline-flex items-center rounded-lg border border-[#E5E2DA] bg-[#FAF9F6] p-0.5">
            <button
              type="button"
              onClick={onPrevMonth}
              aria-label="이전 달"
              className="rounded-md p-1 text-[#6B6963] transition hover:bg-white hover:text-[#171717]"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
            <span className="min-w-[96px] text-center text-[12.5px] font-semibold text-[#171717] tabular-nums">
              {year}년 {month}월
            </span>
            <button
              type="button"
              onClick={onNextMonth}
              aria-label="다음 달"
              className="rounded-md p-1 text-[#6B6963] transition hover:bg-white hover:text-[#171717]"
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </div>
          {!isCurrentMonth && (
            <button
              type="button"
              onClick={onGoCurrentMonth}
              className="rounded-lg border border-[#E5E2DA] px-2.5 py-1 text-[11.5px] font-medium text-[#6B6963] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6] hover:text-[#171717]"
            >
              이번 달
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="보기 방식"
            className="inline-flex items-center rounded-lg border border-[#E5E2DA] bg-[#FAF9F6] p-0.5"
          >
            {VIEW_OPTIONS.map(({ mode, label, Icon }) => (
              <button
                key={mode}
                type="button"
                onClick={() => handleChangeView(mode)}
                aria-pressed={viewMode === mode}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition ${
                  viewMode === mode
                    ? "bg-white text-[#171717] shadow-[0_0_0_1px_#D4D0C5]"
                    : "text-[#6B6963] hover:text-[#171717]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onAddRecord()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6]"
          >
            <Plus className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.85} />
            기록 추가
          </button>
        </div>
      </div>

      {viewMode === "calendar" ? (
        <MonthlyCalendar
          year={year}
          month={month}
          records={records}
          now={now}
          onAddRecord={onAddRecord}
          onEditRecord={onEditRecord}
        />
      ) : (
        <div className="max-h-[340px] overflow-x-auto overflow-y-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="sticky top-0 z-10 border-b border-[#E5E2DA] bg-[#FAF9F6]">
              <tr className="text-[11px] font-medium text-[#6B6963]">
                <th className="py-2 pr-3 pl-6">날짜</th>
                <th className="px-3 py-2">출근</th>
                <th className="px-3 py-2">퇴근</th>
                <th className="px-3 py-2">쉬는 시간</th>
                <th className="px-3 py-2">근무</th>
                <th className="py-2 pr-6 pl-3 text-right">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EDE6]">
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center">
                    <p className="text-xs text-[#6B6963]">
                      {year}년 {month}월 기록이 아직 없어요.
                    </p>
                    <button
                      type="button"
                      onClick={() => onAddRecord()}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-white"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.85} />
                      첫 기록 추가하기
                    </button>
                  </td>
                </tr>
              ) : (
                sorted.map((record) => {
                  const stats = calculateRecordStats(record, now);
                  const { label, weekday, isWeekend } = formatDateWithWeekday(record.date);
                  const breakDetail = getBreakDetailText(record);
                  const breakTags = getBreakTags(record);
                  const isConfirming = confirmDeleteDate === record.date;

                  return (
                    <tr
                      key={record.date}
                      onClick={() => onEditRecord(record)}
                      className="group cursor-pointer transition hover:bg-[#FAF9F6]"
                    >
                      <td className="py-2.5 pr-3 pl-6 whitespace-nowrap">
                        <span className="font-medium text-[#171717] tabular-nums">
                          {label}
                        </span>
                        <span
                          className={`ml-1.5 text-[11.5px] ${
                            isWeekend ? "text-[#9A5B25]" : "text-[#6B6963]"
                          }`}
                        >
                          ({weekday})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[#171717] tabular-nums whitespace-nowrap">
                        {record.clockIn}
                      </td>
                      <td className="px-3 py-2.5 text-[#171717] tabular-nums whitespace-nowrap">
                        {record.clockOut ? (
                          <span className="inline-flex items-center gap-1.5">
                            {record.clockOut}
                            {stats.isOvernight && (
                              <span className="rounded border border-[#E5E2DA] bg-[#F6F5F1] px-1.5 py-0.5 text-[10.5px] font-medium text-[#6B6963]">
                                +1일
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                            {stats.status === "outing"
                              ? "외출 중"
                              : stats.status === "lunch"
                                ? "점심 중"
                                : stats.status === "dinner"
                                  ? "저녁 중"
                                  : "근무 중"}
                          </span>
                        )}
                      </td>
                      <td
                        className="px-3 py-2.5 text-[#6B6963] tabular-nums whitespace-nowrap"
                        title={breakDetail || undefined}
                      >
                        <span>{formatShortBreak(stats.totalBreakMinutes)}</span>
                        {breakTags && (
                          <span className="ml-1.5 text-[11px] text-[#6B6963]">
                            ({breakTags})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#171717] tabular-nums whitespace-nowrap">
                        {formatDuration(stats.netWorkMinutes)}
                      </td>
                      <td
                        className="py-2 pr-6 pl-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteRecord(record.date);
                                setConfirmDeleteDate(null);
                              }}
                              className="rounded-md bg-[#BE123C] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#9F1239]"
                            >
                              삭제
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDate(null)}
                              className="rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-[11px] text-[#6B6963] hover:text-[#171717]"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1 opacity-55 transition group-hover:opacity-100 group-focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={() => onEditRecord(record)}
                              aria-label={`${label} 기록 수정`}
                              className="rounded-md p-2 text-[#6B6963] transition hover:bg-[#EFECE4] hover:text-[#171717]"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDate(record.date)}
                              aria-label={`${label} 기록 삭제`}
                              className="rounded-md p-2 text-[#6B6963] transition hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {workDays > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E2DA] bg-[#FAF9F6]/60 px-6 py-3 text-xs text-[#6B6963]">
          <span>
            총 <strong className="font-semibold text-[#171717]">{workDays}일</strong> 근무
          </span>
          <div className="flex items-center gap-4 tabular-nums">
            <span>
              월 합계{" "}
              <strong className="font-semibold text-[#171717]">
                {formatDuration(totalMinutes)}
              </strong>
            </span>
            <span className="text-[#D4D0C5]">|</span>
            <span>
              일 평균{" "}
              <strong className="font-semibold text-[#171717]">
                {formatDuration(avgMinutes)}
              </strong>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
