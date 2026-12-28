// Author: mertaygn, cglrgrkn
/**
 * Telefonda indirilen raporların geçici klasörü (DA-48 / #84 KVKK). Paylaşılan dosya paylaşım bitince silinir; "Aç" ile görüntüleyiciye
 * verilen dosya ise görüntüleyici okurken silinemez → kullanıcı uygulamaya dönünce, dönmeden uygulama kapanırsa sonraki açılışta silinir.
 */
import * as FileSystem from "expo-file-system/legacy";
import { AppState, Platform } from "react-native";

export const reportCacheDir = (): string => `${FileSystem.cacheDirectory}reports/`;

/** Klasörü siler (yoksa sorun değil; silinemezse sonraki açılış yeniden dener). Telefon dışında klasör yoktur. */
export async function clearReportCache(): Promise<void> {
  if (Platform.OS === "web") return;
  await FileSystem.deleteAsync(reportCacheDir(), { idempotent: true }).catch(() => {});
}

/** Görüntüleyici açıldı: uygulamaya ilk dönüşte klasör silinir. */
export function clearReportCacheOnReturn(): void {
  const sub = AppState.addEventListener("change", (state) => {
    if (state !== "active") return;
    sub.remove();
    void clearReportCache();
  });
}
