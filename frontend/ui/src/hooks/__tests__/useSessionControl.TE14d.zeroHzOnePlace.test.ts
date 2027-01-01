/**
 * TE-14 (d) (istem 120 R1c · tezgâh 15-12 `ekran\kt_2_0hz_park.png`, NOTLAR 19:38) — 7 kart 0 Hz ile "Bobin Ayarlarıyla Başlat":
 * AYNI ileti İKİ yerde (kırmızı "Sunucu Hatası: …" bildirimi + "Hata" penceresi) ve iç kod "A-05" kullanıcıya görünüyordu. Kök: `apiPost`
 * HTTP ret gerekçesini genel "Sunucu Hatası" tostuyla basıyor, `startSession` aynı gerekçeyi `lastError()`a koyuyor, Kontrol ekranı da
 * onu pencerede gösteriyordu. SÖZLEŞME: `/session/start` ret gerekçesini YALNIZ çağıran (Kontrol penceresi) gösterir — tost YOK; 0 Hz
 * iletileri iç kod taşımaz (TR + EN). Zaman aşımı da TEK yerde (pencerede); KARŞIT: başka uçların HTTP ret ve zaman aşımı tostu AYNEN.
 * Sahte yalnız ağ (fetch) + tost köprüsü sınırında; apiClient ve kanca GERÇEK.
 */
import { act, renderHook } from "@testing-library/react-native";
import i18n from "i18next";

import { setActiveProfile } from "@/services/activeProfile";
import { apiPost } from "@/services/apiClient";
import * as toastBridge from "@/services/toastBridge";
import { serviceConfig } from "@/services/config";
import { useSessionControl, type SessionStartParams } from "@/hooks/useSessionControl";

// Sunucunun GERÇEK katalog metni (arka uç `seans.hata.sifirHzBobinler`) — sözleşme metinle değil kaynakla bağlı.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SUNUCU_TR = require("../../../../../backend/server/src/pemf_backend/i18n/tr.json");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SUNUCU_EN = require("../../../../../backend/server/src/pemf_backend/i18n/en.json");
const SIFIR_HZ_BOBINLER: string = SUNUCU_TR.seans.hata.sifirHzBobinler;

const START: SessionStartParams = {
  mode: "Manuel",
  frequency: 100,
  duty: 25,
  intensity: 0,
  durationMinutes: 20,
  coilIds: [1, 2, 3, 4, 5, 6, 7],
  baslatmaTuru: "bobin",
};

let tostlar: string[];
function ag(baslat: (url: string) => Promise<unknown>) {
  global.fetch = jest.fn((url: string) => {
    if (String(url).endsWith("/session/active")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}), text: async () => "{}" });
    }
    return baslat(String(url));
  }) as unknown as typeof fetch;
}
const yanit = (status: number, govde: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => govde, text: async () => JSON.stringify(govde) });

beforeEach(() => {
  serviceConfig.apiBaseUrl = "http://192.168.1.147:8000/api";
  serviceConfig.apiToken = "";
  tostlar = [];
  jest.spyOn(toastBridge, "emitToast").mockImplementation((m: string) => {
    tostlar.push(m);
    return true;
  });
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it("KRİTİK TE-14 (d): 7 kart 0 Hz reddi (503 + gerekçe) → gerekçe YALNIZ lastError'da (pencere), 'Sunucu Hatası' tostu YOK", async () => {
  ag(() => yanit(503, { detail: SIFIR_HZ_BOBINLER }));
  const { result } = renderHook(() => useSessionControl());
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.startSession(START);
  });
  expect(ok).toBe(false);
  expect(result.current.lastError()).toBe(SIFIR_HZ_BOBINLER); // Kontrol ekranı bunu TEK pencerede gösterir
  expect(tostlar).toEqual([]); // ikinci kopya (kırmızı bildirim) YOK
  expect(result.current.isActive).toBe(false);
});

it.each([["veterinarian", "Seans başlatılamadı."], ["researcher", "Deney başlatılamadı."]])("TE-14 (d) · %s: gerekçesiz 5xx reddi de iki yerde gösterilmez — pencere 'başlatılamadı' der, tost yok", async (profile, text) => {
  const clear = setActiveProfile(profile);
  ag(() => yanit(500, {}));
  const { result } = renderHook(() => useSessionControl());
  await act(async () => {
    await result.current.startSession(START);
  });
  expect(result.current.lastError()).toBe(text);
  expect(tostlar).toEqual([]);
  clear();
});

const noReply = () => Promise.reject(Object.assign(new Error("abort"), { name: "AbortError" }));

it("KRİTİK GK6 YENİ-C17: yanıt gecikince 'başlatılamadı' denmez — seans sonradan başlayabilir, eylem ACİL DURDUR; tek yerde yazar", async () => {
  ag(noReply);
  const { result } = renderHook(() => useSessionControl());
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.startSession(START);
  });
  expect(ok).toBe(false);
  expect(result.current.lastError()).toBe("Yanıt gecikti; seans birazdan başlayabilir. Başlamasını istemiyorsanız bu pencereyi kapatıp ACİL DURDUR'a basın.");
  expect(tostlar).toEqual([]);
  // Bağlantı hiç kurulamadıysa istek sunucuya gitmemiştir: eski yazı.
  ag(() => Promise.reject(new TypeError("Failed to fetch")));
  await act(async () => {
    await result.current.startSession(START);
  });
  expect(result.current.lastError()).toBe(i18n.t("kontrol.ekran.seansBaslatilamadi"));
});

it("KARŞIT: `onTimeout` vermeyen istekte zaman aşımı tostu AYNEN", async () => {
  ag(noReply);
  await apiPost("/coil/batch", {}, null);
  expect(tostlar).toHaveLength(1);
  expect(tostlar[0]).toContain(i18n.t("ortak.hata.zamanAsimiBaslik"));
});

it("KARŞIT TE-14 (d): başka uçların HTTP ret tostu AYNEN ('Sunucu Hatası: <gerekçe>')", async () => {
  ag(() => yanit(503, { detail: "Kayıt veritabanı açılamadı" }));
  await apiPost("/coil/batch", {}, null);
  expect(tostlar).toEqual([`${i18n.t("ortak.hata.sunucuHatasi")}: Kayıt veritabanı açılamadı`]);
});

it("KRİTİK TE-14 (d): 0 Hz iletileri iç kod (A-05) taşımaz — sunucu TR + EN, arayüz TR + EN; anlam AYNEN", async () => {
  for (const k of [SUNUCU_TR, SUNUCU_EN]) {
    for (const m of [k.seans.hata.sifirHz, k.seans.hata.sifirHzBobinler]) {
      expect(m).not.toMatch(/A-?05/);
      expect(m).toMatch(/0 Hz/);
    }
  }
  expect(SUNUCU_TR.seans.hata.sifirHzBobinler).toBe(
    "Bütün bobin kartlarında frekans 0 Hz: 0 Hz = DURDURMA — bobinler park edildi (durduruldu), seans BAŞLATILMADI. Sürmek istediğiniz bobinin kartına frekans girin.",
  );
  expect(SUNUCU_TR.seans.hata.sifirHz).toBe("Frekans 0 Hz = DURDURMA: bobinler durduruldu, seans BAŞLATILMADI. Frekans girin.");
  expect(i18n.t("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "5" })).toBe(
    "Frekansı 0 Hz girilen bobin durduruldu (0 Hz = DURDURMA): Bobin 5.",
  );
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  try {
    expect(i18n.t("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "5" })).toBe("Coils with frequency 0 Hz were stopped (0 Hz = STOP): Coil 5.");
  } finally {
    await act(async () => {
      await i18n.changeLanguage("tr");
    });
  }
});
