// Author: mertaygn, cglrgrkn
/**
 * S-242.3 / TE-2 (YÜKSEK, tezgâh 15-12) — KÖK: telefon eşleştirme anahtarını TEK yuvada saklıyordu. B cihazıyla eşleşmek A'nın anahtarını
 * eziyordu; A'ya dönünce her istek 401 "eşleştirilmemiş" (09-12 LattePanda eşleşmesi → 11-12 PC 401 → 12:01 PC eşleşmesi → 15-12
 * LattePanda 401; paket güncellemesi suçsuz — backend testi `backend/server/tests/test_S242_3_4_eslesme_GUNLUK_ad_ANAHTAR_HALKASI.py`).
 * SÖZLEŞME: takasla gelen anahtar onu VEREN cihazın kimliğine bağlanır (yanıtın `deviceId`si); bağlanılan cihaz doğrulanınca
 * (`setStoredDeviceId`) halkadaki anahtarı seçilir. Halkada olmayan cihaz / eski backend → tek yuva AYNEN. S-242.4: takas gövdesi `ad`
 * taşır (Android üretici + model; web "Tarayıcı"; yoksa "Telefon").
 * GERÇEK: `exchangeCodeForToken`, `config` halkası + SecureStore (jest kurulumunda AsyncStorage'a delege); sahte yalnız `fetch` (en alt kat).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "i18next";
import { Platform } from "react-native";

import * as config from "@/services/config";
import { cihazAdi, exchangeCodeForToken } from "@/services/discovery";

const TABAN = "http://192.168.137.1:8000";
let govdeler: Record<string, unknown>[] = [];
let yanit: Record<string, unknown> = {};

function sahteTakas() {
  global.fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    if (String(url).endsWith("/api/auth/exchange")) govdeler.push(JSON.parse(String(init?.body ?? "{}")));
    return { ok: true, status: 200, json: async () => yanit };
  }) as never;
}

const OS = Platform.OS;
const RN = Platform as unknown as { OS: string; constants?: unknown };
const SABITLER = Object.getOwnPropertyDescriptor(Platform, "constants");

beforeEach(async () => {
  await AsyncStorage.clear();
  config.serviceConfig.apiToken = "";
  govdeler = [];
  sahteTakas();
});
afterEach(async () => {
  RN.OS = OS;
  if (SABITLER) Object.defineProperty(Platform, "constants", SABITLER);
  await act("tr");
});
async function act(dil: string) {
  await i18n.changeLanguage(dil);
}

async function eslestir(deviceId: string | undefined, token: string) {
  yanit = { token, cihaz: { kimlik: "k" }, ...(deviceId !== undefined ? { deviceId } : {}) };
  expect(await exchangeCodeForToken(TABAN, "K7M2Q9XA")).toBe(true);
}

it("KRİTİK TE-2: A ile eşleş → B ile eşleş → A'ya dönünce A'NIN anahtarı (tek yuvada B'ninki kalıyordu → 401)", async () => {
  await eslestir("cihaz-A", "anahtar-A");
  await eslestir("cihaz-B", "anahtar-B");
  expect(config.serviceConfig.apiToken).toBe("anahtar-B");
  await config.setStoredDeviceId("cihaz-A"); // keşif / sağlık yoklaması A'yı doğruladı
  expect(config.serviceConfig.apiToken).toBe("anahtar-A");
  config.serviceConfig.apiToken = "";
  await config.loadStoredApiToken(); // kalıcı: uygulama yeniden açılınca da A'nın anahtarı
  expect(config.serviceConfig.apiToken).toBe("anahtar-A");
  await config.setStoredDeviceId("cihaz-B");
  expect(config.serviceConfig.apiToken).toBe("anahtar-B");
});

it("KARŞIT TE-2: halkada olmayan cihaz / eski backend (deviceId yok) → tek yuva AYNEN; aynı anahtar yeniden yazılmaz", async () => {
  await eslestir(undefined, "eski-backend-anahtari");
  await config.setStoredDeviceId("cihaz-C");
  expect(config.serviceConfig.apiToken).toBe("eski-backend-anahtari");
  await eslestir("cihaz-A", "anahtar-A");
  expect(await config.cihazinAnahtariniSec("cihaz-A")).toBe(false); // zaten seçili
  expect(await config.cihazinAnahtariniSec("")).toBe(false);
  await config.setStoredDeviceId(""); // boş kimlik: hiçbir şey değişmez
  expect(config.serviceConfig.apiToken).toBe("anahtar-A");
});

it("TE-2: aynı cihazla YENİDEN eşleşme eski anahtarını değiştirir; halka en çok 16 cihaz tutar (en eski düşer)", async () => {
  await eslestir("cihaz-A", "eski-A");
  await eslestir("cihaz-A", "yeni-A");
  for (let i = 0; i < 16; i++) await config.anahtariCihazaBagla(`d${i}`, `t${i}`);
  config.serviceConfig.apiToken = "";
  expect(await config.cihazinAnahtariniSec("cihaz-A")).toBe(false); // 17. girdi → en eski (cihaz-A) düştü
  expect(await config.cihazinAnahtariniSec("d15")).toBe(true);
  expect(config.serviceConfig.apiToken).toBe("t15");
  await config.anahtariCihazaBagla("", "x");
  await config.anahtariCihazaBagla("d1", "");
  expect(await config.cihazinAnahtariniSec("d1")).toBe(true);
  expect(config.serviceConfig.apiToken).toBe("t1");
});

it("KARŞIT TE-2: bozuk / dizi halka okunmaz (tek yuva); SecureStore yazımı düşse de eşleşme sürer", async () => {
  for (const ham of ["{bozuk", "[1,2]", "null"]) {
    await AsyncStorage.setItem("secure:pemf_anahtar_halkasi", ham);
    expect(await config.cihazinAnahtariniSec("cihaz-A")).toBe(false);
  }
  // SecureStore (jest kurulumunda AsyncStorage'a "secure:" önekiyle delege) halka yazımını reddeder
  // (async-storage jest mock'u zaten jest.fn — mockRestore uygulamayı SİLER; özgün uygulama geri konur)
  const setItem = AsyncStorage.setItem as unknown as jest.Mock;
  const ozgun = setItem.getMockImplementation() as (k: string, v: string) => Promise<void>;
  setItem.mockImplementation(async (k: string, v: string) => {
    if (k === "secure:pemf_anahtar_halkasi") throw new Error("keystore");
    return ozgun(k, v);
  });
  try {
    await eslestir("cihaz-A", "anahtar-A");
    expect(config.serviceConfig.apiToken).toBe("anahtar-A");
    expect(setItem).toHaveBeenCalledWith("secure:pemf_anahtar_halkasi", expect.any(String));
  } finally {
    setItem.mockImplementation(ozgun);
  }
});

it("TE-2 web: halka AsyncStorage'da ('@' önekli), aynı kural", async () => {
  RN.OS = "web";
  await eslestir("cihaz-A", "anahtar-A");
  await eslestir("cihaz-B", "anahtar-B");
  expect(await AsyncStorage.getItem("@pemf_anahtar_halkasi")).toContain("cihaz-A");
  await config.setStoredDeviceId("cihaz-A");
  expect(config.serviceConfig.apiToken).toBe("anahtar-A");
});

it("KRİTİK S-242.4: takas gövdesi cihaz ADINI taşır — Android üretici + model; yoksa 'Telefon'; web 'Tarayıcı'; EN; ≤ 64", async () => {
  RN.OS = "android";
  Object.defineProperty(Platform, "constants", { value: { Brand: " samsung ", Model: "SM-S918B" }, configurable: true });
  await eslestir("cihaz-A", "a");
  expect(govdeler[0]).toEqual({ code: "K7M2Q9XA", ad: "samsung SM-S918B" });
  Object.defineProperty(Platform, "constants", { value: { Brand: "", Model: 7 }, configurable: true });
  expect(cihazAdi()).toBe("Telefon");
  Object.defineProperty(Platform, "constants", { value: undefined, configurable: true });
  expect(cihazAdi()).toBe("Telefon");
  Object.defineProperty(Platform, "constants", { value: { Brand: "B", Model: "x".repeat(80) }, configurable: true });
  expect(cihazAdi()).toHaveLength(64);
  await act("en");
  Object.defineProperty(Platform, "constants", { value: {}, configurable: true });
  expect(cihazAdi()).toBe("Phone");
  RN.OS = "web";
  expect(cihazAdi()).toBe("Browser");
  await act("tr");
  expect(cihazAdi()).toBe("Tarayıcı");
});
