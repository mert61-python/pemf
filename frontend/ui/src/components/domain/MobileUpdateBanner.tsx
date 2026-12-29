// Author: mertaygn, cglrgrkn
/**
 * MOBİL GÜNCELLEME BANDI (2026-08-08) — "kullanıcı siteden tekrar indirmesin".
 *
 * Açılışta yeni APK var mı bakar; varsa tek dokunuşla indirip kurulum onayını açar.
 *
 * ⚠️ ASLA ENGELLEMEZ: ağ yoksa, manifest bozuksa ya da indirme düşerse bant sessizce kaybolur —
 * internetsiz klinikte uygulama normal çalışmalı. Güncelleme bir kolaylıktır, kapı değil.
 * ⚠️ HASTA GÜVENLİĞİ: seans sürerken gösterilmez — kurulum uygulamayı yeniden başlatır ve
 * bobinler hastanın üzerindeyken operatörün ekranını elinden almak kabul edilemez.
 */
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Download } from "lucide-react-native";

import { useApkGuncelleme } from "@/hooks/useApkGuncelleme";
import { useDonanimCalisiyor } from "@/hooks/useDonanimCalisiyor";
import { atlandiMi, guncellemeVarMi, surumNotu, type MobilSurum } from "@/services/mobileUpdate";
import { ShellBand } from "@/components/ui/ShellBand";
import { UpdateBandActions } from "@/components/domain/UpdateBandActions";
import { useTranslation } from "react-i18next";

export function MobileUpdateBanner() {
  const { t, i18n } = useTranslation();
  // ⚠️ Ölçü `useDonanimCalisiyor`: seans kaydı açık olmasa da çalışan bobin bandı susturur
  // (bobinler seanssız da sürülebilir — denetim bulgusu M4, 2026-08-23).
  const seansAktif = useDonanimCalisiyor();
  const [surum, setSurum] = useState<MobilSurum | null>(null);
  const [gizli, setGizli] = useState(false);

  // İndirme/kurulum akışı açılış kapısıyla ORTAK (tek kaynak) — bkz. useApkGuncelleme.
  const { oran, eta, hata, bilgi, kurulumAcildi, guncelle } = useApkGuncelleme(surum);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    let iptal = false;
    void (async () => {
      const r = await guncellemeVarMi();
      if (!iptal && r.varMi && r.surum) setSurum(r.surum);
    })();
    return () => { iptal = true; };
  }, []);

  // ⚠️ Açılış kapısında "şimdilik devam et" denen sürüm bu açılışta yeniden DAYATILMAZ: kullanıcı
  // az önce erteledi, bir saniye sonra aynı şeyi göstermek erteleme düğmesini bozuk gösterir.
  // Erteleme diske yazılmaz → sonraki soğuk açılışta kapı yeniden sorar.
  if (Platform.OS !== "android" || !surum || gizli || seansAktif || atlandiMi(surum.versionCode))
    return null;

  // ⚠️ KIRPMA YOK (denetim 2026-08-23, M12): kancanın iletisi NE YAPILACAĞINI söyler ("Bobinler durduktan sonra 'Güncelle'ye dokunun…"),
  // şerit uzar. Dar ekranda düğmeler alta iner (`Notice`).
  return (
    <ShellBand
      tone={hata ? "warn" : "info"}
      icon={<Download />}
      title={t("guncelleme.hazir", { version: surum.version })}
      text={hata || bilgi ||
        (oran !== null
          // Yüzdenin yanında MB: 128 MB'lık pakette kullanıcı kotasını görsün. Kalan süre anlık hızdan; ölçülemediyse gizli.
          ? t("guncelleme.indiriliyor", { yuzde: Math.round(oran * 100), mb: Math.round((oran * surum.size) / 1_000_000), toplam: Math.round(surum.size / 1_000_000), eta: eta ? ` · ${eta}` : "" })
          : surumNotu(surum, i18n.language) || t("guncelleme.dokunun"))}
      action={oran === null ? (
        <UpdateBandActions version={surum.version} installOpened={kurulumAcildi} onUpdate={guncelle} closeLabel={t("guncelleme.bildirimiKapat")} onClose={() => setGizli(true)} />
      ) : undefined}
      testID="guncelleme-bandi"
    />
  );
}
