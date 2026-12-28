// Author: mertaygn, cglrgrkn
/**
 * INC-E-13 (E:G4b erken incelemesi E-G4b-1 · Y619 · R243 E:G4b2) — "Cihaz hazırlanıyor…" saati (INC-D-22) bağlantı kurulunca ve uzun
 * boşlukta SIFIRLANIR. ESKİ: saat modül düzeyinde ilk "hazırlanıyor" gözleminde kalıyordu; bağlantı / rehberin kapanması ona dokunmuyordu →
 * aynı uygulama sürecindeki İKİNCİ soğuk açılışta rehber hemen "Cihaz bulunamadı" + "çevrimdışı görünüyor" diyordu.
 * SIRA testi (GEÇ GELEN VERİ): tanı ağdan GEÇ gelir, bağlantı durumu sonradan değişir — rehber GERÇEK `agTanisiYap` ile çizilir; sahte EN ALT
 * kat: bulut kaydı (taze kalp atışı), `fetch` (cihaz yanıtsız), saat (`Date.now`), canlı veri bağlamı (`wsConnected`).
 * TEK senaryo (modül durumu dosya başında taze; test yardımcısı içe aktarılmaz — eski kodda da koşar, önce-KIRMIZI).
 */
let mockWs = false;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: mockWs }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/config", () => ({
  ...jest.requireActual("@/services/config"),
  getStoredDeviceId: jest.fn(async () => "140936350360443"),
}));
jest.mock("@/services/deviceRegistry", () => ({
  ...jest.requireActual("@/services/deviceRegistry"),
  uzakCihaziKimlikleCoz: jest.fn(async () => ({ durum: "bulundu", device: { device_id: "1" }, url: "https://x.trycloudflare.com" })),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

const DK = 60 * 1000;
const HAZIR = i18n.t("ayarlar.eslestirmeRehberi.hazirlaniyor");
const CEVRIMDISI = i18n.t("ayarlar.ag.cevrimdisiBaslik");
const BULUNAMADI = /Cihaz bulunamadı/;
const ilkFetch = global.fetch;

let an = 1_800_000_000_000;
beforeEach(() => {
  jest.spyOn(Date, "now").mockImplementation(() => an);
  // Cihaz (tünel) yanıtsız: soğuk açılışta backend HTTP'si henüz hazır değil.
  global.fetch = jest.fn(() => Promise.reject(new TypeError("Network request failed"))) as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = ilkFetch;
  jest.restoreAllMocks();
});

/** Tanı zinciri (kimlik → bulut → sağlık) birkaç mikro görev sürer; ağ yanıtı GEÇ gelir. */
const akit = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise<void>((c) => setTimeout(c, 0));
  });

it("KRİTİK INC-E-13 SIRA: hazırlanıyor → BAĞLANDI → (boşluk < 30 dk) ikinci soğuk açılış yine 'hazırlanıyor' · saatler sonra yine · kesintisiz > 5 dk 'bulunamadı'", async () => {
  const kapat = jest.fn();
  const ciz = (acik: boolean) => <DevicePairingGuide visible={acik} onClose={kapat} />;
  const hazirMi = () => u.queryByText(HAZIR) !== null;
  const bulunamadiMi = () => u.queryByText(BULUNAMADI) !== null;
  const ac = async () => {
    u.rerender(ciz(true));
    await akit();
  };
  const kapa = async () => {
    u.rerender(ciz(false));
    await akit();
  };

  // (1) 09:00 PC soğuk açılışta: rehber açılır, cihaz yanıtsız ama kalp atışı taze → "hazırlanıyor" (tanı GEÇ gelir).
  const u = render(ciz(true));
  expect(bulunamadiMi()).toBe(true); // tanı henüz yok
  await akit();
  expect(hazirMi()).toBe(true);
  expect(bulunamadiMi()).toBe(false);

  // (2) 09:02 backend hazır → telefon BAĞLANIR, rehber kapanır (bundan sonra tanı koşmaz).
  an += 2 * DK;
  mockWs = true;
  await kapa();

  // (3) 09:06 backend yeniden başlar (güncelleme / PC yeniden başlatma) — İKİNCİ soğuk açılış: bağlantı düşer, rehber yeniden açılır.
  //     İlk gözlemden 6 dk geçti ama arada bağlantı KURULDU → yeni açılış penceresi. ESKİ: 6 dk > 5 dk → "Cihaz bulunamadı" + "çevrimdışı".
  an += 4 * DK;
  mockWs = false;
  u.rerender(ciz(false)); // bağlantının düştüğü çizim (rehber henüz kapalı)
  await ac();
  expect(hazirMi()).toBe(true);
  expect(bulunamadiMi()).toBe(false);
  expect(u.queryByText(CEVRIMDISI)).toBeNull();
  await kapa();

  // (4) 5 sa sonra (arada bağlantı YOK, rehber kapalıydı) yeni soğuk açılış: kanıt KESİNTİSİZ değil (boşluk > 30 dk) → yine "hazırlanıyor".
  an += 5 * 60 * DK;
  await ac();
  expect(hazirMi()).toBe(true);
  expect(bulunamadiMi()).toBe(false);
  await kapa();

  // (5) KARŞIT: kanıt KESİNTİSİZ 5 dk'yı aşarsa (rehber birkaç dakikada bir açılıyor, cihaz hâlâ yanıtsız) soğuk açılış DEĞİL → eski teşhis.
  an += 3 * DK;
  await ac();
  expect(hazirMi()).toBe(true); // 3 dk: hâlâ açılış
  await kapa();
  an += 3 * DK;
  await ac();
  expect(hazirMi()).toBe(false); // 6 dk kesintisiz → tünel / uzaktan erişim arızası
  expect(bulunamadiMi()).toBe(true);
  expect(u.getByText(CEVRIMDISI)).toBeTruthy();
});
