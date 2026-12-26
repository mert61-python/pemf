// Author: mertaygn, cglrgrkn
/**
 * GI3 GI2-B.2 — modül SÜRÜŞ izleyicisi (`services/moduller`): kayan ACİL DURDUR'un "modül sürüyor" bilgisi. Her uç yanıtının bayrağa
 * etkisi (başarılı / başarısız), `/moduller/durum` kolları (bobin true / false / alan yok · etkin yok · süreç ölü · etkinModulYok · bağlantı
 * hatası) ve `useModulSuruyor` (abonelik + yalnız sürerken yoklama + söküm). Sahte EN ALT katta: apiClient (`apiGet` / `apiPost`).
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(), apiPost: jest.fn() }));

import { act, renderHook } from "@testing-library/react-native";
import { apiGet, apiPost } from "@/services/apiClient";
import { MODUL_SURUS_YOKLAMA_MS, modulApi, useModulSuruyor } from "@/services/moduller";

const get = apiGet as jest.Mock;
const post = apiPost as jest.Mock;
type Hata = { onHttpError: (d: number, m?: string, h?: unknown) => void };
const basarili = (veri: unknown = {}) => post.mockResolvedValueOnce(veri);
const sunucuHatasi = (kod = "surucuHatasi") =>
  post.mockImplementationOnce(async (_y: string, _g: unknown, fb: unknown, o: Hata) => {
    o.onHttpError(502, undefined, { detail: { kod, alan: "" } });
    return fb;
  });
const durumYanit = (veri: unknown) => get.mockResolvedValueOnce(veri);
const durumHatasi = (kod: string) =>
  get.mockImplementationOnce(async (_y: string, fb: unknown, o: Hata) => {
    o.onHttpError(409, undefined, { detail: { kod, alan: "" } });
    return fb;
  });

/** Bayrağı kancayla okur (tek gerçek kaynak: kancanın gördüğü). */
function izle() {
  return renderHook(() => useModulSuruyor());
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});
afterEach(() => jest.useRealTimers());

it("başlat ✓ → sürüyor; başarısız durdur bayrağı DEĞİŞTİRMEZ; durdur ✓ → sürmüyor; başarısız başlat → sürmüyor kalır", async () => {
  const h = izle();
  expect(h.result.current).toBe(false);
  sunucuHatasi();
  await act(async () => void (await modulApi.baslat()));
  expect(h.result.current).toBe(false);
  basarili();
  await act(async () => void (await modulApi.baslat()));
  expect(h.result.current).toBe(true);
  basarili();
  await act(async () => void (await modulApi.baslat())); // ikinci başlat: değişiklik yok (bildirim tekrarı yok)
  expect(h.result.current).toBe(true);
  sunucuHatasi();
  await act(async () => void (await modulApi.durdur()));
  expect(h.result.current).toBe(true);
  basarili();
  await act(async () => void (await modulApi.durdur()));
  expect(h.result.current).toBe(false);
  h.unmount();
});

it("seç / bırak / gizle: başarılıysa sürmüyor (sunucu önceki modülü bırakır); başarısızsa ya da görünür kalınca değişmez", async () => {
  const h = izle();
  const surdur = async () => {
    basarili();
    await act(async () => void (await modulApi.baslat()));
    expect(h.result.current).toBe(true);
  };
  await surdur();
  sunucuHatasi("modulYok");
  await act(async () => void (await modulApi.sec("x")));
  expect(h.result.current).toBe(true);
  basarili();
  await act(async () => void (await modulApi.sec("x")));
  expect(h.result.current).toBe(false);
  await surdur();
  sunucuHatasi();
  await act(async () => void (await modulApi.birak()));
  expect(h.result.current).toBe(true);
  basarili();
  await act(async () => void (await modulApi.birak()));
  expect(h.result.current).toBe(false);
  await surdur();
  basarili({ gorunur: true });
  await act(async () => void (await modulApi.gorunurlukYaz(true)));
  expect(h.result.current).toBe(true);
  sunucuHatasi("ayarYazilamadi");
  await act(async () => void (await modulApi.gorunurlukYaz(false)));
  expect(h.result.current).toBe(true);
  basarili({ gorunur: false });
  await act(async () => void (await modulApi.gorunurlukYaz(false)));
  expect(h.result.current).toBe(false);
  h.unmount();
});

it("/moduller/durum: bobin true/false izlenir; bobin alanı yoksa değişmez; etkin yok / süreç ölü / etkinModulYok → sürmüyor; bağlantı hatası değişmez", async () => {
  const h = izle();
  const durum = async () => act(async () => void (await modulApi.durum()));
  durumYanit({ etkin: "ornek", canli: true, hata: null, surucu: { bobin: true } });
  await durum();
  expect(h.result.current).toBe(true);
  durumYanit({ etkin: "ornek", canli: true, hata: null, surucu: { calisiyor: false } }); // modül "bobin" alanı tanımlamıyor
  await durum();
  expect(h.result.current).toBe(true);
  durumYanit({ etkin: "ornek", canli: true, hata: null }); // sürücü durumu yok
  await durum();
  expect(h.result.current).toBe(true);
  durumHatasi("surucuYanitsiz");
  await durum();
  expect(h.result.current).toBe(true);
  get.mockResolvedValueOnce(null); // ulaşılamadı
  await durum();
  expect(h.result.current).toBe(true);
  durumYanit({ etkin: "ornek", canli: true, hata: null, surucu: { bobin: false } });
  await durum();
  expect(h.result.current).toBe(false);
  for (const sonlanis of [
    () => durumYanit({ etkin: null, canli: false, hata: null }),
    () => durumYanit({ etkin: "ornek", canli: false, hata: "surucuOldu", surucu: { bobin: true } }),
    () => durumHatasi("etkinModulYok"),
  ]) {
    durumYanit({ etkin: "ornek", canli: true, hata: null, surucu: { bobin: true } });
    await durum();
    expect(h.result.current).toBe(true);
    sonlanis();
    await durum();
    expect(h.result.current).toBe(false);
  }
  h.unmount();
});

it("useModulSuruyor YALNIZ sürerken yoklar (MODUL_SURUS_YOKLAMA_MS); sürüş bitince yoklama durur; söküldükten sonra bildirim almaz", async () => {
  jest.useFakeTimers();
  get.mockResolvedValue({ etkin: "ornek", canli: true, hata: null, surucu: { bobin: true } });
  const h = izle();
  await act(async () => {
    jest.advanceTimersByTime(MODUL_SURUS_YOKLAMA_MS * 3);
  });
  expect(get).not.toHaveBeenCalled(); // sürmüyorken yoklama YOK
  basarili();
  await act(async () => void (await modulApi.baslat()));
  expect(h.result.current).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(MODUL_SURUS_YOKLAMA_MS);
  });
  expect(get).toHaveBeenCalledTimes(1);
  expect(get.mock.calls[0][0]).toBe("/moduller/durum");
  get.mockResolvedValue({ etkin: "ornek", canli: true, hata: null, surucu: { bobin: false } });
  await act(async () => {
    jest.advanceTimersByTime(MODUL_SURUS_YOKLAMA_MS);
  });
  expect(h.result.current).toBe(false);
  const n = get.mock.calls.length;
  await act(async () => {
    jest.advanceTimersByTime(MODUL_SURUS_YOKLAMA_MS * 3);
  });
  expect(get.mock.calls.length).toBe(n); // sürüş bitti → yoklama durdu
  h.unmount();
  basarili();
  await act(async () => void (await modulApi.baslat())); // sökülmüş kanca güncellenmez (izleyici kaldırıldı)
  expect(h.result.current).toBe(false);
  basarili();
  await act(async () => void (await modulApi.durdur()));
});
