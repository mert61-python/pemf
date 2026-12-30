// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sayfasında üretilen dosyayı (harita PNG'si, tablo CSV'si, çalışma JSON'u) kaydeder: bilgisayarda ve tarayıcıda
 * indirme, telefonda paylaşım sayfası (dosya uygulamanın önbelleğinden gider, sonra silinir). Hasta bilgisi içermez.
 */
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import type { StudioFile } from "@/services/studioBridge";

function bytesOf(file: StudioFile): BlobPart {
  if (!file.base64) return file.data;
  const binary = atob(file.data);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Dosya kullanıcıya ulaştıysa (indirme başladı / paylaşım sayfası açıldı) `true`. */
export async function saveStudioFile(file: StudioFile): Promise<boolean> {
  try {
    if (Platform.OS === "web") {
      const url = URL.createObjectURL(new Blob([bytesOf(file)], { type: file.mime }));
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // WebView2 indirmeyi tıklamadan SONRA başlatır; adres hemen bırakılırsa indirme ölür (`resultExport.ts` ile aynı).
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return true;
    }
    // Web'de bu yerel modül yoktur; üstte içe aktarılırsa ekran web'de hiç açılmaz.
    const Sharing: typeof import("expo-sharing") = require("expo-sharing");
    if (!(await Sharing.isAvailableAsync())) return false;
    const path = `${FileSystem.cacheDirectory}${file.name}`;
    await FileSystem.writeAsStringAsync(path, file.data, { encoding: file.base64 ? FileSystem.EncodingType.Base64 : FileSystem.EncodingType.UTF8 });
    try {
      await Sharing.shareAsync(path, { mimeType: file.mime, dialogTitle: file.name });
    } finally {
      FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}
