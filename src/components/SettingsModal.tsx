import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Download, FileJson, Smartphone, Upload, X } from "lucide-react";
import type { AppStore, Settings, WorkRecord } from "../types";
import { getStoreFilePath, isPhoneLinked, linkPhone } from "../utils/storage";

interface SettingsModalProps {
  isOpen: boolean;
  settings: Settings;
  viewYear: number;
  viewMonth: number;
  existingCount: number;
  onClose: () => void;
  onSaveSettings: (settings: Settings) => void;
  onExportCSV: () => void;
  onExportJSON: () => void;
  onImportJSON: (store: AppStore) => void;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidTimeStr(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,2}:\d{2}$/.test(value.trim());
}

function isValidTimeRange(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  if (!isValidTimeStr(value.start)) return false;
  if (value.end !== undefined && value.end !== "" && !isValidTimeStr(value.end)) {
    return false;
  }
  return true;
}

function validateImportedStore(raw: unknown): AppStore | null {
  if (!isPlainObject(raw)) return null;
  if (!isPlainObject(raw.records)) return null;

  const validatedRecords: Record<string, WorkRecord> = {};
  for (const [key, val] of Object.entries(raw.records)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    if (!isPlainObject(val)) return null;
    if (typeof val.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(val.date)) {
      return null;
    }
    if (!isValidTimeStr(val.clockIn)) return null;
    if (
      val.clockOut !== undefined &&
      val.clockOut !== "" &&
      !isValidTimeStr(val.clockOut)
    ) {
      return null;
    }
    if (val.lunch !== undefined && !isValidTimeRange(val.lunch)) return null;
    if (val.dinner !== undefined && !isValidTimeRange(val.dinner)) return null;
    if (!Array.isArray(val.outings) || !val.outings.every(isValidTimeRange)) {
      return null;
    }
    validatedRecords[key] = val as unknown as WorkRecord;
  }

  const rawSettings = isPlainObject(raw.settings) ? raw.settings : {};
  const w = Number(rawSettings.weeklyTargetHours);
  const m = Number(rawSettings.monthlyTargetHours);

  return {
    version: 1,
    settings: {
      weeklyTargetHours: Number.isFinite(w) && w >= 1 && w <= 168 ? w : 40,
      monthlyTargetHours: Number.isFinite(m) && m >= 1 && m <= 744 ? m : 160,
    },
    records: validatedRecords,
  };
}

export function SettingsModal({
  isOpen,
  settings,
  viewYear,
  viewMonth,
  existingCount,
  onClose,
  onSaveSettings,
  onExportCSV,
  onExportJSON,
  onImportJSON,
}: SettingsModalProps) {
  const [weekly, setWeekly] = useState(String(settings.weeklyTargetHours));
  const [monthly, setMonthly] = useState(String(settings.monthlyTargetHours));
  const [dataPath, setDataPath] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    filename: string;
    store: AppStore;
    count: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phoneLinked, setPhoneLinked] = useState(false);
  const [phoneMessage, setPhoneMessage] = useState<{
    kind: "guide" | "error";
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setWeekly(String(settings.weeklyTargetHours));
    setMonthly(String(settings.monthlyTargetHours));
    setPendingImport(null);
    setCopiedPath(false);
    setError(null);
    getStoreFilePath().then(setDataPath);
    setPhoneMessage(null);
    isPhoneLinked().then(setPhoneLinked);
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const container = dialogRef.current;
    const getFocusable = () =>
      Array.from(
        container?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]):not([type="file"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );

    requestAnimationFrame(() => {
      getFocusable()[0]?.focus();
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const w = Number(weekly);
    const m = Number(monthly);
    if (!Number.isFinite(w) || w < 1 || w > 168) {
      setError("주 기준 시간은 1~168시간 사이로 입력해주세요.");
      return;
    }
    if (!Number.isFinite(m) || m < 1 || m > 744) {
      setError("월 기준 시간은 1~744시간 사이로 입력해주세요.");
      return;
    }
    onSaveSettings({
      weeklyTargetHours: Math.round(w * 10) / 10,
      monthlyTargetHours: Math.round(m * 10) / 10,
    });
    onClose();
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const validated = validateImportedStore(parsed);
      if (!validated) {
        setError("올바른 출퇴근 기록 JSON 백업 파일이 아닙니다. (날짜/시각 형식 오류)");
        return;
      }
      setPendingImport({
        filename: file.name,
        store: validated,
        count: Object.keys(validated.records).length,
      });
    } catch {
      setError("JSON 파일을 읽는 데 실패했습니다.");
    } finally {
      e.target.value = "";
    }
  };

  const handleLinkPhone = async () => {
    try {
      await linkPhone();
      setPhoneLinked(true);
      setPhoneMessage({
        kind: "guide",
        text: "단축어 앱에 뜬 창에서 ‘단축어 추가’를 눌러주세요. 잠시 뒤 아이폰 단축어 앱에도 나타나요. 안 보이면 두 기기에서 단축어의 iCloud 동기화가 켜져 있는지 확인해주세요.",
      });
    } catch (err) {
      setPhoneMessage({
        kind: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCopyPath = async () => {
    if (!dataPath) return;
    try {
      await navigator.clipboard.writeText(dataPath);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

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
        aria-labelledby="settings-modal-title"
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E5E2DA] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E5E2DA] px-6 py-4">
          <h3 id="settings-modal-title" className="text-base font-semibold text-[#171717]">
            설정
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

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          <div>
            <label
              htmlFor="settings-weekly-hours"
              className="block text-xs font-semibold text-[#6B6963]"
            >
              주 기준 (월~일) 시간
            </label>
            <input
              id="settings-weekly-hours"
              type="number"
              min="1"
              max="168"
              step="0.5"
              value={weekly}
              onChange={(e) => setWeekly(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="settings-monthly-hours"
              className="block text-xs font-semibold text-[#6B6963]"
            >
              월 기준 (1일~말일) 시간
            </label>
            <input
              id="settings-monthly-hours"
              type="number"
              min="1"
              max="744"
              step="0.5"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#171717] tabular-nums focus:border-[#171717] focus:outline-none"
            />
          </div>

          <p className="text-[11.5px] leading-relaxed text-[#6B6963]">
            점심·저녁·외출은 자동 차감되지 않으며, 직접 기록한 휴식 시간만 제외해 계산해요.
          </p>

          {error && (
            <p role="alert" className="text-xs font-medium text-[#BE123C]">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E5E2DA] px-4 py-1.5 text-[13px] font-medium text-[#6B6963] hover:bg-[#FAF9F6] hover:text-[#171717]"
            >
              취소
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#171717] px-5 py-1.5 text-[13px] font-medium text-white hover:bg-[#2E2E2B]"
            >
              저장
            </button>
          </div>
        </form>

        <div className="border-t border-[#E5E2DA] px-6 py-5">
          <div className="text-xs font-semibold text-[#6B6963]">아이폰 연동</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#6B6963]">
            아이폰 단축어로 출퇴근과 휴식을 기록해요. 같은 Apple 계정의 iCloud
            Drive를 쓰고, 맥 앱이 켜져 있을 때 반영돼요.
          </p>
          <button
            type="button"
            onClick={handleLinkPhone}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:border-[#D4D0C5]"
          >
            <Smartphone className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
            {phoneLinked ? "단축어 다시 추가하기" : "아이폰 단축어 추가하기"}
          </button>
          {phoneMessage && (
            <p
              role={phoneMessage.kind === "error" ? "alert" : "status"}
              className={`mt-2 text-[11.5px] leading-relaxed font-medium ${
                phoneMessage.kind === "error" ? "text-[#BE123C]" : "text-[#171717]"
              }`}
            >
              {phoneMessage.text}
            </p>
          )}
        </div>

        <div className="border-t border-[#E5E2DA] bg-[#FAF9F6]/60 px-6 py-5">
          <div className="text-xs font-semibold text-[#6B6963]">
            데이터 백업 · 내보내기
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onExportCSV}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:border-[#D4D0C5]"
            >
              <Download className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
              {viewYear}년 {viewMonth}월 CSV
            </button>
            <button
              type="button"
              onClick={onExportJSON}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-white px-3 py-2 text-xs font-medium text-[#171717] hover:border-[#D4D0C5]"
            >
              <FileJson className="h-3.5 w-3.5 text-[#6B6963]" strokeWidth={1.75} />
              전체 JSON 백업
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileImport}
            className="hidden"
          />

          {pendingImport ? (
            <div className="mt-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                <div>
                  <p className="font-semibold">
                    기존 기록 {existingCount}건을 백업({pendingImport.count}건)으로 교체할까요?
                  </p>
                  <p className="mt-0.5 break-all text-[11px]">
                    파일: {pendingImport.filename}
                  </p>
                </div>
              </div>
              <div className="mt-2.5 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingImport(null)}
                  className="rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#6B6963] hover:text-[#171717]"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onImportJSON(pendingImport.store);
                    setPendingImport(null);
                    onClose();
                  }}
                  className="rounded-md bg-[#BE123C] px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-[#9F1239]"
                >
                  교체하기
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D4D0C5] bg-white px-3 py-2 text-xs font-medium text-[#6B6963] hover:border-[#171717] hover:text-[#171717]"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              JSON 백업 불러오기
            </button>
          )}

          {dataPath && (
            <div className="mt-3 flex items-start justify-between gap-2 text-[11px] text-[#6B6963]">
              <span className="break-all select-all">저장 위치: {dataPath}</span>
              <button
                type="button"
                onClick={handleCopyPath}
                aria-label="저장 경로 복사"
                className="inline-flex shrink-0 items-center gap-1 rounded border border-[#E5E2DA] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#171717] hover:border-[#D4D0C5]"
              >
                {copiedPath ? (
                  <>
                    <Check className="h-3 w-3 text-[#15803D]" />
                    복사됨
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 text-[#6B6963]" />
                    복사
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
