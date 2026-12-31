/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * KK1 (istem 65, Y323) — kabin kalibrasyonunu TAŞIMA (web / masaüstü yüzeyi):
 *  · Dışa aktar: masaüstünde (sunucu bu bilgisayarda) `kaydet: true` → SUNUCU masaüstüne yazar, yol gösterilir; tarayıcıda zip Blob ile
 *    iner (dosya adı sunucudan), içerik gelmezse / indirme kurulamazsa "kaydedilemedi" — "başlatıldı" YALAN söylemez.
 *  · İçe aktar: dosya → base64 → /incele (diske yazmaz) → ÖZET (paket tarihi / sürümü, alan kimliği, düzlem tarihi, kabin kimliği, dosya
 *    başına yeni / aynı / değişecek, değişmeyecekler) → "İçe aktar — onaylıyorum" → /ice-aktar {onay: true}; kimlik FARKLIYSA anahtar
 *    açılmadan düğme PASİF ve istek GİTMEZ; başarıda yeni durum üst karta, yedek yolu metinde.
 *  · Sunucu reddi (bozuk / değiştirilmiş paket) EYLEM metniyle aynen görünür; okunamayan dosya ayrı metin.
 *  · Kabin kimliği satırı dört durumda doğru metin; farklı + onaysız → "Aynı kabin — onaylıyorum" → /kimlik-onayla → yeni durum.
 *  · Telefon (native) yüzeyinde bileşen ÇİZİLMEZ.
 * SAHTE yalnız ağ sınırında (`apiClient`) + sunucu konumu (`backendPlace`) + tarayıcının dosya seçme / indirme düğümü.
 */
const mockPost = jest.fn();
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  AI_TIMEOUT_MS: 120000,
  KAMERA_TIMEOUT_MS: 120000,
}));
let mockYerel = false;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockYerel }));

import { laterPress } from "@/components/ui/__tests__/laterPress";
import { act } from "react";
import { createRoot } from "react-dom/client";
import i18n from "i18next";
import { Platform } from "react-native";
import { URL as NodeURL } from "url";
import { CabinCalibrationPack, type KabinKimligiDurumu } from "@/components/domain/CabinCalibrationPack";
import { CabinCalibrationCard } from "@/components/domain/CabinCalibrationCard";

const t = (k: string, o?: Record<string, unknown>): string => (i18n.t as unknown as (a: string, b?: object) => string)(k, o);

const OZET = (ek: Record<string, unknown> = {}) => ({
  alan: { var: true, kimlik: "e6f0971a52f6d6a0" },
  duzlem: { var: true, tarih: "2026-11-13T14:45:00" },
  paket: { olusturma: "2026-11-27T01:00:00", uygulamaSurumu: "1.9.54", kabinKimligi: { deger: "066DFF565251887067064422" } },
  dosyalar: [
    { ad: "alan_kalibrasyonu.json", boyut: 15920, mevcutVar: false, mevcutAyni: false },
    { ad: "duzlem_kalibrasyonu.json", boyut: 5928, mevcutVar: true, mevcutAyni: true },
    { ad: "duzlem_referans.png", boyut: 215705, mevcutVar: true, mevcutAyni: false },
  ],
  degismeyecek: ["sensor_noktalari.json"],
  kimlik: { durum: "ayni", paket: { deger: "066DFF565251887067064422" }, bagli: { deger: "066DFF565251887067064422" } },
  onayGerekli: false,
  ...ek,
});

/** İleti basılan düğmenin satırının hemen üstünde: pencerenin altına kaçmaz (YE-9). */
const hemenUstunde = (u: ReturnType<typeof render>, dugme: string) =>
  u.getByTestId("kabin-kalibrasyonu-paket-mesaj").nextElementSibling?.contains(u.getByTestId(dugme)) === true;

/** Gerçek web çizimi (react-dom); öğeler tarayıcının gördüğü hâliyle okunur. */
const cizilenler = new Set<() => void>();
function render(ilk: React.ReactElement) {
  const kap = document.body.appendChild(document.createElement("div"));
  const kok = createRoot(kap);
  const rerender = (el: React.ReactElement) => act(() => kok.render(el));
  rerender(ilk);
  const queryByTestId = (id: string) =>
    kap.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? document.querySelector<HTMLElement>(`[aria-modal="true"] [data-testid="${id}"]`); // pencere body düzeyinde
  const queryByText = (metin: string) => [...kap.querySelectorAll<HTMLElement>("*")].find((e) => !e.children.length && e.textContent === metin) ?? null;
  const olmali = (bul: (ad: string) => HTMLElement | null) => (ad: string) => {
    const e = bul(ad);
    if (!e) throw new Error(`"${ad}" ekranda yok: ${kap.textContent}`);
    return e;
  };
  const unmount = () => { cizilenler.delete(unmount); act(() => kok.unmount()); kap.remove(); };
  cizilenler.add(unmount);
  return { rerender, unmount, queryByTestId, queryByText, getByTestId: olmali(queryByTestId), getByText: olmali(queryByText) };
}
const bas = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const pasif = (el: Element) => el.getAttribute("aria-disabled") === "true";

let eskiURL: unknown;
let girdi: HTMLInputElement | null = null;
let baglanti: HTMLAnchorElement | null = null;
let casus: jest.SpyInstance;

function dosyaSec(baytlar: number[] | "patlar") {
  const dosya =
    baytlar === "patlar"
      ? { name: "x.zip", arrayBuffer: async () => Promise.reject(new Error("okunamadı")) }
      : { name: "PEMF-kabin-kalibrasyonu-2026-11-27.zip", arrayBuffer: async () => new Uint8Array(baytlar).buffer };
  Object.defineProperty(girdi!, "files", { value: [dosya], configurable: true });
  return act(async () => {
    await (girdi as unknown as { onchange: () => Promise<void> }).onchange();
  });
}

describe("KK1 CabinCalibrationPack (web)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("tr");
    mockPost.mockReset();
    mockYerel = false;
    girdi = null;
    baglanti = null;
    const gercek = document.createElement.bind(document);
    casus = jest.spyOn(document, "createElement").mockImplementation(((ad: string, sec?: ElementCreationOptions) => {
      const el = gercek(ad, sec);
      if (ad === "input") {
        girdi = el as HTMLInputElement;
        jest.spyOn(girdi, "click").mockImplementation(() => {});
      }
      if (ad === "a") {
        baglanti = el as HTMLAnchorElement;
        jest.spyOn(baglanti, "click").mockImplementation(() => {});
      }
      return el;
    }) as typeof document.createElement);
    // jsdom'da createObjectURL yok: düğümün URL'i + Blob URL sahtesi
    eskiURL = (global as unknown as { URL: unknown }).URL;
    const U = class extends NodeURL {} as unknown as { createObjectURL: unknown; revokeObjectURL: unknown };
    U.createObjectURL = jest.fn(() => "blob:kk");
    U.revokeObjectURL = jest.fn();
    (global as unknown as { URL: unknown }).URL = U;
  });
  afterEach(() => {
    for (const sok of [...cizilenler]) sok();
    casus.mockRestore();
    (global as unknown as { URL: unknown }).URL = eskiURL;
  });

  it("masaüstünde dışa aktar: SUNUCU masaüstüne yazar (kaydet: true), yol gösterilir; yolsuz yanıt 'kaydedilemedi'", async () => {
    mockYerel = true;
    mockPost.mockResolvedValueOnce({ status: "success", yol: "C:\\Users\\Public\\Desktop\\PEMF-kabin-kalibrasyonu-2026-11-27.zip" });
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    expect(u.getByText(t("ai.kalibrasyon.paket.baslik"))).toBeTruthy();
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(mockPost.mock.calls[0][0]).toBe("/ai/pro/kalibrasyon/paket/disa-aktar");
    expect(mockPost.mock.calls[0][1]).toEqual({ kaydet: true });
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(
      t("ai.kalibrasyon.paket.kaydedildi", { yol: "C:\\Users\\Public\\Desktop\\PEMF-kabin-kalibrasyonu-2026-11-27.zip" }),
    );
    expect(hemenUstunde(u, "kabin-kalibrasyonu-disa-aktar")).toBe(true);
    expect(baglanti).toBeNull();
    mockPost.mockResolvedValueOnce({ status: "success" });
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.kaydedilemedi"));
    mockPost.mockResolvedValueOnce(null);
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(u.queryByTestId("kabin-kalibrasyonu-paket-mesaj")).toBeNull(); // hata metnini apiPost / onHttpError verir
  });

  it("tarayıcıda dışa aktar: zip Blob ile iner (sunucunun adı), içerik yoksa 'kaydedilemedi' — 'başlatıldı' yalan söylemez", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    mockPost.mockResolvedValueOnce({ status: "success", filename: "PEMF-kabin-kalibrasyonu-2026-11-27.zip", data_b64: "UEsDBA==" });
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(mockPost.mock.calls[0][1]).toEqual({});
    expect(baglanti!.download).toBe("PEMF-kabin-kalibrasyonu-2026-11-27.zip");
    expect(baglanti!.click).toHaveBeenCalledTimes(1);
    const U = (global as unknown as { URL: { revokeObjectURL: jest.Mock } }).URL;
    expect(U.revokeObjectURL).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(U.revokeObjectURL).toHaveBeenCalledWith("blob:kk"); // Blob URL serbest bırakılır
    jest.useRealTimers();
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(
      t("ai.kalibrasyon.paket.indirmeBasladi", { ad: "PEMF-kabin-kalibrasyonu-2026-11-27.zip" }),
    );
    baglanti = null;
    mockPost.mockResolvedValueOnce({ status: "success", filename: "b.zip", data_b64: "!!bozuk base64!!" });
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(baglanti).toBeNull(); // çözülemeyen içerik → indirme KURULMAZ
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.kaydedilemedi"));
    baglanti = null;
    mockPost.mockResolvedValueOnce({ status: "success", data_b64: "UEsDBA==" });
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(baglanti!.download).toBe("PEMF-kabin-kalibrasyonu.zip");
    baglanti = null;
    mockPost.mockResolvedValueOnce({ status: "success", filename: "a.zip" });
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(baglanti).toBeNull();
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.kaydedilemedi"));
  });

  it("KRİTİK içe aktar: ÖZET → onay → /ice-aktar {onay: true}; yeni durum üst karta, yedek yolu metinde", async () => {
    const onDurum = jest.fn();
    mockPost.mockImplementation(async (yol: string) =>
      yol.endsWith("/incele") ? { status: "success", ozet: OZET() } : { status: "success", durum: { gecerli: true }, yedek: "C:\\veri\\kabin_kalibrasyonu_yedek\\20261127-010203" },
    );
    const u = render(<CabinCalibrationPack onDurum={onDurum} />);
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    expect(girdi!.accept).toBe(".zip,application/zip");
    expect(girdi!.click).toHaveBeenCalledTimes(1);
    await dosyaSec([80, 75, 3, 4]);
    expect(mockPost.mock.calls[0][0]).toBe("/ai/pro/kalibrasyon/paket/incele");
    expect(mockPost.mock.calls[0][1]).toEqual({ paketB64: "UEsDBA==" });
    expect(onDurum).not.toHaveBeenCalled();
    const ozet = u.getByTestId("kabin-kalibrasyonu-paket-ozet");
    expect(ozet).toBeTruthy();
    expect(u.queryByText(t("ai.kalibrasyon.paket.ozetPaket", { tarih: "27.11.2026 01:00", surum: "1.9.54" }))).not.toBeNull(); // INC-D-4
    expect(u.getByText(t("ai.kalibrasyon.paket.ozetAlan", { kimlik: "e6f0971a52f6d6a0" }))).toBeTruthy();
    expect(u.queryByText(t("ai.kalibrasyon.paket.ozetDuzlem", { tarih: "13.11.2026 14:45" }))).not.toBeNull(); // INC-D-4
    expect(u.getByTestId("kabin-kalibrasyonu-paket-kabin").textContent).toBe(
      t("ai.kalibrasyon.paket.ozetKabin", { deger: "066DFF565251887067064422" }),
    );
    expect(u.getByTestId("kabin-kalibrasyonu-paket-dosya-alan_kalibrasyonu.json").textContent).toBe(
      t("ai.kalibrasyon.paket.dosyaYeni", { ad: "alan_kalibrasyonu.json", kb: "16" }),
    );
    expect(u.getByTestId("kabin-kalibrasyonu-paket-dosya-duzlem_kalibrasyonu.json").textContent).toBe(
      t("ai.kalibrasyon.paket.dosyaAyni", { ad: "duzlem_kalibrasyonu.json", kb: "6" }),
    );
    expect(u.getByTestId("kabin-kalibrasyonu-paket-dosya-duzlem_referans.png").textContent).toBe(
      t("ai.kalibrasyon.paket.dosyaDegisecek", { ad: "duzlem_referans.png", kb: "211" }),
    );
    expect(u.getByText(t("ai.kalibrasyon.paket.degismeyecek", { adlar: "sensor_noktalari.json" }))).toBeTruthy();
    expect(u.queryByTestId("kabin-kalibrasyonu-paket-kimlik-uyari")).toBeNull();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-paket-onayla")));
    expect(mockPost.mock.calls[1][0]).toBe("/ai/pro/kalibrasyon/paket/ice-aktar");
    expect(mockPost.mock.calls[1][1]).toEqual({ paketB64: "UEsDBA==", onay: true, kimlikUyusmazliginiOnayla: false });
    expect(onDurum).toHaveBeenCalledWith({ gecerli: true });
    expect(u.queryByTestId("kabin-kalibrasyonu-paket-ozet")).toBeNull();
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(
      t("ai.kalibrasyon.paket.iceAktarildi", { yedek: "C:\\veri\\kabin_kalibrasyonu_yedek\\20261127-010203" }),
    );
  });

  it("YE-9: özet açıkken onayın reddi özetin düğmesinin, dışa aktarmanın sonucu kendi düğmesinin üstünde yazar", async () => {
    mockYerel = true;
    const yanit: Record<string, unknown> = { incele: { status: "success", ozet: OZET() }, "disa-aktar": { yol: "C:\\a.zip" } };
    mockPost.mockImplementation(async (yol: string, _g: unknown, _f: unknown, o?: { onHttpError?: (s: number, d?: string) => void }) => {
      const y = yanit[yol.split("/").pop()!];
      if (!y) o?.onHttpError?.(409, "Başka bir içe aktarma sürüyor");
      return y ?? null;
    });
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([1]);
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-paket-onayla")));
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe("Başka bir içe aktarma sürüyor");
    expect(hemenUstunde(u, "kabin-kalibrasyonu-paket-onayla")).toBe(true);
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar")));
    expect(u.getByTestId("kabin-kalibrasyonu-paket-ozet")).toBeTruthy();
    expect(hemenUstunde(u, "kabin-kalibrasyonu-disa-aktar")).toBe(true);
    laterPress();
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-paket-onayla")));
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec("patlar");
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.okunamadi"));
    expect(hemenUstunde(u, "kabin-kalibrasyonu-ice-aktar")).toBe(true);
  });

  it("KRİTİK kimlik FARKLI: açık onay anahtarı kapalıyken düğme PASİF ve istek GİTMEZ; açınca kimlik onayıyla gider", async () => {
    const OZ = OZET({
      onayGerekli: true,
      kimlik: { durum: "farkli", paket: { deger: "AAA" }, bagli: { deger: "BBB" } },
      paket: { olusturma: null, uygulamaSurumu: "", kabinKimligi: null },
      alan: { var: false },
      duzlem: { var: false },
      degismeyecek: [],
    });
    mockPost.mockImplementation(async (yol: string) =>
      yol.endsWith("/incele") ? { status: "success", ozet: OZ } : { status: "success", durum: { gecerli: true }, yedek: null },
    );
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([1, 2, 3]);
    expect(u.getByText(t("ai.kalibrasyon.paket.ozetPaket", { tarih: "—", surum: "—" }))).toBeTruthy();
    expect(u.getByTestId("kabin-kalibrasyonu-paket-kabin").textContent).toBe(t("ai.kalibrasyon.paket.ozetKabinYok"));
    expect(u.getByTestId("kabin-kalibrasyonu-paket-kimlik-uyari").textContent).toBe(
      t("ai.kalibrasyon.kimlik.farkli", { kal: "AAA", bagli: "BBB" }),
    );
    expect(pasif(u.getByTestId("kabin-kalibrasyonu-paket-onayla"))).toBe(true);
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-paket-onayla")));
    expect(mockPost.mock.calls.filter((c) => c[0].endsWith("/ice-aktar"))).toHaveLength(0);
    bas(u.getByTestId("kabin-kalibrasyonu-paket-kimlik-onay").querySelector("input")!);
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-paket-onayla")));
    expect(mockPost.mock.calls[1][1]).toEqual({ paketB64: "AQID", onay: true, kimlikUyusmazliginiOnayla: true });
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.iceAktarildiYedeksiz"));
  });

  it("sunucu reddi EYLEM metniyle görünür; okunamayan dosya ayrı metin; vazgeç özeti kapatır; dosyasız seçim istek atmaz", async () => {
    const red = "Dosya bozuk ya da değiştirilmiş (alan_kalibrasyonu.json) — kalibrasyonu alınan bilgisayardan yeniden dışa aktarın.";
    mockPost.mockImplementation(async (_y: string, _g: unknown, _f: unknown, o?: { onHttpError?: (s: number, d?: string, g?: unknown) => void }) => {
      o?.onHttpError?.(422, undefined, { detail: { kod: "bozuk", mesaj: red } });
      return null;
    });
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([9]);
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(red);
    expect(u.queryByTestId("kabin-kalibrasyonu-paket-ozet")).toBeNull();
    mockPost.mockImplementation(async (_y: string, _g: unknown, _f: unknown, o?: { onHttpError?: (s: number, d?: string, g?: unknown) => void }) => {
      o?.onHttpError?.(409, "Başka bir içe aktarma sürüyor", { detail: "Başka bir içe aktarma sürüyor" });
      return null;
    });
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([9]);
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe("Başka bir içe aktarma sürüyor");
    mockPost.mockImplementation(async (_y: string, _g: unknown, _f: unknown, o?: { onHttpError?: (s: number, d?: string, g?: unknown) => void }) => {
      o?.onHttpError?.(500, undefined, null);
      return null;
    });
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([9]);
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.hata"));
    mockPost.mockImplementation(async (_y: string, _g: unknown, _f: unknown, o?: { onHttpError?: (s: number, d?: string, g?: unknown) => void }) => {
      o?.onHttpError?.(409, undefined, { detail: { ozet: {} } });
      return null;
    });
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([9]);
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.hata"));
    const n = mockPost.mock.calls.length;
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec("patlar");
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesaj").textContent).toBe(t("ai.kalibrasyon.paket.okunamadi"));
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    Object.defineProperty(girdi!, "files", { value: [], configurable: true });
    await act(async () => {
      await (girdi as unknown as { onchange: () => Promise<void> }).onchange();
    });
    expect(mockPost.mock.calls.length).toBe(n);
    mockPost.mockImplementation(async (yol: string) => (yol.endsWith("/incele") ? { status: "success", ozet: OZET() } : null));
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([1]);
    bas(u.getByTestId("kabin-kalibrasyonu-paket-vazgec"));
    expect(u.queryByTestId("kabin-kalibrasyonu-paket-ozet")).toBeNull();
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([1]);
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-paket-onayla")));
    expect(u.getByTestId("kabin-kalibrasyonu-paket-ozet")).toBeTruthy(); // yanıtsız içe aktarma özeti kapatmaz
  });

  it.each([
    [{ durum: "ayni", kalibrasyon: "K1", bagli: "K1", onaylandi: false }, "ai.kalibrasyon.kimlik.ayni", { deger: "K1" }],
    [{ durum: "bilinmiyor", kalibrasyon: "K1", bagli: null, onaylandi: false }, "ai.kalibrasyon.kimlik.bilinmiyor", { deger: "K1" }],
    [{ durum: "kimliksiz", kalibrasyon: null, bagli: "K2", onaylandi: false }, "ai.kalibrasyon.kimlik.kimliksiz", {}],
    [{ durum: "farkli", kalibrasyon: "K1", bagli: "K2", onaylandi: true }, "ai.kalibrasyon.kimlik.onaylandi", { bagli: "K2" }],
    [{ durum: "farkli", kalibrasyon: null, bagli: null, onaylandi: true }, "ai.kalibrasyon.kimlik.onaylandi", { bagli: "—" }],
  ])("kimlik satırı %j", (k, anahtar, p) => {
    const u = render(<CabinCalibrationPack kimlik={k as KabinKimligiDurumu} onDurum={jest.fn()} />);
    expect(u.getByTestId("kabin-kalibrasyonu-kimlik").textContent).toBe(t(anahtar, p));
    expect(u.queryByTestId("kabin-kalibrasyonu-kimlik-onayla")).toBeNull();
  });

  it("KRİTİK kimlik farklı + onaysız: uyarı + 'Aynı kabin' → /kimlik-onayla → yeni durum; kilitliyken pasif", async () => {
    const onDurum = jest.fn();
    const k = { durum: "farkli", kalibrasyon: "K1", bagli: "K2", onaylandi: false };
    mockPost.mockResolvedValueOnce({ status: "success", durum: { kabinKimligi: { onaylandi: true } } });
    const u = render(<CabinCalibrationPack kimlik={k} onDurum={onDurum} />);
    expect(u.getByTestId("kabin-kalibrasyonu-kimlik").textContent).toBe(t("ai.kalibrasyon.kimlik.farkli", { kal: "K1", bagli: "K2" }));
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-kimlik-onayla")));
    expect(mockPost.mock.calls[0][0]).toBe("/ai/pro/kalibrasyon/kimlik-onayla");
    expect(mockPost.mock.calls[0][1]).toEqual({});
    expect(onDurum).toHaveBeenCalledWith({ kabinKimligi: { onaylandi: true } });
    mockPost.mockResolvedValueOnce(null);
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-kimlik-onayla")));
    expect(onDurum).toHaveBeenCalledTimes(1);
    const k2 = render(<CabinCalibrationPack kimlik={{ ...k, kalibrasyon: null, bagli: null }} kilitli onDurum={onDurum} />);
    expect(k2.getByTestId("kabin-kalibrasyonu-kimlik").textContent).toBe(t("ai.kalibrasyon.kimlik.farkli", { kal: "—", bagli: "—" }));
    expect(pasif(k2.getByTestId("kabin-kalibrasyonu-kimlik-onayla"))).toBe(true);
    expect(pasif(k2.getByTestId("kabin-kalibrasyonu-ice-aktar"))).toBe(true);
    expect(pasif(k2.getByTestId("kabin-kalibrasyonu-disa-aktar"))).toBe(false); // dışa aktarma salt-okur
  });

  it("alan kalibrasyonu satırı: var (kimlik) / yok (içe aktarma EYLEMİ) / bozuk (kod); meşgulken bekleme metni", async () => {
    const u = render(<CabinCalibrationPack alan={{ var: true, gecerli: true, kimlik: "abc" }} onDurum={jest.fn()} />);
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toBe(t("ai.kalibrasyon.alan.var", { kimlik: "abc" }));
    u.rerender(<CabinCalibrationPack alan={{ var: false, gecerli: false, hata: "kalibrasyonYok" }} onDurum={jest.fn()} />);
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toBe(t("ai.kalibrasyon.alan.yok"));
    expect(t("ai.kalibrasyon.alan.yok")).toContain("'İçe aktar'");
    u.rerender(<CabinCalibrationPack alan={{ var: true, gecerli: false, hata: "kalibrasyonBozuk" }} onDurum={jest.fn()} />);
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toBe(t("ai.kalibrasyon.alan.bozuk", { kod: "kalibrasyonBozuk" }));
    u.rerender(<CabinCalibrationPack alan={{ var: true, gecerli: false }} onDurum={jest.fn()} />);
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toBe(t("ai.kalibrasyon.alan.bozuk", { kod: "—" }));
    u.rerender(<CabinCalibrationPack alan={{ var: true, gecerli: true }} onDurum={jest.fn()} />);
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toBe(t("ai.kalibrasyon.alan.var", { kimlik: "—" }));
    let bitir: (v: unknown) => void = () => {};
    mockPost.mockImplementationOnce(() => new Promise((r) => (bitir = r)));
    bas(u.getByTestId("kabin-kalibrasyonu-disa-aktar"));
    await act(async () => {});
    expect(u.getByTestId("kabin-kalibrasyonu-paket-mesgul")).toBeTruthy();
    expect(u.getByText(t("ai.kalibrasyon.paket.hazirlaniyor"))).toBeTruthy();
    await act(async () => bitir(null));
    let bitir2: (v: unknown) => void = () => {};
    mockPost.mockImplementationOnce(() => new Promise((r) => (bitir2 = r)));
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    Object.defineProperty(girdi!, "files", {
      value: [{ name: "a.zip", arrayBuffer: async () => new Uint8Array([1]).buffer }],
      configurable: true,
    });
    const s = (girdi as unknown as { onchange: () => Promise<void> }).onchange();
    await act(async () => {});
    expect(u.getByText(t("ai.kalibrasyon.paket.inceleniyor"))).toBeTruthy();
    await act(async () => {
      bitir2(null);
      await s;
    });
    expect(u.queryByTestId("kabin-kalibrasyonu-paket-mesgul")).toBeNull();
  });

  it("özette eksik alanlar '—' ile gösterilir (alan kimliği / kabin kimlikleri yok)", async () => {
    const OZ = OZET({ alan: { var: true }, onayGerekli: true, kimlik: { durum: "farkli", paket: null, bagli: null } });
    mockPost.mockResolvedValueOnce({ status: "success", ozet: OZ });
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([7]);
    expect(u.getByText(t("ai.kalibrasyon.paket.ozetAlan", { kimlik: "—" }))).toBeTruthy();
    expect(u.getByTestId("kabin-kalibrasyonu-paket-kimlik-uyari").textContent).toBe(
      t("ai.kalibrasyon.kimlik.farkli", { kal: "—", bagli: "—" }),
    );
  });

  it("KK1b sensör planı: planlı pakette özet satırı (hazır nokta sayısı, EN çoğul); plansız / alanı olmayan özette satır YOK", async () => {
    const planli = OZET({ plan: { var: true, noktaSayisi: 7 } });
    mockPost.mockResolvedValueOnce({ status: "success", ozet: planli });
    const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    bas(u.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([7]);
    expect(u.getByTestId("kabin-kalibrasyonu-paket-plan").textContent).toBe(t("ai.kalibrasyon.paket.ozetPlan", { count: 7 }));
    expect(u.getByTestId("kabin-kalibrasyonu-paket-plan").textContent).toBe(
      "Sensör ölçüm planı: 7 hazır nokta (Kabin sensörü › Sensör konumu)",
    );
    await i18n.changeLanguage("en");
    for (const [n, metin] of [
      [1, "Sensor measurement plan: 1 preset point (Cabin sensor › Sensor position)"],
      [2, "Sensor measurement plan: 2 preset points (Cabin sensor › Sensor position)"],
    ] as const) {
      mockPost.mockResolvedValueOnce({ status: "success", ozet: OZET({ plan: { var: true, noktaSayisi: n } }) });
      const e = render(<CabinCalibrationPack onDurum={jest.fn()} />);
      bas(e.getByTestId("kabin-kalibrasyonu-ice-aktar"));
      await dosyaSec([7]);
      expect(e.getByTestId("kabin-kalibrasyonu-paket-plan").textContent).toBe(metin);
      e.unmount();
    }
    await i18n.changeLanguage("tr");
    mockPost.mockResolvedValueOnce({ status: "success", ozet: OZET({ plan: { var: true } }) }); // sayısız (beklenmeyen) yanıt → 0, "{{count}}" sızmaz
    const s = render(<CabinCalibrationPack onDurum={jest.fn()} />);
    bas(s.getByTestId("kabin-kalibrasyonu-ice-aktar"));
    await dosyaSec([7]);
    expect(s.getByTestId("kabin-kalibrasyonu-paket-plan").textContent).toBe(
      "Sensör ölçüm planı: 0 hazır nokta (Kabin sensörü › Sensör konumu)",
    );
    s.unmount();
    for (const oz of [OZET({ plan: { var: false } }), OZET()]) {
      mockPost.mockResolvedValueOnce({ status: "success", ozet: oz });
      const p = render(<CabinCalibrationPack onDurum={jest.fn()} />);
      bas(p.getByTestId("kabin-kalibrasyonu-ice-aktar"));
      await dosyaSec([7]);
      expect(p.getByTestId("kabin-kalibrasyonu-paket-ozet")).toBeTruthy();
      expect(p.queryByTestId("kabin-kalibrasyonu-paket-plan")).toBeNull();
      p.unmount();
    }
  });

  it("KRİTİK kartın içinde: kalibrasyon YOKKEN de taşıma bölümü görünür; kimlik onayının yeni durumu KARTA işlenir", async () => {
    const farkli = { durum: "farkli", kalibrasyon: "K1", bagli: "K2", onaylandi: false };
    mockGet.mockResolvedValue({
      var: false,
      gecerli: false,
      hataMetni: "SUNUCU: kalibrasyon yok",
      alanKalibrasyonu: { var: false, gecerli: false, hata: "kalibrasyonYok" },
      kabinKimligi: farkli,
    });
    mockPost.mockResolvedValueOnce({
      status: "success",
      durum: { var: false, gecerli: false, kabinKimligi: { ...farkli, onaylandi: true }, alanKalibrasyonu: { var: false, gecerli: false } },
    });
    const u = render(<CabinCalibrationCard model="petri" />);
    expect(u.queryByTestId("kabin-kalibrasyonu-alan")).toBeNull(); // KA KP15: paket "Gelişmiş" katında (kapalı)
    bas(u.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
    await act(async () => {});
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toBe(t("ai.kalibrasyon.alan.yok"));
    expect(u.getByTestId("kabin-kalibrasyonu-kimlik").textContent).toBe(t("ai.kalibrasyon.kimlik.farkli", { kal: "K1", bagli: "K2" }));
    await act(async () => bas(u.getByTestId("kabin-kalibrasyonu-kimlik-onayla")));
    expect(u.getByTestId("kabin-kalibrasyonu-kimlik").textContent).toBe(t("ai.kalibrasyon.kimlik.onaylandi", { bagli: "K2" }));
    expect(u.queryByTestId("kabin-kalibrasyonu-kimlik-onayla")).toBeNull();
  });

  it("İngilizce: metinler EN katalogdan", async () => {
    await i18n.changeLanguage("en");
    const u = render(<CabinCalibrationPack alan={{ var: false, gecerli: false }} onDurum={jest.fn()} />);
    expect(u.getByText("Move the calibration (to another computer)")).toBeTruthy();
    expect(u.getByTestId("kabin-kalibrasyonu-alan").textContent).toContain("'Import'");
  });

  it("telefon (native) yüzeyinde ÇİZİLMEZ", () => {
    const eski = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    try {
      const u = render(<CabinCalibrationPack onDurum={jest.fn()} />);
      expect(u.queryByTestId("kabin-kalibrasyonu-paket")).toBeNull();
    } finally {
      (Platform as { OS: string }).OS = eski;
    }
  });
});
