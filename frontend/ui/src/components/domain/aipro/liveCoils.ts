// Author: mertaygn, cglrgrkn
import { STM_BOBIN_SAYISI } from "@/services/coilVisibility";
import { estopTeyitsizMi } from "@/services/estopReasons";
import type { DashboardSnapshot } from "@/types/domain";
import type { AiProCoil } from "./CoilRows";

const NO_PLAN: AiProCoil[] = Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => ({ id: i + 1, freq: 0, duty: 0, phase: 0 }));

interface Live {
  snapshot: Partial<DashboardSnapshot> | null | undefined;
  wsConnected: boolean;
  haveRealData: boolean;
  telemetryStale: boolean;
  tanitimAcik?: boolean;
}

/** H4: sunucu ACİL DURDUR'da kilidi ve sıfırlanmış bobin durumunu hemen, durduğunun teyidini sonra (en çok ~1,75 sn) yayınlar; arada
 *  "duruyor" kanıtsızdır. Önceki oturumdan kalan ve kartın kendi bekçisiyle kurulan kilit (`stm_…`) teyit beklemez. */
function awaitingStopProof({ estopMandali: latch, estopTeyit: proof }: Partial<DashboardSnapshot>): boolean {
  if (!latch?.aktif || latch.oncekiOturum || latch.neden?.startsWith("stm_")) return false;
  return !proof || (proof.zaman ?? Infinity) < (latch.zaman ?? 0);
}

/**
 * BG96 — süren seansta bobin satırları: çalışıp çalışmadığını KART söyler (kabin çizimiyle aynı `snapshot.coils`), kameralı karenin planı değil.
 * Kamera kopunca kare yenilenmiyor, tablo durmuş bobinleri "çalışıyor · %50" gösteriyordu. Planın duty / açısı yalnız bobin sürülürken yazılır;
 * kare gecikirse kartın bildirdiği değer. Canlı veri doğrulanamıyorsa (bağlantı, bayat veri, kart yok, durdurma teyitsiz) durum "unknown" kalır.
 */
export function liveCoils(plan: AiProCoil[], { snapshot, wsConnected, haveRealData, telemetryStale, tanitimAcik }: Live): AiProCoil[] {
  const verified = wsConnected && (haveRealData || tanitimAcik === true) && !telemetryStale && snapshot?.stm === "online" && !estopTeyitsizMi(snapshot);
  const latched = snapshot?.estopMandali?.aktif === true;
  const unproven = verified && awaitingStopProof(snapshot);
  return (plan.length ? plan : NO_PLAN).map((p) => {
    const card = verified ? snapshot.coils?.find((c) => c.id === p.id) : undefined;
    // Kilit bobinlerin durumundan önce gelebilir: o an "çalışıyor" eskimiş sözdür.
    if (!card || unproven || (card.running && latched)) return { ...p, run: "unknown" };
    if (!card.running) return { ...p, run: "stopped" };
    const driven = p.duty > 0 && p.suruldu !== false && !p.planDisi;
    return driven ? { ...p, run: "running" } : { id: p.id, freq: card.frequencyHz, duty: card.dutyCycle, phase: card.phase ?? 0, run: "running" };
  });
}
