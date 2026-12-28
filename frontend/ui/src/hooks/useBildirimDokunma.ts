// Author: mertaygn, cglrgrkn
/**
 * DA-26 (INC-D-82 K-d62) — telefon bildirimine dokununca İLGİLİ ekran açılır: seans / güvenlik haberi → Seans · yeni eşleşme → Ayarlar'da
 * "Eşleşmiş cihazlar"ın olduğu bölüm · analiz hazır → Geçmiş'te yapay zekâ kayıtları. Önce yalnız uygulama öne geliyordu.
 *  - Profil seçilmeden takılmaz (çağıranı `AppNavProvider`'ın içinde); uygulama kapalıyken dokunulan bildirim profil seçilince işlenir.
 *  - Profilin göremediği ekran AÇILMAZ (`canAccess`; ev sahibinde Seans yok) — kullanıcı bulunduğu ekranda kalır.
 *  - Tanıtım açıkken dersi bozmaz: hedef tanıtım kapanınca açılır.
 */
import { useEffect, useState } from "react";
import { canAccess } from "@/config/access";
import { useAppNav } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { useTanitimDurumu } from "@/ogretici/tanitimKarti";
import { dokunmaDinle, expoBildirimModulu, type ExpoBildirimModulu } from "@/services/bildirimKoprusu";
import type { BildirimHedefi } from "@/services/cihazBildirimi";
import type { RouteKey } from "@/types/domain";

const ROTA: Record<BildirimHedefi, RouteKey> = { kontrol: "control", eslesme: "settings", gecmis: "gecmis" };

/** `onAcildi`: aynı ekran zaten açıksa üst bileşen onu yeniden kurar (sekme / bölüm isteği yalnız kurulurken okunur). */
export function useBildirimDokunma(profil: UserMode, onAcildi: (rota: RouteKey) => void, mod: ExpoBildirimModulu | null = expoBildirimModulu()): void {
  const { navigateTo, gecmisSekmesiIste, ayarBolumuIste } = useAppNav();
  const { acik: tanitimAcik } = useTanitimDurumu();
  const [hedef, setHedef] = useState<BildirimHedefi | null>(null);
  useEffect(() => dokunmaDinle(setHedef, mod), [mod]);
  useEffect(() => {
    if (hedef === null || tanitimAcik) return;
    setHedef(null);
    const rota = ROTA[hedef];
    if (!canAccess(profil, rota)) return;
    if (hedef === "gecmis") gecmisSekmesiIste?.("yapayZeka");
    if (hedef === "eslesme") ayarBolumuIste?.("baglanti");
    navigateTo(rota);
    onAcildi(rota);
  }, [hedef, tanitimAcik, profil, navigateTo, gecmisSekmesiIste, ayarBolumuIste, onAcildi]);
}
