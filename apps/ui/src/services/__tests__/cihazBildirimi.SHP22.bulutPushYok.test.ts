// Author: mertaygn, cglrgrkn
/**
 * SHP-22 / Y566 KAPI — BULUT PUSH YOK: bildirim içeriği yalnız mevcut yerel bağlantıdan gelir, buluta hiçbir şey gitmez.
 *  1. `src` altında push jeton / sunucu kaydı / konu aboneliği API'leri HİÇ geçmez (getExpoPushTokenAsync, getDevicePushTokenAsync,
 *     setAutoServerRegistrationEnabledAsync, addPushTokenListener, registerTaskAsync, firebase / FCM / OneSignal).
 *  2. `expo-notifications` YALNIZ köprü dosyasından (`services/bildirimKoprusu.ts`) içe alınır.
 * ⚠️ MUTANT: köprüye `getExpoPushTokenAsync()` eklenirse 1., başka dosyadan `require("expo-notifications")` 2. vaka KIRILIR.
 */
import fs from "fs";
import path from "path";

const SRC = path.resolve(__dirname, "..", "..");
const KOPRU = path.join("services", "bildirimKoprusu.ts");
const YASAK = /getExpoPushTokenAsync|getDevicePushTokenAsync|setAutoServerRegistrationEnabledAsync|addPushTokenListener|registerTaskAsync|firebase|@react-native-firebase|onesignal|fcm[A-Z_]/i;

function kaynaklar(dizin: string, cikti: string[] = []): string[] {
  for (const ad of fs.readdirSync(dizin)) {
    const tam = path.join(dizin, ad);
    if (fs.statSync(tam).isDirectory()) {
      if (ad !== "__tests__" && ad !== "node_modules") kaynaklar(tam, cikti);
    } else if (/\.(ts|tsx|js)$/.test(ad) && !/\.test\./.test(ad)) cikti.push(tam);
  }
  return cikti;
}

const DOSYALAR = kaynaklar(SRC);

it("taranan kaynak gerçek (köprü dahil, ≥ 100 dosya)", () => {
  expect(DOSYALAR.length).toBeGreaterThan(100);
  expect(DOSYALAR.some((d) => d.endsWith(KOPRU))).toBe(true);
});

it("KRİTİK: hiçbir kaynakta bulut push / jeton kaydı API'si yok", () => {
  const ihlal = DOSYALAR.filter((d) => YASAK.test(fs.readFileSync(d, "utf8"))).map((d) => path.relative(SRC, d));
  expect(ihlal).toEqual([]);
});

it("KRİTİK: expo-notifications YALNIZ köprüden içe alınır", () => {
  const alan = DOSYALAR.filter((d) => /["']expo-notifications["']/.test(fs.readFileSync(d, "utf8"))).map((d) => path.relative(SRC, d));
  expect(alan).toEqual([KOPRU]);
});
