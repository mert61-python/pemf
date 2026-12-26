// Author: mertaygn, cglrgrkn
/**
 * SHP-23 V7 × SHP-24 — tanıtımda "Kayıtlı ayarım": GERÇEK istemci (`sablonApi`) + gerçek geçit + gerçek tanıtım deposu.
 * Kullanıcının gerçek ayar listesi okunmaz ve değişmez; örnek ayar yalnız bellekte, tanıtım kapanınca silinir; yükleme seans başlatmaz.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://x" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));

import { ornekAraclari } from "@/ogretici/ornekAraclar";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { sablonApi, type SablonAyari } from "@/services/seansSablonlari";

const AYAR: SablonAyari = {
  frequency: 40, duty: 20, phase: 0, duration_minutes: 15, coil_ids: [1, 2], bobin_parametreleri: [], unipolar: null, baslatma_turu: "toplu",
};
const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const GERCEK = { sablonlar: [{ kimlik: "g1", ad: "Klinik ayarım", ayar: AYAR }], azami: 50 };
const fetchMock = jest.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify(GERCEK), { status: 200 }));
const adlar = async () => {
  const r = await sablonApi.listele();
  return r.tamam ? r.veri.sablonlar.map((s) => s.ad) : r.hata;
};

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockClear();
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.ac(null, DIL);
});

it("KRİTİK: tanıtımda gerçek ayar listesi istenmez — kaydedilen ayar yalnız örnek listeye girer, en yenisi üstte", async () => {
  expect(await adlar()).toEqual([]);
  const ilk = await sablonApi.kaydet("Sabah", AYAR);
  expect(ilk).toMatchObject({ tamam: true, veri: { sablon: { kimlik: "tanitim-ayar-1", ad: "Sabah", ayar: AYAR, son_kullanim: null, kullanim_sayisi: 0 } } });
  await sablonApi.kaydet("Akşam", AYAR);
  expect(await adlar()).toEqual(["Akşam", "Sabah"]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("KRİTİK: yükleme değerleri getirir, örnek kartta seans BAŞLATMAZ; olmayan ayar yüklenmiş sayılmaz", async () => {
  await sablonApi.kaydet("Sabah", AYAR);
  expect(await sablonApi.yukle("tanitim-ayar-1")).toMatchObject({ tamam: true, veri: { sablon: { ad: "Sabah", ayar: AYAR } } });
  expect(tanitimDeposu.durum().seans).toBeNull();
  expect((await sablonApi.yukle("tanitim-ayar-9")).tamam).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("adsız kayıt, ad değiştirme ve silme tanıtımda yapılmaz: başarı GÖRÜNMEZ, liste değişmez, ağa çıkmaz", async () => {
  await sablonApi.kaydet("Sabah", AYAR);
  const sonuc = [await sablonApi.kaydet("  ", AYAR), await sablonApi.adDegistir("tanitim-ayar-1", "Yeni"), await sablonApi.sil("tanitim-ayar-1"), await sablonApi.sil("g1")];
  expect(sonuc.map((s) => s.tamam)).toEqual([false, false, false, false]);
  expect(tanitimDeposu.yanitla("POST", "/seans-sablonlari", { ayar: AYAR })).toBeUndefined();
  expect(await adlar()).toEqual(["Sabah"]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("KRİTİK: tanıtım kapanınca örnek ayar silinir ve gerçeğe YAZILMAZ; KARŞIT: gerçek liste ve gerçek kayıt yine çalışır", async () => {
  ornekAraclari(() => undefined).ayarKaydet("Deneme");
  expect(tanitimDeposu.durum().ayarlar.map((a) => [a.ad, a.ayar.coil_ids, a.ayar.duration_minutes])).toEqual([["Deneme", [1, 2, 3, 4, 5, 6, 7], 20]]);
  tanitimDeposu.kapat("kullanici");
  expect(tanitimDeposu.durum().ayarlar).toEqual([]);
  expect((await sablonApi.yukle("tanitim-ayar-1")).tamam).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await adlar()).toEqual(["Klinik ayarım"]);
  await sablonApi.kaydet("Sabah", AYAR);
  expect(fetchMock.mock.calls.map(([y, i]) => [y, i?.method])).toEqual([["http://127.0.0.1:8000/api/seans-sablonlari", "GET"], ["http://127.0.0.1:8000/api/seans-sablonlari", "POST"]]);
});
