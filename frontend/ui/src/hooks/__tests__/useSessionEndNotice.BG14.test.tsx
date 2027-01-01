// Author: mertaygn, cglrgrkn
/**
 * BG14 (gerçek kullanıcı denemesi; INC-E-47 DG-1'in ekrandaki kolu) — seans bitince ekranda tek belirti seans kartının kaybolmasıydı. Artık
 * kısa ileti: süre dolduysa "Seans tamamlandı.", dolmadan bittiyse "Seans durduruldu.".
 * KRİTİK: ACİL DURDUR'un gerektiği ya da durmanın bilinmediği hiçbir durumda "bitti" DENMEZ.
 */
const mockDinleyiciler = new Set<(b: { kanal: string }) => void>();
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
const mockTost = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockTost }) }));

import { act, renderHook } from "@testing-library/react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { BLOCKED_WINDOW_MS, RETRY_MS, SETTLE_MS, TOLERANCE_SEC, useSessionEndNotice, WINDOW_MS } from "@/hooks/useSessionEndNotice";
import { setActiveProfile } from "@/services/activeProfile";
import { yerelTeyitsizDuyur } from "@/services/estopReasons";

const SEANS = { isActive: true, durationSec: 600, elapsedSec: 100 };
const CUBUK = {};
const DURDU = { stm: "online", coils: [{ id: 1, running: false }] };
const cihazBildirimiDinle = (f: (b: { kanal: string }) => void) => {
  mockDinleyiciler.add(f);
  return () => void mockDinleyiciler.delete(f);
};
const ortam = { wsConnected: true, haveRealData: true, tanitimAcik: false, donanimBelirsiz: false, cihazBildirimiDinle };
let h: ReturnType<typeof renderHook<void, object>>;
const canli = (activeTreatment: object, ek: object = {}, snap: object = {}) => {
  const gercekSnapshot = { ...DURDU, activeTreatment, ...snap };
  mockLive = { ...ortam, snapshot: gercekSnapshot, gercekSnapshot, ...ek };
};
const ciz = (...a: Parameters<typeof canli>) => {
  canli(...a);
  h.rerender({});
};
const ileri = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
const haber = (kanal: string) => act(() => mockDinleyiciler.forEach((f) => f({ kanal })));
const BITTI = { isActive: false };

beforeEach(async () => {
  jest.useFakeTimers();
  mockTost.mockReset();
  mockDinleyiciler.clear();
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage("tr");
  canli(SEANS);
  h = renderHook(() => useSessionEndNotice(), { initialProps: {} });
});
afterEach(async () => {
  h.unmount();
  act(() => yerelTeyitsizDuyur(CUBUK, false));
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
  setActiveProfile(null);
  __bayrakTestiAyarla(null);
});

it.each([
  ["tr", "Seans tamamlandı.", "Seans durduruldu.", "veterinarian"],
  ["en", "Session completed.", "Session stopped.", "pet_owner"],
  ["tr", "Deney tamamlandı.", "Deney durduruldu.", "researcher"],
  ["en", "Experiment completed.", "Experiment stopped.", "researcher"],
])("KRİTİK (%s): süre dolduysa tamamlandı, dolmadan bittiyse durduruldu; bir kez, başarı türünde; araştırmada «deney» (%s, %s, %s)", async (dil, tamam, durdu, profil) => {
  setActiveProfile(profil);
  await act(async () => { await i18n.changeLanguage(dil); });
  ciz({ ...SEANS, elapsedSec: SEANS.durationSec - TOLERANCE_SEC });
  ciz(BITTI);
  expect(mockTost).not.toHaveBeenCalled(); // güvenlik haberi arkadan gelebilir
  ileri(SETTLE_MS);
  expect(mockTost.mock.calls).toEqual([[tamam, "success"]]);
  ciz({ ...BITTI });
  ileri(WINDOW_MS);
  expect(mockTost).toHaveBeenCalledTimes(1);
  ciz({ ...SEANS, elapsedSec: SEANS.durationSec - TOLERANCE_SEC - 1 });
  ciz(BITTI);
  ileri(SETTLE_MS);
  expect(mockTost.mock.calls.slice(1)).toEqual([[durdu, "success"]]);
});

it("seans yokken açılan uygulama ileti göstermez; süresi bilinmeyen seans 'tamamlandı' sayılmaz; kart hiç gelmezse de", () => {
  ciz(BITTI);
  ileri(SETTLE_MS);
  mockTost.mockClear();
  ciz(BITTI);
  ileri(WINDOW_MS);
  expect(mockTost).not.toHaveBeenCalled();
  ciz({ isActive: true, durationSec: 0, elapsedSec: 900 });
  ciz(BITTI);
  ileri(SETTLE_MS);
  ciz({ isActive: true, durationSec: 600 }); // ne kadar sürdüğü hiç gelmedi: "tamamlandı" denemez
  ciz(BITTI);
  ileri(SETTLE_MS);
  expect(mockTost.mock.calls).toEqual([["Seans durduruldu.", "success"], ["Seans durduruldu.", "success"]]);
  mockTost.mockClear();
  mockLive = { ...ortam, snapshot: { coils: [] } }; // LiveDataContext yokken / kayıt henüz gelmemişken
  h.rerender({});
  ileri(WINDOW_MS);
  expect(mockTost).not.toHaveBeenCalled();
});

describe("KRİTİK: durduğu BİLİNMİYORSA 'bitti' denmez", () => {
  it.each<[string, object, object]>([
    ["bobin hâlâ çalışıyor", {}, { coils: [{ id: 1, running: true }] }],
    ["ACİL DURDUR mandalı kurulu", {}, { estopMandali: { aktif: true } }],
    ["kart bağlantısı belirsiz", { donanimBelirsiz: true }, {}],
    ["telefon bağlantısı yok", { wsConnected: false }, {}],
    ["gerçek veri yok", { haveRealData: false }, {}],
    ["tanıtım açık", { tanitimAcik: true }, {}],
  ])("%s", (_ad, ek, snap) => {
    ciz(BITTI, ek, snap);
    ileri(WINDOW_MS * 2);
    ciz(BITTI); // sonradan düzelse de dakikalar önceki bitiş haber olmaz
    ileri(WINDOW_MS);
    expect(mockTost).not.toHaveBeenCalled();
  });

  it("bu cihazın durdurması doğrulanamadı", () => {
    act(() => yerelTeyitsizDuyur(CUBUK, true));
    ciz(BITTI);
    ileri(WINDOW_MS);
    expect(mockTost).not.toHaveBeenCalled();
  });

  it("GEÇ GELEN VERİ: bobinlerin durduğu biraz sonra öğrenilirse o an söylenir", () => {
    ciz(BITTI, {}, { coils: [{ id: 1, running: true }] });
    ileri(3000);
    expect(mockTost).not.toHaveBeenCalled();
    ciz(BITTI);
    ileri(0);
    expect(mockTost.mock.calls).toEqual([["Seans durduruldu.", "success"]]);
  });

  it.each(["önce", "sonra"])("sunucunun Güvenlik haberi (%s geldi) nedeni kendisi söyler → ileti susar; Seans haberi susturmaz", (sira) => {
    if (sira === "önce") haber("guvenlik");
    ciz(BITTI);
    if (sira === "sonra") {
      ileri(SETTLE_MS - 1);
      haber("guvenlik");
    }
    ileri(WINDOW_MS);
    expect(mockTost).not.toHaveBeenCalled();
    ciz(SEANS);
    haber("seans");
    ciz(BITTI);
    ileri(SETTLE_MS);
    expect(mockTost).toHaveBeenCalledTimes(1); // önceki seansın haberi sonrakini susturmaz
  });
});

it("beklerken yeni seans başlarsa önceki seansın iletisi gösterilmez", () => {
  ciz(BITTI);
  ileri(SETTLE_MS - 1);
  ciz({ ...SEANS, elapsedSec: 0 });
  ileri(WINDOW_MS);
  expect(mockTost).not.toHaveBeenCalled();
});

it("KRİTİK SIRA: ilk seansın iletisi beklerken ikinci seans güvenlik nedeniyle biterse İLKİNİN iletisi de gösterilmez", () => {
  ciz(BITTI);
  ciz({ ...SEANS, elapsedSec: 0 });
  haber("guvenlik");
  ciz(BITTI);
  ileri(WINDOW_MS);
  expect(mockTost).not.toHaveBeenCalled();
});

it("tanıtımdaki ÖRNEK seansın bitişi sayılmaz; tanıtım sürerken GERÇEK seansın bitişi izlenir", () => {
  ciz(BITTI);
  ileri(SETTLE_MS);
  mockTost.mockClear();
  mockLive = { ...ortam, snapshot: { ...DURDU, activeTreatment: SEANS }, gercekSnapshot: { ...DURDU, activeTreatment: BITTI } };
  h.rerender({});
  mockLive = { ...ortam, snapshot: { ...DURDU, activeTreatment: BITTI }, gercekSnapshot: { ...DURDU, activeTreatment: BITTI } };
  h.rerender({});
  ileri(WINDOW_MS);
  expect(mockTost).not.toHaveBeenCalled();
});

describe("H4-2.4 — ekranda hata iletisi varken bitiş haberi kaybolmaz", () => {
  it("KRİTİK: ileti çizilemezse (false) hata kalkana dek yeniden denenir, gösterilince bir daha denenmez", () => {
    mockTost.mockReturnValue(false);
    ciz(BITTI);
    ileri(SETTLE_MS);
    expect(mockTost).toHaveBeenCalledTimes(1);
    ileri(20_000); // hata iletisi en çok 20 sn durur — WINDOW_MS'ten uzun
    mockTost.mockClear();
    mockTost.mockReturnValue(true);
    ileri(RETRY_MS);
    expect(mockTost.mock.calls).toEqual([["Seans durduruldu.", "success"]]);
    ileri(BLOCKED_WINDOW_MS);
    expect(mockTost).toHaveBeenCalledTimes(1);
  });

  it("KARŞIT: süre aşılınca vazgeçilir (eski bitiş haber olmaz); yeni seans başlayınca beklenen ileti çıkmaz", () => {
    mockTost.mockReturnValue(false);
    ciz(BITTI);
    ileri(BLOCKED_WINDOW_MS + RETRY_MS);
    mockTost.mockClear();
    ileri(BLOCKED_WINDOW_MS);
    expect(mockTost).not.toHaveBeenCalled();
    ciz(SEANS);
    ciz(BITTI);
    ileri(SETTLE_MS);
    mockTost.mockClear();
    ciz(SEANS, {}, { coils: [{ id: 1, running: true }] });
    ileri(WINDOW_MS);
    expect(mockTost).not.toHaveBeenCalled();
  });
});

it("ekran sökülünce haber dinleyicisi bırakılır", () => {
  expect(mockDinleyiciler.size).toBe(1);
  h.unmount();
  expect(mockDinleyiciler.size).toBe(0);
});
