import {
  Coffee,
  DoorOpen,
  LogIn,
  LogOut,
  Pencil,
  Play,
  RotateCcw,
  Utensils,
} from "lucide-react";
import type { RecordStats, Settings, WorkRecord, WorkStatus } from "../types";
import {
  formatDateWithWeekday,
  formatDuration,
  formatShortBreak,
  getProjectedClockOut,
  openBreakDurationMinutes,
} from "../utils/time";

interface StatusCardProps {
  isLoading: boolean;
  todayStr: string;
  activeRecord?: WorkRecord;
  activeStats: RecordStats;
  now: Date;
  weeklyMinutes: number;
  monthlyMinutes: number;
  settings: Settings;
  onClockIn: () => void;
  onStartBreak: (kind: "lunch" | "dinner" | "outing") => void;
  onEndBreak: () => void;
  onClockOut: () => void;
  onCancelClockOut: () => void;
  onEditToday: () => void;
}

export const STATUS_META: Record<
  WorkStatus,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
    detailTextClass: string;
    pulse: boolean;
  }
> = {
  idle: {
    label: "출근 전",
    badgeClass: "bg-[#F6F5F1] text-[#6B6963] border-[#E5E2DA]",
    dotClass: "bg-[#6B6963]",
    detailTextClass: "text-[#6B6963]",
    pulse: false,
  },
  working: {
    label: "근무 중",
    badgeClass: "bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]",
    dotClass: "bg-[#15803D]",
    detailTextClass: "text-[#15803D]",
    pulse: true,
  },
  lunch: {
    label: "점심 중",
    badgeClass: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    dotClass: "bg-[#B45309]",
    detailTextClass: "text-[#B45309]",
    pulse: true,
  },
  dinner: {
    label: "저녁 중",
    badgeClass: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    dotClass: "bg-[#B45309]",
    detailTextClass: "text-[#B45309]",
    pulse: true,
  },
  outing: {
    label: "외출 중",
    badgeClass: "bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]",
    dotClass: "bg-[#0369A1]",
    detailTextClass: "text-[#0369A1]",
    pulse: true,
  },
  done: {
    label: "퇴근 완료",
    badgeClass: "bg-[#F4F4F5] text-[#3F3F46] border-[#E4E4E7]",
    dotClass: "bg-[#52525B]",
    detailTextClass: "text-[#6B6963]",
    pulse: false,
  },
};

function TargetProgress({
  minutes,
  targetHours,
}: {
  minutes: number;
  targetHours: number;
}) {
  const targetMin = Math.max(1, targetHours * 60);
  const ratio = Math.min(100, Math.round((minutes / targetMin) * 100));
  const diffMin = targetMin - minutes;
  const isDone = diffMin <= 0;

  return (
    <div className="mt-2">
      <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#EAE7DF]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isDone ? "bg-[#15803D]" : "bg-[#171717]"
          }`}
          style={{ width: `${ratio}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] leading-tight text-[#6B6963] tabular-nums">
        <span className="whitespace-nowrap">
          목표 {targetHours}h · {ratio}%
        </span>
        <span
          className={`whitespace-nowrap ${
            isDone ? "font-medium text-[#15803D]" : "text-[#6B6963]"
          }`}
        >
          {isDone
            ? `+${formatShortBreak(Math.abs(diffMin))}`
            : `${formatShortBreak(diffMin)} 남음`}
        </span>
      </div>
    </div>
  );
}

export function StatusCard({
  isLoading,
  todayStr,
  activeRecord,
  activeStats,
  now,
  weeklyMinutes,
  monthlyMinutes,
  settings,
  onClockIn,
  onStartBreak,
  onEndBreak,
  onClockOut,
  onCancelClockOut,
  onEditToday,
}: StatusCardProps) {
  const status = activeStats.status;
  const meta = STATUS_META[status];

  const isCarryover = Boolean(
    activeRecord && activeRecord.date !== todayStr && !activeRecord.clockOut
  );
  const carryoverDateLabel = activeRecord
    ? formatDateWithWeekday(activeRecord.date).label
    : "";

  const lunchDone = Boolean(activeRecord?.lunch?.start && activeRecord?.lunch?.end);
  const dinnerDone = Boolean(activeRecord?.dinner?.start && activeRecord?.dinner?.end);

  let activeBreakDetail: string | null = null;
  if (status === "lunch" && activeRecord?.lunch) {
    const m = openBreakDurationMinutes(activeRecord, activeRecord.lunch, now);
    activeBreakDetail = `점심 ${activeRecord.lunch.start} 시작 · ${formatShortBreak(m)}`;
  } else if (status === "dinner" && activeRecord?.dinner) {
    const m = openBreakDurationMinutes(activeRecord, activeRecord.dinner, now);
    activeBreakDetail = `저녁 ${activeRecord.dinner.start} 시작 · ${formatShortBreak(m)}`;
  } else if (status === "outing" && activeRecord) {
    const open = activeRecord.outings.find((o) => o.start && !o.end);
    if (open) {
      const m = openBreakDurationMinutes(activeRecord, open, now);
      activeBreakDetail = `외출 ${open.start} 시작 · ${formatShortBreak(m)}`;
    }
  }

  const eta = getProjectedClockOut(activeStats, now, 480);

  return (
    <section className="overflow-hidden rounded-2xl border border-[#E5E2DA] bg-white">
      <div className="px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[13px] font-semibold text-[#171717]">
              지금 상태
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
            >
              <span className="relative flex h-1.5 w-1.5">
                {meta.pulse && (
                  <span
                    className={`motion-reduce:animate-none absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${meta.dotClass}`}
                  />
                )}
                <span
                  className={`relative inline-flex h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                />
              </span>
              {meta.label}
            </span>
            {isCarryover && (
              <span className="inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-medium text-[#B45309]">
                {carryoverDateLabel} 출근 진행 중
              </span>
            )}
          </div>

          {activeRecord?.clockIn ? (
            <div className="flex items-center gap-2 text-xs text-[#6B6963] tabular-nums">
              <span>
                출근{" "}
                <strong className="font-semibold text-[#171717]">
                  {activeRecord.clockIn}
                </strong>
              </span>
              {activeRecord.clockOut && (
                <>
                  <span className="text-[#D4D0C5]">/</span>
                  <span>
                    퇴근{" "}
                    <strong className="font-semibold text-[#171717]">
                      {activeRecord.clockOut}
                      {activeStats.isOvernight ? " (+1일)" : ""}
                    </strong>
                  </span>
                </>
              )}
              <button
                type="button"
                onClick={onEditToday}
                aria-label="현재 근무 기록 수정"
                className="ml-1 inline-flex items-center gap-1 rounded-md border border-[#E5E2DA] bg-[#FAF9F6] px-2 py-0.5 text-[11px] font-medium text-[#6B6963] transition hover:border-[#D4D0C5] hover:text-[#171717]"
              >
                <Pencil className="h-3 w-3" strokeWidth={1.75} />
                수정
              </button>
            </div>
          ) : (
            <span className="text-xs text-[#6B6963]">오늘 기록 없음</span>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            {isLoading ? (
              <p className="text-sm text-[#6B6963]">기록을 불러오는 중이에요.</p>
            ) : (
              <>
                <div className="text-[44px] leading-[1.06] font-semibold tracking-[-0.035em] text-[#171717] tabular-nums">
                  {formatDuration(activeStats.netWorkMinutes, true)}
                </div>
                <p className="mt-1.5 text-xs text-[#6B6963]">
                  {isCarryover ? `${carryoverDateLabel}부터 근무 중` : "오늘 일한 시간"}
                  {activeBreakDetail && (
                    <span
                      className={`ml-2 font-medium tabular-nums ${meta.detailTextClass}`}
                    >
                      · {activeBreakDetail}
                    </span>
                  )}
                </p>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {status === "idle" && (
              <button
                type="button"
                disabled={isLoading}
                onClick={onClockIn}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-[#2E2E2B] active:scale-[0.99] disabled:opacity-50"
              >
                <LogIn className="h-3.5 w-3.5" strokeWidth={1.85} />
                출근하기
              </button>
            )}

            {status === "working" && (
              <>
                <button
                  type="button"
                  disabled={lunchDone}
                  onClick={() => onStartBreak("lunch")}
                  title={lunchDone ? "오늘 점심 기록이 이미 있습니다" : undefined}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6] disabled:opacity-40"
                >
                  <Utensils className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                  점심 시작
                </button>
                <button
                  type="button"
                  disabled={dinnerDone}
                  onClick={() => onStartBreak("dinner")}
                  title={dinnerDone ? "오늘 저녁 기록이 이미 있습니다" : undefined}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6] disabled:opacity-40"
                >
                  <Coffee className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                  저녁 시작
                </button>
                <button
                  type="button"
                  onClick={() => onStartBreak("outing")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6]"
                >
                  <DoorOpen className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                  외출 시작
                </button>
                <button
                  type="button"
                  onClick={onClockOut}
                  className="ml-0.5 inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-[#2E2E2B]"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.85} />
                  퇴근하기
                </button>
              </>
            )}

            {(status === "lunch" || status === "dinner" || status === "outing") && (
              <>
                <button
                  type="button"
                  onClick={onEndBreak}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-[#166534]"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.85} />
                  복귀하기
                </button>
                <button
                  type="button"
                  onClick={onClockOut}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-[#2E2E2B]"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.85} />
                  퇴근하기
                </button>
              </>
            )}

            {status === "done" && (
              <>
                <button
                  type="button"
                  onClick={onEditToday}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6]"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                  오늘 기록 수정
                </button>
                <button
                  type="button"
                  onClick={onCancelClockOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#6B6963] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6] hover:text-[#171717]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  퇴근 취소
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 3-Column Metric Strip: 8h ETA / Weekly / Monthly */}
      <div className="grid grid-cols-1 divide-y divide-[#E5E2DA] border-t border-[#E5E2DA] bg-[#FAF9F6]/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#6B6963]">
            {status === "done" ? "오늘 퇴근 시각" : "8시간 기준 퇴근 예정"}
          </div>
          <div className="mt-1 text-xl font-semibold tracking-[-0.02em] text-[#171717] tabular-nums">
            {status === "idle" && "-"}
            {status === "done" && (
              <>
                {activeRecord?.clockOut}
                {activeStats.isOvernight ? " (+1일)" : ""}
              </>
            )}
            {status !== "idle" && status !== "done" && (
              eta.reached
                ? "8시간 달성"
                : `${eta.label}${eta.isNextDay ? " (+1일)" : ""}`
            )}
          </div>
          <div className="mt-2 text-[11px] leading-tight text-[#6B6963] tabular-nums">
            {status === "idle" && "출근하면 예상 시각을 계산해요"}
            {status === "done" &&
              `총 쉬는 시간 ${formatShortBreak(activeStats.totalBreakMinutes)}`}
            {status !== "idle" && status !== "done" && (
              eta.reached
                ? `+${formatShortBreak(activeStats.netWorkMinutes - 480)} 초과 · 쉬는 시간 ${formatShortBreak(activeStats.totalBreakMinutes)}`
                : `${formatShortBreak(eta.remainingMinutes)} 남음 · 쉬는 시간 ${formatShortBreak(activeStats.totalBreakMinutes)}`
            )}
          </div>
        </div>

        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#6B6963]">
            이번 주 (월~일)
          </div>
          <div className="mt-1 text-xl font-semibold tracking-[-0.02em] text-[#171717] tabular-nums">
            {formatDuration(weeklyMinutes)}
          </div>
          <TargetProgress
            minutes={weeklyMinutes}
            targetHours={settings.weeklyTargetHours}
          />
        </div>

        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#6B6963]">
            이번 달 (1일~말일)
          </div>
          <div className="mt-1 text-xl font-semibold tracking-[-0.02em] text-[#171717] tabular-nums">
            {formatDuration(monthlyMinutes)}
          </div>
          <TargetProgress
            minutes={monthlyMinutes}
            targetHours={settings.monthlyTargetHours}
          />
        </div>
      </div>
    </section>
  );
}
