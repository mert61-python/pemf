/**
 * GÜVENLİK METİNLERİ — ÇEVİRİ SİSTEMİNDEN BAĞIMSIZ GÖRÜNÜRLÜK (T11a, Ö.4-Y8).
 *
 * ACİL DURDUR ve benzeri kritik etiketler katalog bozuk, anahtar eksik, i18n başlatılamamış ya da çeviri boş dönmüş olsa bile BOŞ
 * KALMAZ: `kritikMetin()` önce katalogdan okur, olmazsa aşağıdaki SABİT iki dilli yedeği kullanır. Bu modül react-i18next'i KULLANMAZ
 * (Suspense / hazır-değil durumu yok); bileşen dil değişimini `useKritikDil()` ile izler — o da başarısız olursa yedek dilde kalır.
 *
 * ⚠️ `KRITIK_YEDEK` değerleri katalogdaki (`tr|en/safety.json`) değerlerle BİREBİR AYNI olmalı; K-5 kapısı (`tools/i18n/tests/test_i18n_crit_K5.py`)
 * eşliği ve `tools/i18n/critical-keys.json` listesini denetler. Yeni kritik anahtar: katalog (tr + en) + bu tablo + liste BİRLİKTE.
 */
import { useEffect, useState } from "react";
import i18n from "i18next";
import type { Dil } from "./state";

export const KRITIK_YEDEK = {
  tr: {
    "guvenlik.acilDurdur.dugmeTeyitsiz": "ACİL DURDUR (cihaz durduğunu bildirmedi)",
    "guvenlik.acilDurdur.dugmeBaglantiYok": "ACİL DURDUR (bağlantı yok)",
    "guvenlik.acilDurdur.durduruluyor": "DURDURULUYOR…",
    "guvenlik.acilDurdur.erisimEtiketi": "Acil durdur",
    "guvenlik.acilDurdur.erisimIpucu": "Tüm bobinleri anında durdurur ve aktif seansı sonlandırır",
    "guvenlik.acilDurdur.tumBobinlerEtiketi": "Tüm bobinleri acil durdur",
    "guvenlik.acilDurdur.tumBobinlerDugme": "ACİL DURDUR — TÜM BOBİNLER",
    "guvenlik.acilDurdur.seansKartiEtiketi": "Acil durdurma — tüm bobinleri anında durdur",
    "guvenlik.acilDurdur.gonderiliyor": "Acil durdurma gönderiliyor…",
    "guvenlik.acilDurdur.durduruldu": "Tüm bobinler durduruldu",
    "guvenlik.acilDurdur.teyitsizBaslik": "⚠️ ACİL DURDURMA DOĞRULANAMADI",
    "guvenlik.acilDurdur.teyitsizGovde": "Donanımın durduğu teyit edilemedi. Bobinler hâlâ çalışıyor olabilir — cihazı fiziksel güç düğmesinden kapatın.",
    "guvenlik.acilDurdur.kartRedBaslik": "⛔ KART STOP'U REDDETTİ",
    "guvenlik.acilDurdur.kartRedGovde": "Cihaz kartı STOP komutunu reddetti — bobinler durmamış olabilir. Cihazın gücünü kesin ya da USB kablosunu çıkarın.",
    "guvenlik.acilDurdur.kartYaziliyorGovde": "Kart yazılımı güncelleniyor, kart bu yüzden yanıt veremedi. Bobinler güncellemeden önce kapatıldı, yeni başlatma kilitlendi. USB kablosunu çıkarmayın, güncellemenin bitmesini bekleyin. Bobinlerin çalıştığını fark ederseniz cihazı güç düğmesinden kapatın.",
  },
  en: {
    "guvenlik.acilDurdur.dugmeTeyitsiz": "EMERGENCY STOP (device did not confirm the stop)",
    "guvenlik.acilDurdur.dugmeBaglantiYok": "EMERGENCY STOP (no connection)",
    "guvenlik.acilDurdur.durduruluyor": "STOPPING…",
    "guvenlik.acilDurdur.erisimEtiketi": "Emergency stop",
    "guvenlik.acilDurdur.erisimIpucu": "Stops all coils immediately and ends the active session",
    "guvenlik.acilDurdur.tumBobinlerEtiketi": "Emergency stop all coils",
    "guvenlik.acilDurdur.tumBobinlerDugme": "EMERGENCY STOP — ALL COILS",
    "guvenlik.acilDurdur.seansKartiEtiketi": "Emergency stop — stop all coils immediately",
    "guvenlik.acilDurdur.gonderiliyor": "Sending emergency stop…",
    "guvenlik.acilDurdur.durduruldu": "All coils stopped",
    "guvenlik.acilDurdur.teyitsizBaslik": "⚠️ EMERGENCY STOP NOT CONFIRMED",
    "guvenlik.acilDurdur.teyitsizGovde": "Could not confirm that the hardware stopped. The coils may still be running — switch the device off with its physical power button.",
    "guvenlik.acilDurdur.kartRedBaslik": "⛔ BOARD REJECTED THE STOP",
    "guvenlik.acilDurdur.kartRedGovde": "The device board rejected the STOP command — the coils may not have stopped. Cut the device's power or unplug the USB cable.",
    "guvenlik.acilDurdur.kartYaziliyorGovde": "The board firmware is being updated, so the board could not respond. The coils were turned off before the update and new starts are locked. Do not unplug the USB cable; wait for the update to finish. If you notice the coils running, switch the device off with its power button.",
  },
} as const;

export type KritikAnahtar = keyof typeof KRITIK_YEDEK.tr;

function etkinKritikDil(): Dil {
  try {
    return i18n.language === "en" ? "en" : "tr";
  } catch {
    return "tr";
  }
}

const yedek = (anahtar: KritikAnahtar, dil: Dil): string => KRITIK_YEDEK[dil][anahtar] ?? "ACİL DURDUR / EMERGENCY STOP";

/** Kritik metin: katalogdan; anahtar yok / boş / başlatma bozuk → sabit yedek. ASLA boş dönmez, ASLA atmaz. */
export function kritikMetin(anahtar: KritikAnahtar): string {
  const dil = etkinKritikDil();
  try {
    if (i18n.isInitialized && i18n.exists(anahtar)) {
      const m = (i18n.t as unknown as (k: string) => unknown)(anahtar);
      if (typeof m === "string" && m.trim() !== "" && m !== anahtar) return m;
    }
  } catch {
    /* yedeğe düş */
  }
  return yedek(anahtar, dil);
}

/** Kritik bileşenin dil değişiminde yeniden çizilmesi için abonelik (react-i18next'siz; hata → sessizce yedek dilde kalır). */
export function useKritikDil(): Dil {
  const [dil, setDil] = useState<Dil>(etkinKritikDil);
  useEffect(() => {
    const dinle = (l: string) => setDil(l === "en" ? "en" : "tr");
    try {
      i18n.on("languageChanged", dinle);
    } catch {
      return undefined;
    }
    return () => {
      try {
        i18n.off("languageChanged", dinle);
      } catch {
        /* yok say */
      }
    };
  }, []);
  return dil;
}
