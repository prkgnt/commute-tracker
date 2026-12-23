import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Clock, Settings as SettingsIcon } from "lucide-react";
import { EditRecordModal } from "./components/EditRecordModal";
import { MonthlyTable } from "./components/MonthlyTable";
import { SettingsModal } from "./components/SettingsModal";
import { StatusCard } from "./components/StatusCard";
import type { AppStore, Settings, WorkRecord } from "./types";
import {
  DEFAULT_STORE,
  exportFile,
  isTauriRuntime,
  loadAppStore,
  parseStore,
  saveAppStore,
} from "./utils/storage";
import {
  applyAutoClockOut,
  calculateRecordStats,
  cancelClockOutRecord,
  clockOutRecord,
  findActiveRecord,
  formatDateWithWeekday,
  formatHHMM,
  getDateStr,
  getMonthPrefix,
  getWeekBounds,
  hasOpenWorkRecord,
  pad2,
  recordsToCSV,
} from "./utils/time";

interface ToastState {
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const BREAK_LABELS: Record<"lunch" | "dinner" | "outing", string> = {
  lunch: "점심",
  dinner: "저녁",
  outing: "외출",
};

export function App() {
  const [store, setStore] = useState<AppStore>(DEFAULT_STORE);
  const [isLoading, setIsLoading] = useState(true);
  const [now, setNow] = useState<Date>(() => new Date());

  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth() + 1);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<WorkRecord | undefined>(
    undefined
  );
  const [newRecordDate, setNewRecordDate] = useState<string | undefined>(
    undefined
  );
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((next: string | ToastState) => {
    setToast(typeof next === "string" ? { message: next } : next);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.onUndo ? 6000 : 3200;
    const timer = setTimeout(() => setToast(null), duration);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let active = true;
    loadAppStore()
      .then((loaded) => {
        if (active) setStore(loaded);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 5_000);
    return () => clearInterval(timer);
  }, []);

  const openAddModal = useCallback((date?: string) => {
    setEditingRecord(undefined);
    setNewRecordDate(date);
    setEditModalOpen(true);
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (editModalOpen || settingsModalOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        openAddModal();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [editModalOpen, settingsModalOpen, openAddModal]);

  const persistStore = useCallback(
    (updater: (prev: AppStore) => AppStore) => {
      setStore((prev) => {
        const next = updater(prev);
        saveAppStore(next).catch((err) => {
          console.error("saveAppStore failed:", err);
          showToast("저장에 실패했습니다. 다시 시도해주세요.");
        });
        return next;
      });
    },
    [showToast]
  );

  const todayStr = getDateStr(now);

  useEffect(() => {
    if (isLoading) return;
    const result = applyAutoClockOut(store, now);
    if (!result.changed) return;

    setStore(result.store);
    saveAppStore(result.store).catch((err) => {
      console.error("saveAppStore failed during auto clock-out:", err);
    });

    const latest = [...result.closed].sort((a, b) =>
      b.date.localeCompare(a.date)
    )[0];
    if (latest) {
      showToast(
        `${latest.date} ${BREAK_LABELS[latest.reason]}이 8시간을 넘어 ${latest.clockOut} 기준으로 자동 퇴근 처리됐어요.`
      );
    }
  }, [store, now, isLoading, showToast]);

  // 자정과 무관하게 퇴근하지 않은 진행 중 기록이 있으면 그 교대를 이어받는다.
  const activeRecord = useMemo(
    () => findActiveRecord(store.records, todayStr),
    [store.records, todayStr]
  );

  const activeStats = useMemo(
    () => calculateRecordStats(activeRecord, now),
    [activeRecord, now]
  );

  const weeklyMinutes = useMemo(() => {
    const { start, end } = getWeekBounds(now);
    return Object.values(store.records)
      .filter((r) => r.date >= start && r.date <= end)
      .reduce((sum, r) => sum + calculateRecordStats(r, now).netWorkMinutes, 0);
  }, [store.records, now]);

  const currentMonthPrefix = getMonthPrefix(
    now.getFullYear(),
    now.getMonth() + 1
  );
  const currentMonthMinutes = useMemo(() => {
    return Object.values(store.records)
      .filter((r) => r.date.startsWith(currentMonthPrefix))
      .reduce((sum, r) => sum + calculateRecordStats(r, now).netWorkMinutes, 0);
  }, [store.records, currentMonthPrefix, now]);

  const viewMonthPrefix = getMonthPrefix(viewYear, viewMonth);
  const viewMonthRecords = useMemo(
    () =>
      Object.values(store.records).filter((r) =>
        r.date.startsWith(viewMonthPrefix)
      ),
    [store.records, viewMonthPrefix]
  );

  const existingDates = useMemo(() => Object.keys(store.records), [store.records]);

  const handleClockIn = () => {
    const current = new Date();
    const evaluated = applyAutoClockOut(store, current);
    if (hasOpenWorkRecord(evaluated.store.records)) {
      if (evaluated.changed) {
        persistStore(() => evaluated.store);
      }
      showToast("현재 근무 중이라 출근을 시작할 수 없어요. 먼저 퇴근 처리해주세요.");
      return;
    }

    const dateKey = getDateStr(current);
    if (evaluated.store.records[dateKey]) {
      if (evaluated.changed) {
        persistStore(() => evaluated.store);
      }
      showToast(`${dateKey} 기록이 이미 있어요.`);
      return;
    }

    const timeStr = formatHHMM(current);
    persistStore((prev) => {
      const latest = applyAutoClockOut(prev, current).store;
      if (hasOpenWorkRecord(latest.records) || latest.records[dateKey]) {
        return latest;
      }
      return {
        ...latest,
        records: {
          ...latest.records,
          [dateKey]: {
            date: dateKey,
            clockIn: timeStr,
            outings: [],
          },
        },
      };
    });
    setNow(current);
    setViewYear(current.getFullYear());
    setViewMonth(current.getMonth() + 1);
    showToast(`${timeStr} 출근이 기록됐어요.`);
  };

  const handleStartBreak = (kind: "lunch" | "dinner" | "outing") => {
    if (!activeRecord) return;
    const current = new Date();
    const timeStr = formatHHMM(current);
    const targetDate = activeRecord.date;

    persistStore((prev) => {
      const rec = prev.records[targetDate];
      if (!rec) return prev;
      const updated: WorkRecord = { ...rec };
      if (kind === "lunch") {
        updated.lunch = { start: timeStr };
      } else if (kind === "dinner") {
        updated.dinner = { start: timeStr };
      } else {
        updated.outings = [...rec.outings, { start: timeStr }];
      }
      return {
        ...prev,
        records: { ...prev.records, [targetDate]: updated },
      };
    });
    setNow(current);
    showToast(`${timeStr} ${BREAK_LABELS[kind]} 시작을 기록했어요.`);
  };

  const handleEndBreak = () => {
    if (!activeRecord) return;
    const current = new Date();
    const timeStr = formatHHMM(current);
    const targetDate = activeRecord.date;

    persistStore((prev) => {
      const rec = prev.records[targetDate];
      if (!rec) return prev;
      const updated: WorkRecord = {
        ...rec,
        outings: [...rec.outings],
      };
      if (updated.lunch && !updated.lunch.end) {
        updated.lunch = { ...updated.lunch, end: timeStr };
      } else if (updated.dinner && !updated.dinner.end) {
        updated.dinner = { ...updated.dinner, end: timeStr };
      } else {
        updated.outings = updated.outings.map((o) =>
          o.start && !o.end ? { ...o, end: timeStr } : o
        );
      }
      return {
        ...prev,
        records: { ...prev.records, [targetDate]: updated },
      };
    });
    setNow(current);
    showToast(`${timeStr} 복귀를 기록했어요.`);
  };

  const handleClockOut = () => {
    if (!activeRecord) return;
    const current = new Date();
    const preview = clockOutRecord(activeRecord, current);
    if (!preview) return;
    const targetDate = activeRecord.date;

    persistStore((prev) => {
      const rec = prev.records[targetDate];
      if (!rec) return prev;
      const closed = clockOutRecord(rec, current);
      if (!closed) return prev;
      return {
        ...prev,
        records: { ...prev.records, [targetDate]: closed.record },
      };
    });
    setNow(current);
    showToast(
      preview.closedAtBreak
        ? `${preview.clockOut} ${BREAK_LABELS[preview.closedAtBreak]} 시작 시각 기준으로 퇴근이 기록됐어요.`
        : `${preview.clockOut} 퇴근이 기록됐어요.`
    );
  };

  const handleCancelClockOut = () => {
    if (!activeRecord) return;
    const current = new Date();
    const preview = cancelClockOutRecord(activeRecord, current);
    if (!preview) return;
    const targetDate = activeRecord.date;
    persistStore((prev) => {
      const rec = prev.records[targetDate];
      if (!rec) return prev;
      const cancelled = cancelClockOutRecord(rec, current);
      if (!cancelled) return prev;
      return {
        ...prev,
        records: { ...prev.records, [targetDate]: cancelled.record },
      };
    });
    setNow(current);
    showToast(
      preview.addedOuting
        ? `퇴근을 취소하고 ${preview.addedOuting.start}~${preview.addedOuting.end} 구간을 외출로 기록했어요.`
        : "퇴근 기록을 취소하고 근무 상태로 돌아갔어요."
    );
  };

  useEffect(() => {
    const refreshOnWake = () => {
      if (document.visibilityState === "hidden") return;
      setNow(new Date());
      if (isTauriRuntime()) {
        loadAppStore()
          .then((loaded) => setStore(loaded))
          .catch(() => {});
      }
    };

    window.addEventListener("focus", refreshOnWake);
    document.addEventListener("visibilitychange", refreshOnWake);
    return () => {
      window.removeEventListener("focus", refreshOnWake);
      document.removeEventListener("visibilitychange", refreshOnWake);
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    listen<string>("store-updated", (event) => {
      setStore(parseStore(event.payload));
      setNow(new Date());
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const pending = listen<string>("phone-events", (event) => {
      showToast(event.payload);
    });
    return () => {
      pending.then((unlisten) => unlisten());
    };
  }, [showToast]);

  const handleSaveRecord = (record: WorkRecord, originalDate?: string) => {
    persistStore((prev) => {
      const nextRecords = { ...prev.records };
      if (originalDate && originalDate !== record.date) {
        delete nextRecords[originalDate];
      }
      nextRecords[record.date] = record;
      return { ...prev, records: nextRecords };
    });
    setEditModalOpen(false);
    setEditingRecord(undefined);
    showToast(`${record.date} 기록을 저장했어요.`);
  };

  const handleDeleteRecord = (date: string) => {
    const removed = store.records[date];
    persistStore((prev) => {
      const nextRecords = { ...prev.records };
      delete nextRecords[date];
      return { ...prev, records: nextRecords };
    });
    setEditModalOpen(false);
    setEditingRecord(undefined);
    showToast({
      message: `${date} 기록을 삭제했어요.`,
      undoLabel: removed ? "되돌리기" : undefined,
      onUndo: removed
        ? () => {
            persistStore((prev) => ({
              ...prev,
              records: { ...prev.records, [date]: removed },
            }));
            setToast({ message: `${date} 기록을 복원했어요.` });
          }
        : undefined,
    });
  };

  const handleSaveSettings = (settings: Settings) => {
    persistStore((prev) => ({ ...prev, settings }));
    showToast("기준 시간을 저장했어요.");
  };

  const handleExportCSV = async () => {
    try {
      const csv = recordsToCSV(viewMonthRecords, now);
      const filename = `출퇴근기록_${viewYear}-${pad2(viewMonth)}.csv`;
      const savedPath = await exportFile(filename, csv, "text/csv;charset=utf-8");
      showToast(`CSV 저장 완료: ${savedPath}`);
    } catch (err) {
      console.error(err);
      showToast("CSV 내보내기에 실패했어요.");
    }
  };

  const handleExportJSON = async () => {
    try {
      const filename = `출퇴근기록_백업_${todayStr}.json`;
      const content = JSON.stringify(store, null, 2);
      const savedPath = await exportFile(filename, content, "application/json");
      showToast(`JSON 백업 완료: ${savedPath}`);
    } catch (err) {
      console.error(err);
      showToast("JSON 백업에 실패했어요.");
    }
  };

  const handleImportJSON = (imported: AppStore) => {
    const previousSnapshot = store;
    persistStore(() => imported);
    showToast({
      message: `백업에서 ${Object.keys(imported.records).length}건의 기록을 불러왔어요.`,
      undoLabel: "되돌리기",
      onUndo: () => {
        persistStore(() => previousSnapshot);
        setToast({ message: "이전 기록으로 되돌렸어요." });
      },
    });
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const isCurrentMonth =
    viewYear === now.getFullYear() && viewMonth === now.getMonth() + 1;
  const { label: todayLabel, weekday: todayWeekday } =
    formatDateWithWeekday(todayStr);

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#171717]">
      <div className="mx-auto max-w-4xl px-6 py-5">
        <header className="flex items-center justify-between gap-3 border-b border-[#E5E2DA] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E2DA] bg-white text-[#171717]">
              <Clock className="h-4 w-4" strokeWidth={1.85} />
            </div>
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-[17px] font-semibold tracking-[-0.02em] text-[#171717]">
                출퇴근 기록
              </h1>
              <span className="text-xs text-[#6B6963] tabular-nums">
                {now.getFullYear()}년 {todayLabel} ({todayWeekday})
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:border-[#D4D0C5] hover:bg-[#FAF9F6]"
          >
            <SettingsIcon className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
            설정
          </button>
        </header>

        <main className="mt-5 space-y-4">
          <StatusCard
            isLoading={isLoading}
            todayStr={todayStr}
            activeRecord={activeRecord}
            activeStats={activeStats}
            now={now}
            weeklyMinutes={weeklyMinutes}
            monthlyMinutes={currentMonthMinutes}
            settings={store.settings}
            onClockIn={handleClockIn}
            onStartBreak={handleStartBreak}
            onEndBreak={handleEndBreak}
            onClockOut={handleClockOut}
            onCancelClockOut={handleCancelClockOut}
            onEditToday={() => {
              if (!activeRecord) return;
              setEditingRecord(activeRecord);
              setEditModalOpen(true);
            }}
          />

          <MonthlyTable
            year={viewYear}
            month={viewMonth}
            isCurrentMonth={isCurrentMonth}
            records={viewMonthRecords}
            now={now}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            onGoCurrentMonth={() => {
              setViewYear(now.getFullYear());
              setViewMonth(now.getMonth() + 1);
            }}
            onAddRecord={openAddModal}
            onEditRecord={(record) => {
              setEditingRecord(record);
              setEditModalOpen(true);
            }}
            onDeleteRecord={handleDeleteRecord}
          />
        </main>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[#D4D0C5] bg-[#171717] px-4 py-2.5 text-xs font-medium text-[#F6F5F1] shadow-lg"
        >
          <span>{toast.message}</span>
          {toast.onUndo && toast.undoLabel && (
            <button
              type="button"
              onClick={toast.onUndo}
              className="rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/25"
            >
              {toast.undoLabel}
            </button>
          )}
        </div>
      )}

      <EditRecordModal
        isOpen={editModalOpen}
        initialRecord={editingRecord}
        defaultDate={newRecordDate ?? todayStr}
        existingDates={existingDates}
        onClose={() => {
          setEditModalOpen(false);
          setEditingRecord(undefined);
        }}
        onSave={handleSaveRecord}
        onDelete={handleDeleteRecord}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        settings={store.settings}
        viewYear={viewYear}
        viewMonth={viewMonth}
        existingCount={existingDates.length}
        onClose={() => setSettingsModalOpen(false)}
        onSaveSettings={handleSaveSettings}
        onExportCSV={handleExportCSV}
        onExportJSON={handleExportJSON}
        onImportJSON={handleImportJSON}
      />
    </div>
  );
}

export default App;
