// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-C9 — biten seansın KAYDI: Seans ekranının biten seans satırı süreyi ve durumu ekran sayacından değil buradan yazar (sayaç bağlantı
 * kopukken de işler; program kapalıyken geçen zamanı seansa ekliyordu).
 *
 * GEÇ GELEN VERİ: sunucu henüz açılmamış ya da satır mühürlenmemiş olabilir → kapanmış kayıt gelene dek yeniden okunur, bağlantı değişince baştan
 * başlanır. Kayıt gelmediyse `null` (çağıran süre YAZMAZ).
 */
import { useEffect, useState } from "react";
import { apiGet } from "@/services/apiClient";
import type { SeansSureAlanlari } from "@/utils/sessionTime";

export const RECORD_RETRY_MS = 2000;
export const RECORD_ATTEMPTS = 30;
/** AI Pro'da bobinlerin süresi satır kapandıktan HEMEN SONRA yazılır: kapanmış satırda yoksa bu kadar kez daha bakılır, sonra bırakılır. */
export const DRIVE_TIME_ATTEMPTS = 5;

export type EndedSessionRecord = SeansSureAlanlari & { session_status?: string | null };

const OPEN = ["active", "running", "in_progress"];
const CUT_SHORT = ["aborted_due_to_power", "aborted_duration_unknown", "interrupted"];
const statusOf = (r: EndedSessionRecord | null) => String(r?.session_status ?? "").toLowerCase();

/** Seansı kullanıcı bitirmedi: program kapandı ya da elektrik kesildi. */
export const wasCutShort = (r: EndedSessionRecord | null) => CUT_SHORT.includes(statusOf(r));
export const wasCompleted = (r: EndedSessionRecord | null) => statusOf(r) === "completed";

/** `driveTime`: bobinlerin sürdüğü süre (`surus_sn`) de beklenir (AI Pro, YENİ-B2); kayıt o gelmeden de verilir. */
export function useEndedSessionRecord(dbSessionId: number | null, connected: boolean, driveTime: boolean): EndedSessionRecord | null {
  const [found, setFound] = useState<{ id: number; record: EndedSessionRecord } | null>(null);
  useEffect(() => {
    if (dbSessionId === null) return undefined;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = RECORD_ATTEMPTS;
    const read = async () => {
      const r = await apiGet<{ session?: EndedSessionRecord } | null>(`/history/${dbSessionId}/details`, null, { silent: true });
      if (!current) return;
      const record = r?.session;
      if (record && !OPEN.includes(statusOf(record))) {
        setFound({ id: dbSessionId, record });
        if (!driveTime || typeof record.surus_sn === "number") return;
        left = Math.min(left, DRIVE_TIME_ATTEMPTS);
      }
      left -= 1;
      if (left > 0) timer = setTimeout(() => void read(), RECORD_RETRY_MS);
    };
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [dbSessionId, connected, driveTime]);
  return found !== null && found.id === dbSessionId ? found.record : null;
}
