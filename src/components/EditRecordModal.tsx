import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Coffee, DoorOpen, Plus, Trash2, Utensils, X } from "lucide-react";
import type { TimeRange, WorkRecord } from "../types";
import {
  type BreakKind,
  calculateRecordStats,
  formatDuration,
  formatShortBreak,
  getRecentTimeRange,
  rangeDurationMinutes,
} from "../utils/time";

interface EditRecordModalProps {
  isOpen: boolean;
  initialRecord?: WorkRecord;
  defaultDate: string;
  existingDates: string[];
  onClose: () => void;
  onSave: (record: WorkRecord, originalDate?: string) => void;
  onDelete?: (date: string) => void;
}

function cleanRange(range: TimeRange): TimeRange | undefined {
  const start = range.start.trim();
  const end = range.end?.trim() || "";
  if (!start) return undefined;
  return end ? { start, end } : { start };
}

export function EditRecordModal({
  isOpen,
  initialRecord,
  defaultDate,
  existingDates,
  onClose,
  onSave,
  onDelete,
}: EditRecordModalProps) {
  const [date, setDate] = useState(defaultDate);
  const [clockIn, setClockIn] = useState("09:00");
  const [clockOut, setClockOut] = useState("");
  const [lunchStart, setLunchStart] = useState("");
  const [lunchEnd, setLunchEnd] = useState("");
  const [dinnerStart, setDinnerStart] = useState("");
  const [dinnerEnd, setDinnerEnd] = useState("");
  const [outings, setOutings] = useState<TimeRange[]>([]);
  const [showLunch, setShowLunch] = useState(false);
  const [showDinner, setShowDinner] = useState(false);
  const [quickPick, setQuickPick] = useState<{
    minutes: number;
    start: string;
    end: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setConfirmDelete(false);
    setConfirmOverwrite(false);
    setQuickPick(null);
    if (initialRecord) {
      setDate(initialRecord.date);
      setClockIn(initialRecord.clockIn);
      setClockOut(initialRecord.clockOut ?? "");
      setLunchStart(initialRecord.lunch?.start ?? "");
      setLunchEnd(initialRecord.lunch?.end ?? "");
      setDinnerStart(initialRecord.dinner?.start ?? "");
      setDinnerEnd(initialRecord.dinner?.end ?? "");
      setOutings(
        initialRecord.outings.map((o) => ({ start: o.start, end: o.end ?? "" }))
      );
      setShowLunch(Boolean(initialRecord.lunch?.start || initialRecord.lunch?.end));
      setShowDinner(Boolean(initialRecord.dinner?.start || initialRecord.dinner?.end));
    } else {
      setDate(defaultDate);
      setClockIn("09:00");
      setClockOut("18:00");
      setLunchStart("12:00");
      setLunchEnd("13:00");
      setDinnerStart("");
      setDinnerEnd("");
      setOutings([]);
      setShowLunch(true);
      setShowDinner(false);
    }
  }, [isOpen, initialRecord, defaultDate]);

  useEffect(() => {
    if (!isOpen) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const container = dialogRef.current;
    const getFocusable = () =>
      Array.from(
        container?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );

    requestAnimationFrame(() => {
      const first = getFocusable()[0];
      first?.focus();
    });

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab") {
        const focusables = getFocusable();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      prevFocused?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isDateCollision = Boolean(
    date && existingDates.includes(date) && date !== initialRecord?.date
  );

  const previewRecord: WorkRecord = {
    date,
    clockIn,
    clockOut: clockOut.trim() || undefined,
    lunch: cleanRange({ start: lunchStart, end: lunchEnd }),
    dinner: cleanRange({ start: dinnerStart, end: dinnerEnd }),
    outings: outings
      .map(cleanRange)
      .filter((o): o is TimeRange => Boolean(o)),
  };
  const previewStats = calculateRecordStats(previewRecord);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!date) {
      setError("날짜를 선택해주세요.");
      return;
    }
    if (!clockIn) {
      setError("출근 시각을 입력해주세요.");
      return;
    }
    if (lunchEnd && !lunchStart) {
      setError("점심 시작 시각을 입력해주세요.");
      return;
    }
    if (dinnerEnd && !dinnerStart) {
      setError("저녁 시작 시각을 입력해주세요.");
      return;
    }
    if (outings.some((o) => o.end && !o.start)) {
      setError("외출 시작 시각을 입력해주세요.");
      return;
    }

    if (previewRecord.clockOut) {
      if (
        (previewRecord.lunch?.start && !previewRecord.lunch.end) ||
        (previewRecord.dinner?.start && !previewRecord.dinner.end) ||
        previewRecord.outings.some((o) => o.start && !o.end)
      ) {
        setError("퇴근 완료 기록에서는 점심·저녁·외출 복귀 시각도 입력해주세요.");
        return;
      }

      const maxSingleBreak = 12 * 60;
      const lunchDur = rangeDurationMinutes(previewRecord.lunch);
      const dinnerDur = rangeDurationMinutes(previewRecord.dinner);
      const hasExcessiveOuting = previewRecord.outings.some(
        (o) => rangeDurationMinutes(o) > maxSingleBreak
      );
      if (
        lunchDur > maxSingleBreak ||
        dinnerDur > maxSingleBreak ||
        hasExcessiveOuting ||
        (previewStats.totalSpanMinutes > 0 &&
          previewStats.totalBreakMinutes >= previewStats.totalSpanMinutes)
      ) {
        setError(
          "점심·저녁·외출 복귀 시각이 시작 시각보다 이르거나 전체 근무 시간보다 깁니다. 시각을 확인해주세요."
        );
        return;
      }
    }

    if (isDateCollision && !confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }

    onSave(previewRecord, initialRecord?.date);
  };

  const handleToggleQuickPick = (minutes: number) => {
    setQuickPick((prev) => {
      if (prev?.minutes === minutes) return null;
      const range = getRecentTimeRange(minutes, new Date());
      return { minutes, ...range };
    });
  };

  const handleApplyQuickBreak = (kind: BreakKind) => {
    if (!quickPick) return;
    if (kind === "lunch") {
      setLunchStart(quickPick.start);
      setLunchEnd(quickPick.end);
      setShowLunch(true);
    } else if (kind === "dinner") {
      setDinnerStart(quickPick.start);
      setDinnerEnd(quickPick.end);
      setShowDinner(true);
    } else {
      setOutings((prev) => {
        const nextRange = { start: quickPick.start, end: quickPick.end };
        const last = prev[prev.length - 1];
        if (last && !last.start.trim() && !last.end?.trim()) {
          return [...prev.slice(0, -1), nextRange];
        }
        return [...prev, nextRange];
      });
    }
    setQuickPick(null);
    setError(null);
  };

  const inputClass =
    "mt-1 w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums transition focus:border-[#171717] focus:outline-none";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-record-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E2DA] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E5E2DA] px-6 py-4">
          <h3 id="edit-record-title" className="text-base font-semibold text-[#171717]">
            {initialRecord ? "기록 수정" : "기록 추가"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1 text-[#6B6963] transition hover:bg-[#F6F5F1] hover:text-[#171717]"
          >
            <X className="h-4 w-4" strokeWidth={1.85} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="divide-y divide-[#F0EDE6]">
          <div className="space-y-4 px-6 py-5">
            <div>
              <label
                htmlFor="edit-record-date"
                className="block text-xs font-semibold text-[#6B6963]"
              >
                날짜
              </label>
              <input
                id="edit-record-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setConfirmOverwrite(false);
                }}
                className={inputClass}
              />
            </div>

            <div>
              <div className="block text-xs font-semibold text-[#6B6963]">
                출근 · 퇴근
              </div>
              <div className="mt-1 grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-clock-in"
                    className="block text-[11px] text-[#6B6963]"
                  >
                    출근
                  </label>
                  <input
                    id="edit-clock-in"
                    type="time"
                    value={clockIn}
                    onChange={(e) => setClockIn(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="edit-clock-out"
                      className="text-[11px] text-[#6B6963]"
                    >
                      퇴근
                    </label>
                    {clockOut && (
                      <button
                        type="button"
                        onClick={() => setClockOut("")}
                        className="text-[11px] text-[#6B6963] hover:text-[#171717]"
                      >
                        지우기
                      </button>
                    )}
                  </div>
                  <input
                    id="edit-clock-out"
                    type="time"
                    value={clockOut}
                    onChange={(e) => setClockOut(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[11.5px] text-[#6B6963]">
                퇴근이 출근보다 이른 시각이면 다음 날로 계산해요.
              </p>
            </div>
          </div>

          <div className="space-y-4 bg-[#FAF9F6]/60 px-6 py-5">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#6B6963]">
                    빠른 휴식 추가
                  </span>
                  <span className="text-[11px] text-[#6B6963]">
                    현재 시각 기준
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleQuickPick(30)}
                    className={`rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition ${
                      quickPick?.minutes === 30
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-[#E5E2DA] bg-white text-[#171717] hover:border-[#D4D0C5]"
                    }`}
                  >
                    최근 30분
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleQuickPick(60)}
                    className={`rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition ${
                      quickPick?.minutes === 60
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-[#E5E2DA] bg-white text-[#171717] hover:border-[#D4D0C5]"
                    }`}
                  >
                    최근 1시간
                  </button>
                </div>
              </div>

              {quickPick && (
                <div className="mt-2.5 rounded-xl border border-[#E5E2DA] bg-white p-3">
                  <div className="flex items-center justify-between text-[11.5px] text-[#6B6963]">
                    <span className="tabular-nums">
                      <strong className="font-semibold text-[#171717]">
                        {quickPick.start} ~ {quickPick.end}
                      </strong>{" "}
                      ({quickPick.minutes === 60 ? "1시간" : `${quickPick.minutes}분`}) · 추가할 종류를 선택하세요
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuickPick(null)}
                      className="text-[11px] text-[#6B6963] hover:text-[#171717]"
                    >
                      취소
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => handleApplyQuickBreak("lunch")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-white"
                    >
                      <Utensils className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                      {lunchStart || lunchEnd ? "점심 변경" : "점심"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyQuickBreak("dinner")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-white"
                    >
                      <Coffee className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                      {dinnerStart || dinnerEnd ? "저녁 변경" : "저녁"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyQuickBreak("outing")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-white"
                    >
                      <DoorOpen className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
                      외출
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#6B6963]">점심</span>
                {!showLunch && (
                  <button
                    type="button"
                    onClick={() => setShowLunch(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#171717] hover:border-[#D4D0C5]"
                  >
                    <Plus className="h-3 w-3 text-[#6B6963]" strokeWidth={1.85} />
                    점심 추가
                  </button>
                )}
              </div>
              {!showLunch ? (
                <p className="mt-1.5 text-xs text-[#6B6963]">
                  등록된 점심 기록이 없어요.
                </p>
              ) : (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="edit-lunch-start"
                    type="time"
                    aria-label="점심 시작"
                    value={lunchStart}
                    onChange={(e) => setLunchStart(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
                  />
                  <span className="text-xs text-[#6B6963]">~</span>
                  <input
                    id="edit-lunch-end"
                    type="time"
                    aria-label="점심 복귀"
                    value={lunchEnd}
                    onChange={(e) => setLunchEnd(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="점심 삭제"
                    onClick={() => {
                      setLunchStart("");
                      setLunchEnd("");
                      setShowLunch(false);
                    }}
                    className="rounded-md p-1.5 text-[#6B6963] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#6B6963]">저녁</span>
                {!showDinner && (
                  <button
                    type="button"
                    onClick={() => setShowDinner(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#171717] hover:border-[#D4D0C5]"
                  >
                    <Plus className="h-3 w-3 text-[#6B6963]" strokeWidth={1.85} />
                    저녁 추가
                  </button>
                )}
              </div>
              {!showDinner ? (
                <p className="mt-1.5 text-xs text-[#6B6963]">
                  등록된 저녁 기록이 없어요.
                </p>
              ) : (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="edit-dinner-start"
                    type="time"
                    aria-label="저녁 시작"
                    value={dinnerStart}
                    onChange={(e) => setDinnerStart(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
                  />
                  <span className="text-xs text-[#6B6963]">~</span>
                  <input
                    id="edit-dinner-end"
                    type="time"
                    aria-label="저녁 복귀"
                    value={dinnerEnd}
                    onChange={(e) => setDinnerEnd(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="저녁 삭제"
                    onClick={() => {
                      setDinnerStart("");
                      setDinnerEnd("");
                      setShowDinner(false);
                    }}
                    className="rounded-md p-1.5 text-[#6B6963] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#6B6963]">외출</span>
                <button
                  type="button"
                  onClick={() =>
                    setOutings((prev) => [...prev, { start: "", end: "" }])
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#171717] hover:border-[#D4D0C5]"
                >
                  <Plus className="h-3 w-3 text-[#6B6963]" strokeWidth={1.85} />
                  외출 추가
                </button>
              </div>
              {outings.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#6B6963]">
                  등록된 외출 기록이 없어요.
                </p>
              ) : (
                <div className="mt-2 space-y-2">
                  {outings.map((o, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="time"
                        aria-label={`외출 ${idx + 1} 시작`}
                        value={o.start}
                        onChange={(e) =>
                          setOutings((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, start: e.target.value } : item
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
                      />
                      <span className="text-xs text-[#6B6963]">~</span>
                      <input
                        type="time"
                        aria-label={`외출 ${idx + 1} 복귀`}
                        value={o.end ?? ""}
                        onChange={(e) =>
                          setOutings((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, end: e.target.value } : item
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label={`외출 ${idx + 1} 삭제`}
                        onClick={() =>
                          setOutings((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded-md p-1.5 text-[#6B6963] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="px-6 py-4">
            <div className="flex items-center justify-between rounded-lg border border-[#E5E2DA] bg-[#F6F5F1] px-4 py-2.5 text-xs">
              <span className="text-[#6B6963]">계산된 근무시간</span>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-[#6B6963]">
                  쉬는 시간 {formatShortBreak(previewStats.totalBreakMinutes)}
                </span>
                <strong className="text-sm font-semibold text-[#171717]">
                  {formatDuration(previewStats.netWorkMinutes)}
                </strong>
              </div>
            </div>

            {isDateCollision && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                <div>
                  <p className="font-medium">
                    {date} 날짜에 이미 기록이 있어요.
                  </p>
                  <p className="mt-0.5 text-[11px]">
                    {confirmOverwrite
                      ? "아래 '기존 기록 덮어쓰기' 버튼을 누르면 기존 기록이 교체됩니다."
                      : "저장 버튼을 누르면 기존 기록 덮어쓰기 여부를 한 번 더 확인합니다."}
                  </p>
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="mt-3 text-xs font-medium text-[#BE123C]">
                {error}
              </p>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              <div>
                {initialRecord && onDelete && (
                  confirmDelete ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onDelete(initialRecord.date)}
                        className="rounded-lg bg-[#BE123C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9F1239]"
                      >
                        정말 삭제
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg border border-[#E5E2DA] px-3 py-1.5 text-xs text-[#6B6963] hover:text-[#171717]"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="rounded-lg border border-[#E5E2DA] px-3 py-1.5 text-xs font-medium text-[#BE123C] hover:border-[#FECDD3] hover:bg-[#FFF1F2]"
                    >
                      기록 삭제
                    </button>
                  )
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#E5E2DA] px-4 py-1.5 text-[13px] font-medium text-[#6B6963] hover:bg-[#FAF9F6] hover:text-[#171717]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className={`rounded-lg px-5 py-1.5 text-[13px] font-medium text-white ${
                    confirmOverwrite
                      ? "bg-[#B45309] hover:bg-[#92400E]"
                      : "bg-[#171717] hover:bg-[#2E2E2B]"
                  }`}
                >
                  {confirmOverwrite ? "기존 기록 덮어쓰기" : "저장"}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
