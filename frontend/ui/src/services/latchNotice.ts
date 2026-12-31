// Author: mertaygn, cglrgrkn
/**
 * BG67 — başlatma kilit yüzünden olmadıysa öndeki pencere NEDENİ söyler. Sunucunun başlatma yanıtı yalnız "ACİL DURDURMA MANDALLI" der;
 * neden ve ne yapılacağı canlı durumda (`estopMandali`), yani pencerenin arkasında kalan banttaydı. Kart sürüşü reddedince kilit
 * başlatmayla AYNI anda kurulduğu için ekrandaki durum bir paket geride olabilir → taze okunur.
 */
import i18n from "@/i18n";
import type { DashboardSnapshot } from "@/types/domain";
import { mandalGovdesi } from "@/components/ui/EstopLatchBand";
import { apiGet } from "@/services/apiClient";
import { espEtkinMi } from "@/services/coilVisibility";
import { cihazYok } from "@/utils/homeView";

/** Pencere en çok bu kadar bekletilir; okunamazsa sunucunun kendi yanıtı gösterilir. */
export const LATCH_READ_TIMEOUT_MS = 1500;

/** 2.4.5 #9: cihaz kilitliyken sunucu her başlatmayı reddeder → Başlat düğmeleri sönük, nedeni bu satır; kilit yoksa `null`. Durdurma bağlanmaz. */
export function startLockReason(latch: DashboardSnapshot["estopMandali"]): string | null {
  if (latch?.aktif !== true) return null;
  return latch.bostaKapanis === true ? i18n.t("guvenlik.mandal.pcKapandi") : i18n.t("kontrol.ekran.onceKilidiAcin", { dugme: i18n.t("guvenlik.mandal.sifirla") });
}

/** YE-3: kart takılı değilken başlatılamaz → Başlat düğmeleri sönük, nedeni bu satır; kart varsa ya da durum henüz bilinmiyorsa `null`. Kartsız
 *  çalışan ESP kurulumunda uygulanmaz. Durdurma bağlanmaz. */
export function boardMissingReason(snapshot: Pick<DashboardSnapshot, "stm" | "espEtkin"> | null | undefined, live: { wsConnected: boolean; haveRealData?: boolean }): string | null {
  if (!snapshot || espEtkinMi(snapshot) || !cihazYok({ wsConnected: live.wsConnected, donanim: snapshot.stm, kart: snapshot.stm, veriGeldi: live.haveRealData })) return null;
  return i18n.t("ana.cihaz.bulunamadi");
}

/** Cihaz kilitliyse pencerenin başlığı + metni (banttakiyle aynı), değilse `null`. */
export async function latchNotice(): Promise<{ title: string; body: string } | null> {
  const fresh = await apiGet<Pick<DashboardSnapshot, "estopMandali"> | null>("/dashboard-snapshot", null, { silent: true, timeoutMs: LATCH_READ_TIMEOUT_MS });
  const latch = fresh?.estopMandali;
  return latch?.aktif === true ? { title: i18n.t("guvenlik.mandal.baslik"), body: mandalGovdesi(latch) } : null;
}
