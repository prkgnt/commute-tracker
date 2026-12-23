import { Plus } from "lucide-react";
import type { WorkRecord } from "../types";
import {
  calculateRecordStats,
  formatDateWithWeekday,
  formatDuration,
  getBreakDetailText,
  getDateStr,
  getMonthGrid,
} from "../utils/time";
import { STATUS_META } from "./StatusCard";

interface MonthlyCalendarProps {
  year: number;
  month: number;
  records: WorkRecord[];
  now: Date;
  onAddRecord: (date: string) => void;
  onEditRecord: (record: WorkRecord) => void;
}

// 주간 합계(월~일)와 같은 기준으로 월요일부터 시작한다.
const WEEKDAY_HEADERS = ["월", "화", "수", "목", "금", "토", "일"];

const CELL_CLASS = "flex min-h-[72px] flex-col px-2 py-1.5 text-left";

function DayNumber({
  date,
  isToday,
  isFuture,
}: {
  date: string;
  isToday: boolean;
  isFuture: boolean;
}) {
  const { isWeekend } = formatDateWithWeekday(date);
  const color = isToday
    ? "bg-[#171717] font-semibold text-white"
    : isWeekend
      ? "text-[#9A5B25]"
      : isFuture
        ? "text-[#6B6963]"
        : "text-[#171717]";
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full text-[11.5px] font-medium tabular-nums ${color}`}
    >
      {Number(date.slice(8))}
    </span>
  );
}

export function MonthlyCalendar({
  year,
  month,
  records,
  now,
  onAddRecord,
  onEditRecord,
}: MonthlyCalendarProps) {
  const todayStr = getDateStr(now);
  const recordByDate = new Map(records.map((r) => [r.date, r]));

  return (
    <div>
      <div
        aria-hidden="true"
        className="grid grid-cols-7 gap-px border-b border-[#E5E2DA] bg-[#FAF9F6] text-[11px] font-medium"
      >
        {WEEKDAY_HEADERS.map((weekday, i) => (
          <span
            key={weekday}
            className={`px-3 py-2 ${i >= 5 ? "text-[#9A5B25]" : "text-[#6B6963]"}`}
          >
            {weekday}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-px bg-[#E5E2DA]">
        {getMonthGrid(year, month).map((date, i) => {
          if (!date) {
            return <div key={`blank-${i}`} className="bg-[#FAF9F6]" />;
          }

          const { label, weekday } = formatDateWithWeekday(date);
          const isToday = date === todayStr;
          const isFuture = date > todayStr;
          const dayNumber = (
            <DayNumber date={date} isToday={isToday} isFuture={isFuture} />
          );
          const record = recordByDate.get(date);

          if (!record) {
            if (isFuture) {
              return (
                <div key={date} className={`${CELL_CLASS} bg-[#FAF9F6]`}>
                  <span className="flex">{dayNumber}</span>
                </div>
              );
            }
            return (
              <button
                key={date}
                type="button"
                onClick={() => onAddRecord(date)}
                aria-label={`${label} (${weekday}) 기록 없음, 기록 추가`}
                aria-current={isToday ? "date" : undefined}
                className={`${CELL_CLASS} group bg-[#FAF9F6] transition hover:bg-white focus-visible:-outline-offset-2`}
              >
                <span className="flex w-full items-center justify-between">
                  {dayNumber}
                  <Plus
                    className="h-3.5 w-3.5 text-[#6B6963] opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"
                    strokeWidth={1.85}
                  />
                </span>
              </button>
            );
          }

          const stats = calculateRecordStats(record, now);
          const meta = STATUS_META[stats.status];
          const isOpen = !record.clockOut;
          const duration = formatDuration(stats.netWorkMinutes);
          const breakDetail = getBreakDetailText(record);
          const ariaLabel = [
            `${label} (${weekday})`,
            `출근 ${record.clockIn}`,
            isOpen
              ? meta.label
              : `퇴근 ${stats.isOvernight ? "다음 날 " : ""}${record.clockOut}`,
            `근무 ${duration}`,
            breakDetail,
            "기록 수정",
          ]
            .filter(Boolean)
            .join(", ");

          return (
            <button
              key={date}
              type="button"
              onClick={() => onEditRecord(record)}
              aria-label={ariaLabel}
              aria-current={isToday ? "date" : undefined}
              title={breakDetail || undefined}
              className={`${CELL_CLASS} bg-white transition hover:bg-[#F6F5F1] focus-visible:-outline-offset-2`}
            >
              <span className="flex w-full items-center justify-between">
                {dayNumber}
                {isOpen ? (
                  <span
                    className={`inline-flex items-center gap-1 text-[10.5px] font-medium whitespace-nowrap ${meta.detailTextClass}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                    {meta.label}
                  </span>
                ) : (
                  stats.isOvernight && (
                    <span className="text-[10.5px] font-medium text-[#6B6963]">
                      +1일
                    </span>
                  )
                )}
              </span>
              <span className="mt-auto pt-1 text-[12.5px] font-semibold tracking-[-0.01em] text-[#171717] tabular-nums whitespace-nowrap">
                {duration}
              </span>
              <span className="text-[11px] text-[#6B6963] tabular-nums whitespace-nowrap">
                {record.clockIn}–{record.clockOut}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
