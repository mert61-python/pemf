// Author: mertaygn, cglrgrkn
/**
 * BG91 · Y777 (3) — çıkışta «Durdur ve devam et» önce OLAĞAN durdurmayı dener: `POST /api/session/stop` seansı "Durduruldu" yazar ve cihazı
 * KİLİTLEMEZ (ACİL DURDUR kilitler; sonraki kişi hiçbir arıza yokken "kilidi aç" adımıyla karşılaşıyordu).
 *
 * `true` YALNIZ iki teyit birden varsa döner: sunucu durdurmayı onayladı VE ardından okunan taze durumda kart bağlı, çalışan bobin ve süren
 * seans yok. Öteki her durumda `false` → çağıran ACİL DURDUR gönderir (A-59, Y55 AYNEN). Şu işler olağan durdurmayla güvenle bitmez, hiç
 * denenmez: yolda olan başlatma / bobin komutu (durdurmadan SONRA varıp bobini çalıştırabilir; ACİL DURDUR'un kilidi onu reddettirir) ve
 * geliştirici modülünün sürüşü (`/session/stop` modülü bitirmez).
 */
import type { DashboardSnapshot } from "@/types/domain";
import { apiGet, apiPost } from "@/services/apiClient";
import { durdurmaOnaylandi, type DurdurmaYaniti } from "@/services/durdurmaTeyidi";
import { modulSuruyorMu } from "@/services/moduller";
import { baslatmaUcusta, tanitimGecidiAcik } from "@/services/tanitimGecidi";

/** Yanıt gecikirse ACİL DURDUR'a geçiş daha fazla beklemez. */
export const EXIT_STOP_TIMEOUT_MS = 3000;
/** Durum paketi durdurmadan bir an sonra tazelenebilir → kısa aralıkla birkaç kez okunur. */
export const EXIT_CHECK_TRIES = 3;
export const EXIT_CHECK_GAP_MS = 300;

type Fresh = Pick<DashboardSnapshot, "stm" | "coils" | "activeTreatment"> | null;

const isIdle = (s: Fresh): boolean =>
  s?.stm === "online" && Array.isArray(s.coils) && !s.coils.some((c) => c?.running) && s.activeTreatment?.isActive !== true;

export async function stopForExit(): Promise<boolean> {
  // Tanıtım açıkken olağan durdurma ÖRNEK seansa gider (`tanitimGecidi`) — gerçek sürüşü ancak ACİL DURDUR kesin durdurur.
  if (tanitimGecidiAcik() || baslatmaUcusta() || modulSuruyorMu()) return false;
  const answer = await apiPost<DurdurmaYaniti>("/session/stop", {}, null, { silent: true, durdurma: true, timeoutMs: EXIT_STOP_TIMEOUT_MS });
  if (!durdurmaOnaylandi(answer)) return false;
  for (let i = 0; i < EXIT_CHECK_TRIES; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, EXIT_CHECK_GAP_MS));
    if (isIdle(await apiGet<Fresh>("/dashboard-snapshot", null, { silent: true, timeoutMs: EXIT_STOP_TIMEOUT_MS }))) return true;
  }
  return false;
}
