// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — `useIkizKamerasi`: dijital ikize canlı kabin kamerası (sözleşme v2 §9).
 *  · anahtar KAPALIYKEN (varsayılan) HİÇ istek yok, ikize yalnız `durum: "kapali"` (kare YOK);
 *  · açık + görünür → kimlikli `POST /ikiz/kamera/baslat` → ~3 Hz `GET /ikiz/kamera/kare` (üst üste binmez) → `pemf.ikiz.kamera` beyaz liste;
 *  · anahtar kapanınca / ekran gizlenince istek DURUR + `POST /ikiz/kamera/durdur` + ikize son ileti `kapali`; görünür olunca yeniden başlar;
 *  · sunucu "kapali" derse (önizleme kamerayı bıraktı) en sık 2 sn'de bir yeniden başlatır ve ikize `kapali` İLETMEZ;
 *  · başlatma `aiPro` / `secilmedi` / ağ hatası → durum ikize; kare ağ hatası → `hata`;
 *  · akış biterken yanıt bekleyen başlatma gelince ikiz tüketicisi yine bırakılır; geç gelen kare ikize gitmez;
 *  · ikiz kamerayı istemiyorsa ayar okunmaz bile.
 */
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";
import { KAMERA_ARALIK_MS, KAMERA_YENIDEN_BASLAT_MS, useIkizKamerasi } from "@/hooks/useIkizKamerasi";
import { IKIZ_KAMERA_ANAHTARI, ikizKameraAyariniSifirla, ikizKameraAyariYaz } from "@/services/ikizKameraAyari";

const SESSIZ = { silent: true };
const KARE = {
  durum: "tamam",
  kare: { bicim: "jpeg", veri: "QUJD", genislik: 640, yukseklik: 360, yasMs: 20 },
  duzeltilmis: false,
  poz: null,
  zaman: 7,
  gizli: "x",
};

const akit = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const yollar = (m: jest.Mock) => m.mock.calls.map((c) => c[0]);

describe("DI3 useIkizKamerasi", () => {
  let gorunurluk: (s: string) => void;
  let gorunurlukCasusu: jest.SpyInstance;
  let gonder: jest.Mock;
  let baslatYaniti: unknown;
  let kareYaniti: unknown;

  beforeEach(async () => {
    jest.useFakeTimers();
    ikizKameraAyariniSifirla();
    await AsyncStorage.clear();
    gorunurluk = () => {};
    gorunurlukCasusu = jest.spyOn(AppState, "addEventListener").mockImplementation(((_t: string, f: (s: string) => void) => {
      gorunurluk = f;
      return { remove: jest.fn() };
    }) as never);
    gonder = jest.fn();
    baslatYaniti = { durum: "tamam" };
    kareYaniti = KARE;
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockApiGet.mockImplementation(async () => kareYaniti);
    mockApiPost.mockImplementation(async (yol: string) => (yol.endsWith("/baslat") ? baslatYaniti : { durum: "kapali" }));
  });
  afterEach(() => {
    jest.useRealTimers();
    gorunurlukCasusu.mockRestore();
  });

  const kur = (istendi = true) =>
    renderHook(({ i }: { i: boolean }) => useIkizKamerasi(i, gonder), { initialProps: { i: istendi } });
  const sonIleti = () => gonder.mock.calls[gonder.mock.calls.length - 1][0];

  it("sözleşme v2 §9: 2–5 kare/sn; yeniden başlatma aralığı kare aralığından uzun", () => {
    expect(1000 / KAMERA_ARALIK_MS).toBeGreaterThanOrEqual(2);
    expect(1000 / KAMERA_ARALIK_MS).toBeLessThanOrEqual(5);
    expect(KAMERA_YENIDEN_BASLAT_MS).toBeGreaterThan(KAMERA_ARALIK_MS);
  });

  it("anahtar KAPALIYKEN (varsayılan) hiç istek yok; ikize yalnız durum 'kapali', kare YOK", async () => {
    const h = kur();
    await akit(5000);
    expect(mockApiGet).not.toHaveBeenCalled();
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(gonder).toHaveBeenCalledTimes(1);
    expect(sonIleti()).toMatchObject({ tur: "pemf.ikiz.kamera", surum: 2, durum: "kapali" });
    expect(sonIleti().kare).toBeUndefined();
    h.unmount();
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it("açık → baslat → ~3 Hz kare (üst üste binmez) → beyaz liste; kapanınca durdur + son ileti 'kapali'", async () => {
    await AsyncStorage.setItem(IKIZ_KAMERA_ANAHTARI, "1");
    const h = kur();
    await akit();
    expect(mockApiPost.mock.calls[0]).toEqual(["/ikiz/kamera/baslat", {}, null, SESSIZ]);
    expect(mockApiGet.mock.calls).toEqual([["/ikiz/kamera/kare", null, SESSIZ]]);
    expect(sonIleti()).toEqual({ tur: "pemf.ikiz.kamera", surum: 2, ...KARE, gizli: undefined });
    expect("gizli" in sonIleti()).toBe(false);
    await akit(KAMERA_ARALIK_MS - 1);
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    await akit(1);
    expect(mockApiGet).toHaveBeenCalledTimes(2);
    await akit(KAMERA_ARALIK_MS * 3);
    expect(mockApiGet).toHaveBeenCalledTimes(5);
    await act(async () => {
      await ikizKameraAyariYaz(false);
    });
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur"]);
    expect(sonIleti()).toMatchObject({ durum: "kapali" });
    await akit(5000);
    expect(mockApiGet).toHaveBeenCalledTimes(5);
    h.unmount();
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur"]);
  });

  it("ekran gizlenince durur + 'kapali'; görünür olunca yeniden başlar", async () => {
    await ikizKameraAyariYaz(true);
    const h = kur();
    await akit();
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    await act(async () => gorunurluk("background"));
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur"]);
    expect(sonIleti()).toMatchObject({ durum: "kapali" });
    await akit(3000);
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    await act(async () => gorunurluk("active"));
    await akit();
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur", "/ikiz/kamera/baslat"]);
    expect(mockApiGet).toHaveBeenCalledTimes(2);
    h.unmount();
  });

  it("sunucu 'kapali' derse en sık 2 sn'de bir yeniden başlatır, ikize 'kapali' İLETMEZ", async () => {
    await ikizKameraAyariYaz(true);
    kareYaniti = { durum: "kapali" };
    const h = kur();
    await akit();
    const baslatma = () => yollar(mockApiPost).filter((y) => y.endsWith("/baslat")).length;
    expect(baslatma()).toBe(1);
    await akit(KAMERA_YENIDEN_BASLAT_MS - KAMERA_ARALIK_MS);
    expect(baslatma()).toBe(1);
    await akit(KAMERA_ARALIK_MS * 2);
    expect(baslatma()).toBe(2);
    expect(gonder).not.toHaveBeenCalled();
    kareYaniti = KARE;
    await akit(KAMERA_ARALIK_MS);
    expect(sonIleti()).toMatchObject({ durum: "tamam" });
    h.unmount();
  });

  it("başlatma aiPro / secilmedi / ağ hatası → durum ikize; kare ağ hatası → 'hata'", async () => {
    await ikizKameraAyariYaz(true);
    baslatYaniti = { durum: "aiPro", poz: null };
    const a = kur();
    await akit();
    expect(gonder.mock.calls[0][0]).toMatchObject({ durum: "aiPro" });
    a.unmount();
    gonder.mockClear();
    baslatYaniti = { durum: "secilmedi" };
    kareYaniti = null;
    const b = kur();
    await akit();
    expect(gonder.mock.calls.map((c) => c[0].durum)).toEqual(["secilmedi", "hata"]);
    b.unmount();
    gonder.mockClear();
    baslatYaniti = null;
    const c = kur();
    await akit();
    expect(gonder.mock.calls[0][0]).toMatchObject({ durum: "hata" });
    c.unmount();
  });

  it("akış biterken bekleyen başlatma gelince ikiz tüketicisi YİNE bırakılır; geç gelen kare ikize GİTMEZ", async () => {
    await ikizKameraAyariYaz(true);
    let coz: (v: unknown) => void = () => {};
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (coz = r)));
    const a = kur();
    await akit();
    a.unmount();
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur"]);
    await act(async () => coz({ durum: "tamam" }));
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur", "/ikiz/kamera/durdur"]);
    expect(mockApiGet).not.toHaveBeenCalled();
    expect(gonder).not.toHaveBeenCalled();
    // kare yanıtı beklenirken akış biter → yanıt ikize gitmez, yeni tur kurulmaz
    mockApiPost.mockClear();
    let kareCoz: (v: unknown) => void = () => {};
    mockApiGet.mockImplementationOnce(() => new Promise((r) => (kareCoz = r)));
    const b = kur();
    await akit();
    b.unmount();
    await act(async () => kareCoz(KARE));
    await akit(2000);
    expect(gonder).not.toHaveBeenCalled();
    expect(mockApiGet).toHaveBeenCalledTimes(1);
  });

  it("'kapali' sonrası yeniden başlatma beklenirken akış biterse yeni tur kurulmaz", async () => {
    await ikizKameraAyariYaz(true);
    kareYaniti = { durum: "kapali" };
    const h = kur();
    await akit();
    let coz: (v: unknown) => void = () => {};
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (coz = r)));
    await akit(KAMERA_YENIDEN_BASLAT_MS + KAMERA_ARALIK_MS);
    const istek = mockApiGet.mock.calls.length;
    h.unmount();
    await act(async () => coz({ durum: "tamam" }));
    await akit(3000);
    expect(mockApiGet).toHaveBeenCalledTimes(istek);
    expect(gonder).not.toHaveBeenCalled();
  });

  it("ikiz kamerayı istemiyorsa ayar okunmaz, istek yok; istemeye başlayınca okunur", async () => {
    await AsyncStorage.setItem(IKIZ_KAMERA_ANAHTARI, "1");
    const oku = (AsyncStorage.getItem as jest.Mock);
    oku.mockClear();
    const h = kur(false);
    await akit(2000);
    expect(oku).not.toHaveBeenCalled();
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(gonder).not.toHaveBeenCalled();
    h.rerender({ i: true });
    await akit();
    expect(oku).toHaveBeenCalledTimes(1);
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat"]);
    h.rerender({ i: false });
    await akit();
    expect(yollar(mockApiPost)).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur"]);
    await act(async () => {
      await ikizKameraAyariYaz(false); // abonelik bırakıldı — istenmiyorken ileti yok
    });
    expect(sonIleti().durum).toBe("tamam");
    h.unmount();
  });

  it("ayar okunmadan ikiz istemeyi bırakırsa geç gelen değer yok sayılır", async () => {
    let coz: (v: string | null) => void = () => {};
    (AsyncStorage.getItem as jest.Mock).mockReturnValueOnce(new Promise((r) => (coz = r)));
    const h = kur(true);
    h.rerender({ i: false });
    await act(async () => coz("1"));
    await akit(1000);
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(gonder).not.toHaveBeenCalled();
    h.unmount();
  });
});
