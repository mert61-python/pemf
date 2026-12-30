// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #16 — seans kartının (Ana Ekran + Seans) hasta, hedef, başlatma ve frekans satırları. Seans başka cihazda ya da AI Pro'da başlayınca
 * ekranın kendi kopyası bunları bilmez: kart kimin seansı olduğunu yazmıyor, bobinler duraklayınca "0 Hz" gösteriyordu. Canlı durumun
 * `hastaAdi` / `hedef` / `baslatmaTuru` alanları seansla AYNI iletide gelir; eski sunucuda yoktur → ekranın bildiği değere düşülür, o da
 * yoksa satır çizilmez. Her çizimde yeniden hesaplanır (geç gelen veri).
 */
import { baslatmaTuruOku, type ActiveTreatment, type BaslatmaTuru, type DashboardSnapshot } from "@/types/domain";

export interface SessionPatientView {
  /** "" = bilinmiyor. */
  name: string;
  species?: string;
  owner?: string;
}

/** Süren seansın hastası. Tür ve sahip yalnız AYNI adlı hasta özetinden: özet ayrı iletiyle, sonra gelir ve bir an önceki hayvanı gösterebilir. */
export function liveSessionPatient(snapshot: Pick<DashboardSnapshot, "activeTreatment" | "patient">): SessionPatientView {
  const { activeTreatment: session, patient } = snapshot;
  const name = (session?.isActive && session.hastaAdi) || patient?.name || "";
  return patient && patient.name === name ? { name, species: patient.species, owner: patient.owner } : { name };
}

const known = (hz: number | undefined): number | null => (typeof hz === "number" && hz > 0 ? hz : null);

/** Kartın seans satırları: önce canlı durum, yoksa ekranın kopyası. `frequencyHz` 0 = bilinmiyor (kart satırı çizmez). */
export function sessionCardValues(live: ActiveTreatment | null, copy: ActiveTreatment | null): {
  frequencyHz: number; hedef: string | null; baslatmaTuru: BaslatmaTuru | null;
} {
  return {
    frequencyHz: known(live?.frequencyHz) ?? known(copy?.frequencyHz) ?? 0,
    hedef: live?.hedef || copy?.hedef || null,
    baslatmaTuru: baslatmaTuruOku(live?.baslatmaTuru) ?? copy?.baslatmaTuru ?? null,
  };
}
