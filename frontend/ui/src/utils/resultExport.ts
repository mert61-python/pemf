// Author: mertaygn, cglrgrkn
/**
 * UX-043 (istem 136B G5-AI): fantom / petri sonucunu dışa aktarma — [CSV indir] [Panoya kopyala].
 *
 * - `csvMetni`: biçim dilden (BG10) — Türkçe: ayraç ";" + ondalık virgül (Türkçe Excel'in liste ayracı; virgülle her satır tek hücreye
 *   yığılıyordu), İngilizce: "," + nokta. Sunucudaki eşi `common/export_format.py:CsvWriter`; `sep=;` satırı YOK (Excel onu görünce BOM'u
 *   yok sayıp Türkçe harfleri bozar). Ayraç / tırnak / satır sonu içeren hücre tırnaklanır, tırnak ikilenir; null → boş.
 * - `csvIndir`: bilgisayarda (sunucu bu makinede) → sunucu Raporlar klasörüne yazar, `kaydedildi(ad)` çağrılır (2.4.5 #25: eskiden
 *   İndirilenler'e düşüyor, yeri söylenmiyordu); başka tarayıcıda Blob + `<a download>` (CabinCalibrationPack deseni); telefon → önbelleğe
 *   yaz + paylaşım sayfası (expo-sharing). Başta UTF-8 BOM: Excel Türkçe harfleri bozmasın.
 * - `panoyaKopyala`: web → `navigator.clipboard`; telefonda pano modülü YOK (paket kurulmaz) → sistem paylaşım sayfası
 *   (içinde "Kopyala" var) → "kopyalandi" | "paylasildi" | null (çağıran web'de "kopyalandı" der; telefonda sayfa kendisi söyler).
 *   csvIndir başarıda true, aksi hâlde false ya da sunucunun yazdığı neden (çağıran ileti gösterir); hata sessiz başarı OLMAZ.
 */
import { Platform, Share } from "react-native";
import * as FileSystemLegacy from "expo-file-system/legacy";
import i18n from "i18next";
import { etkinDilDegeri } from "@/i18n/state";
import { apiPost } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendPlace";
import { tanitimGecidiAcik } from "@/services/tourGateway";

export type CsvHucre = string | number | null | undefined;

const BOM = "\ufeff";

/** Ayraç, ondalık ve tırnaklama kuralının arayüzdeki TEK yeri. */
export function csvMetni(basliklar: string[], satirlar: CsvHucre[][]): string {
  const turkce = etkinDilDegeri() === "tr";
  const ayrac = turkce ? ";" : ",";
  const hucre = (v: CsvHucre): string => {
    if (v == null) return "";
    const s = turkce && typeof v === "number" ? String(v).replace(".", ",") : String(v);
    return s.includes(ayrac) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [basliklar, ...satirlar].map((r) => r.map(hucre).join(ayrac)).join("\r\n") + "\r\n";
}

export async function csvIndir(dosyaAdi: string, metin: string, kaydedildi?: (ad: string) => void): Promise<boolean | string> {
  try {
    // Tanıtımda örnek tablo hastanın Raporlar klasörüne yazılmaz; tarayıcı yolu sürer.
    if (Platform.OS === "web" && backendBuMakinede() && !tanitimGecidiAcik()) {
      let neden = i18n.t("seans.indir.hata");
      const g = await apiPost<{ status: string; ad?: string } | null>("/history/csv_kaydet", { ad: dosyaAdi, metin }, null, {
        silent: true, onHttpError: (_durum, detay) => { neden = detay || neden; },
      });
      if (g?.status === "success") {
        kaydedildi?.(g.ad ?? dosyaAdi);
        return true;
      }
      if (g?.status !== "uzak") return neden;
    }
    if (Platform.OS === "web") {
      const url = URL.createObjectURL(new Blob([BOM + metin], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = dosyaAdi;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // WebView2 (masaüstü kabuğu) indirmeyi tıklamadan SONRA başlatır — adres hemen bırakılırsa indirme ölür (CabinCalibrationPack deseni).
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return true;
    }
    // Yalnız telefon kolunda yüklenir: web'de (ve web jest süitlerinde) `ExpoSharing` yerel modülü YOK — üstte içe aktarılınca ekranı
    // içe aktaran her web süiti "Cannot find native module 'ExpoSharing'" ile yüklenemiyordu (ölçüldü; backendPlace.ts dersi).
    const Sharing: typeof import("expo-sharing") = require("expo-sharing");
    if (!(await Sharing.isAvailableAsync())) return false;
    const yol = `${FileSystemLegacy.cacheDirectory}${dosyaAdi}`;
    await FileSystemLegacy.writeAsStringAsync(yol, BOM + metin, { encoding: FileSystemLegacy.EncodingType.UTF8 });
    await Sharing.shareAsync(yol, { mimeType: "text/csv", dialogTitle: dosyaAdi, UTI: "public.comma-separated-values-text" });
    return true;
  } catch {
    return false;
  }
}

export async function panoyaKopyala(metin: string): Promise<"kopyalandi" | "paylasildi" | null> {
  try {
    if (Platform.OS === "web") {
      const pano = (globalThis as { navigator?: { clipboard?: { writeText?: (s: string) => Promise<void> } } }).navigator?.clipboard;
      if (!pano?.writeText) return null;
      await pano.writeText(metin);
      return "kopyalandi";
    }
    await Share.share({ message: metin });
    return "paylasildi";
  } catch {
    return null;
  }
}
