// Author: mertaygn, cglrgrkn
/**
 * SHP-12 f (sahip 21-12 ekran turu) — bilgisayardaki web sekmesinin başlığı "PEMF Vet Mobil" idi (masaüstü uygulamada "Mobil"). Başlık
 * Expo dışa aktarımında `getNameFromConfig(exp).webName` (= `web.name` ?? `name`) → `web.name: "PEMF Vet"`. Telefonun simge adı
 * (`name`, Android etiketi) DEĞİŞMEZ.
 * UX-102 app.json kolu (Y562) — kamera izin metni "QR kod tarama ve AI hayvan analizi için…" idi: uygulamada QR okuma YOK (kamera
 * yalnız yapay zekâ fotoğrafı: ev sahibi, AI Pro, petri / fantom) ve ev sahibine "QR kod" anlamsız → sade, doğru neden. iOS
 * `NSCameraUsageDescription` ile `expo-camera` eklentisi AYNI metin. (Android sistem izin penceresi özel metin göstermez — neden satırı
 * AiHubScreen'de, B:G5-AI.)
 * ⚠️ MUTASYON: web adı kalkarsa / "Mobil" geri gelirse ya da izin metni "QR" derse KIRMIZI.
 */
import { getNameFromConfig } from "@expo/config";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const app = require("../../app.json");

describe("SHP-12 f — web sekme başlığı", () => {
  it("KRİTİK: web başlığı 'PEMF Vet' (Mobil YOK); telefon simge adı aynen 'PEMF Vet Mobil'", () => {
    const { webName, appName } = getNameFromConfig(app);
    expect(webName).toBe("PEMF Vet");
    expect(webName).not.toMatch(/Mobil/);
    expect(appName).toBe("PEMF Vet Mobil");
  });
});

it("KRİTİK (S245): web'de kök düzen açılış paketinde kalır; Expo 58 varsayılanı onu sonradan yüklenen ayrı parça yapar", () => {
  // Parça gelmezse oturum da hata ekranımız da gelmez. Gerçek çıktıyı ölçen kapı: frontend/ui/tests/test_login_rotation_wired.py
  expect(app.expo.plugins).toContainEqual(["expo-router", { asyncRoutes: false }]);
});

describe("UX-102 — kamera izin metni", () => {
  const eklenti = (app.expo.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === "expo-camera") as [string, { cameraPermission: string }];
  it("KRİTİK: 'QR' demez, fotoğraf + yapay zekâ ön değerlendirmesi nedenini söyler; iOS ile eklenti AYNI metin", () => {
    const metin = eklenti[1].cameraPermission;
    expect(metin).not.toMatch(/QR/i);
    expect(metin).toMatch(/[Ff]otoğraf/);
    expect(metin).toMatch(/ön değerlendirme/);
    expect(app.expo.ios.infoPlist.NSCameraUsageDescription).toBe(metin);
  });
});
