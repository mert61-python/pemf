// Author: mertaygn, cglrgrkn
/**
 * DA-15 (INC-B-51, INC-B-2 / K-b21) — kamera / galeri seçimi SESSİZ kalmaz; telefon kamerası açıkken uygulama bellekten atılırsa çekilen
 * fotoğraf geri alınır. DA-18 (INC-B-43 DG-4) — seçim anında önceki görüntü geçersiz, son seçilen kazanır.
 * GERÇEK: kanca + AsyncStorage (resmî jest sahtesi). SAHTE: Expo seçici / küçültücü (cihaz), bildirim ve gezinti bağlamları.
 */
const mockToast = jest.fn();
let mockHasta: { id?: string; name?: string } | null = { id: "h1", name: "Mia" };
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: mockHasta }) }));
const mockSecici = { izin: jest.fn(), kamera: jest.fn(), galeri: jest.fn(), bekleyen: jest.fn() };
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  requestCameraPermissionsAsync: () => mockSecici.izin(),
  launchCameraAsync: (o: unknown) => mockSecici.kamera(o),
  launchImageLibraryAsync: (o: unknown) => mockSecici.galeri(o),
  getPendingResultAsync: () => mockSecici.bekleyen(),
}));
const mockKucult = jest.fn();
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: (...a: unknown[]) => mockKucult(...a) }));

import { useState } from "react";
import { Platform } from "react-native";
import { act, renderHook } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "i18next";

import { cihazKamerasiVar, shrinkForUpload, useGorselSecimi, YARIM_SECIM_ANAHTARI, YARIM_SECIM_OMRU_MS, type SecilenGorsel } from "@/hooks/useGorselSecimi";

const ilkPlatform = Platform.OS;
const platform = (os: typeof Platform.OS) => { (Platform as { OS: string }).OS = os; };
const secim = (uri: string) => ({ canceled: false, assets: [{ uri }] });
const izKoy = (iz: unknown) => AsyncStorage.setItem(YARIM_SECIM_ANAHTARI, typeof iz === "string" ? iz : JSON.stringify(iz));
const iz = (d: object = {}) => ({ modul: "m1", hayvan: "h1", zaman: Date.now() - 1000, ...d });
const bekle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await Promise.resolve(); }); };

const izin = { reddet: jest.fn(), kapat: jest.fn() };
const secildi = jest.fn();
const baslarken = jest.fn();
const geriAlindi = jest.fn();
function kur(o: { kamerasiz?: boolean; geri?: boolean; duzenle?: boolean; kalite?: number } = {}) {
  return renderHook(({ modul }: { modul: string }) => {
    const [gorunen, setGorunen] = useState<string | null>("file:///eski.jpg");
    return useGorselSecimi({
      modul, gorunen, duzenle: o.duzenle, kalite: o.kalite, izin: o.kamerasiz ? undefined : izin,
      baslarken: () => { baslarken(); setGorunen(null); },
      secildi: (g: SecilenGorsel) => { secildi(g); setGorunen(g.uri); },
      geriAlindi: o.geri ? geriAlindi : undefined,
    });
  }, { initialProps: { modul: "m1" } });
}

beforeEach(async () => {
  [mockToast, izin.reddet, izin.kapat, secildi, baslarken, geriAlindi, ...Object.values(mockSecici), mockKucult].forEach((f) => f.mockReset());
  mockHasta = { id: "h1", name: "Mia" };
  mockSecici.izin.mockResolvedValue({ granted: true });
  mockSecici.bekleyen.mockResolvedValue(null);
  mockKucult.mockImplementation(async (uri: string) => ({ uri: `${uri}#kucuk`, base64: "QUJD" }));
  await AsyncStorage.clear();
  platform("ios");
});
afterAll(() => platform(ilkPlatform));

describe("kamera / galeri SESSİZ kalmaz (INC-B-51)", () => {
  it("KRİTİK: izin reddedilirse neden kutusu istenir, kamera açılmaya ÇALIŞILMAZ, iz kalmaz", async () => {
    mockSecici.izin.mockResolvedValue({ granted: false });
    const { result } = kur();
    await act(async () => { await result.current.kameradan(); });
    expect(izin.reddet).toHaveBeenCalledWith("kamera");
    expect(izin.kapat).not.toHaveBeenCalled();
    expect(mockSecici.kamera).not.toHaveBeenCalled();
    expect(baslarken).not.toHaveBeenCalled(); // eldeki görüntü durur
    expect(await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI)).toBeNull();
  });

  it("izin varsa eski ret kutusu kapanır; kamera seçenekleriyle açılır, küçültülmüş kare verilir", async () => {
    mockSecici.kamera.mockResolvedValue(secim("file:///a.jpg"));
    const { result } = kur({ duzenle: true, kalite: 0.7 });
    await act(async () => { await result.current.kameradan(); });
    expect(izin.kapat).toHaveBeenCalledTimes(1);
    expect(mockSecici.kamera).toHaveBeenCalledWith({ allowsEditing: true, quality: 0.7, base64: true });
    expect(baslarken).toHaveBeenCalledTimes(1);
    expect(secildi.mock.calls).toEqual([[{ uri: "file:///a.jpg#kucuk", base64: "QUJD", file: null }]]);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it.each([
    ["kameradan" as const, "kamera" as const, "ai.gorsel.kameraAcilamadi"],
    ["galeriden" as const, "galeri" as const, "ai.gorsel.galeriAcilamadi"],
  ])("KRİTİK: %s açılamazsa ne yapılacağını söyler, eldeki görüntü durur, iz silinir", async (ad, secici, anahtar) => {
    mockSecici[secici].mockRejectedValue(new Error("Camera is busy"));
    const { result } = kur();
    await act(async () => { await result.current[ad](); });
    expect(mockToast.mock.calls).toEqual([[i18n.t(anahtar as never), "error"]]);
    expect(baslarken).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI)).toBeNull();
  });

  it("galeri izin SORMAZ; varsayılan seçenekler; web dosyası varsa taşınır", async () => {
    const dosya = { ad: "f" };
    mockSecici.galeri.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///g.jpg", file: dosya }] });
    const { result } = kur({ kamerasiz: true });
    await act(async () => { await result.current.galeriden(); });
    expect(mockSecici.izin).not.toHaveBeenCalled();
    expect(mockSecici.galeri).toHaveBeenCalledWith({ mediaTypes: "Images", allowsEditing: false, quality: 0.8, base64: true });
    expect(secildi.mock.calls[0][0].file).toBe(dosya);
  });

  it("vazgeçilirse hiçbir şey değişmez; izin kutusu olmayan modülde ret çökmez", async () => {
    mockSecici.kamera.mockResolvedValue({ canceled: true, assets: null });
    const { result } = kur({ kamerasiz: true });
    await act(async () => { await result.current.kameradan(); });
    mockSecici.izin.mockResolvedValue({ granted: false });
    await act(async () => { await result.current.kameradan(); });
    expect(mockSecici.kamera).toHaveBeenCalledTimes(1);
    expect([baslarken.mock.calls.length, secildi.mock.calls.length, mockToast.mock.calls.length]).toEqual([0, 0, 0]);
  });

  it("küçültücü düşerse orijinal verilir; base64 yoksa null", async () => {
    mockKucult.mockRejectedValueOnce(new Error("bellek"));
    expect(await shrinkForUpload("file:///x.jpg")).toEqual({ uri: "file:///x.jpg", base64: null });
    mockKucult.mockResolvedValueOnce({ uri: "file:///y.jpg" });
    expect(await shrinkForUpload("file:///x.jpg")).toEqual({ uri: "file:///y.jpg", base64: null });
    expect(mockKucult).toHaveBeenLastCalledWith("file:///x.jpg", [{ resize: { width: 1500 } }], { compress: 0.7, format: "jpeg", base64: true });
  });
});

describe("yarıda kalan çekim geri alınır (INC-B-2 / K-b21)", () => {
  it("KRİTİK: kamera açıkken iz DURUR (modül + hayvan kimliği + saat; ad ve görüntü YOK), dönünce silinir", async () => {
    let coz!: (v: unknown) => void;
    mockSecici.kamera.mockReturnValue(new Promise((r) => { coz = r; }));
    const { result } = kur();
    let biten!: Promise<unknown>;
    await act(async () => { biten = result.current.kameradan() as Promise<unknown>; await Promise.resolve(); });
    await bekle();
    const ham = JSON.parse((await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI))!);
    expect(Object.keys(ham).sort()).toEqual(["hayvan", "modul", "zaman"]);
    expect([ham.modul, ham.hayvan, Math.abs(Date.now() - ham.zaman) < 60_000]).toEqual(["m1", "h1", true]);
    await act(async () => { coz({ canceled: true }); await biten; });
    expect(await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI)).toBeNull();
  });

  it("hayvan kimliği yoksa iz yazılmaz (hangi hayvanın olduğu bilinemez)", async () => {
    mockHasta = { name: "Mia" };
    const yaz = AsyncStorage.setItem as jest.Mock; // resmî sahte zaten jest.fn
    yaz.mockClear();
    mockSecici.kamera.mockResolvedValue({ canceled: true });
    const { result } = kur();
    await act(async () => { await result.current.kameradan(); });
    expect(yaz).not.toHaveBeenCalled();
  });

  it("KRİTİK: uygulama yeniden açılınca aynı modül + aynı hayvan → fotoğraf gelir, kullanıcı haberdar edilir, iz tüketilir", async () => {
    platform("android");
    await izKoy(iz());
    mockSecici.bekleyen.mockResolvedValue(secim("file:///cekilen.jpg"));
    kur();
    await bekle();
    expect(baslarken).toHaveBeenCalledTimes(1);
    expect(secildi.mock.calls).toEqual([[{ uri: "file:///cekilen.jpg#kucuk", base64: "QUJD", file: null }]]);
    expect(mockToast.mock.calls).toEqual([[i18n.t("ai.gorsel.yarimCekimGeriAlindi"), "info"]]);
    expect(await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI)).toBeNull();
  });

  it("`geriAlindi` verilirse o çağrılır (seçim = değerlendirme olan ekranda kendiliğinden BAŞLAMAZ)", async () => {
    platform("android");
    await izKoy(iz());
    mockSecici.bekleyen.mockResolvedValue(secim("file:///cekilen.jpg"));
    kur({ geri: true });
    await bekle();
    expect(geriAlindi).toHaveBeenCalledTimes(1);
    expect(secildi).not.toHaveBeenCalled();
  });

  it.each([
    ["başka modül", () => iz({ modul: "m2" })],
    ["başka hayvan", () => iz({ hayvan: "h2" })],
    ["bir saat dolmuş", () => iz({ zaman: Date.now() - YARIM_SECIM_OMRU_MS })],
    ["saat ileride (cihaz saati değişmiş)", () => iz({ zaman: Date.now() + 60_000 })],
    ["zaman yok", () => ({ modul: "m1", hayvan: "h1" })],
    ["bozuk kayıt", () => "{bozuk"],
  ])("KRİTİK: %s → fotoğraf ALINMAZ (iz de tüketilmez)", async (_ad, kayit) => {
    platform("android");
    await izKoy(kayit());
    mockSecici.bekleyen.mockResolvedValue(secim("file:///baskasinin.jpg"));
    kur();
    await bekle();
    expect(mockSecici.bekleyen).not.toHaveBeenCalled();
    expect(secildi).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(YARIM_SECIM_ANAHTARI)).not.toBeNull();
  });

  it("hiç iz yoksa telefona sorulmaz, ekran boş kalır", async () => {
    platform("android");
    kur();
    await bekle();
    expect(mockSecici.bekleyen).not.toHaveBeenCalled();
    expect([baslarken.mock.calls.length, mockToast.mock.calls.length]).toEqual([0, 0]);
  });

  it("süre sınırının hemen altı alınır", async () => {
    platform("android");
    await izKoy(iz({ zaman: Date.now() - YARIM_SECIM_OMRU_MS + 30_000 }));
    mockSecici.bekleyen.mockResolvedValue(secim("file:///c.jpg"));
    kur();
    await bekle();
    expect(secildi).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["yok", null],
    ["hata", { code: "E", message: "m" }],
    ["vazgeçilmiş", { canceled: true, assets: null }],
  ])("bekleyen sonuç %s → ekran boş kalır, bildirim yok", async (_ad, sonuc) => {
    platform("android");
    await izKoy(iz());
    mockSecici.bekleyen.mockResolvedValue(sonuc);
    kur();
    await bekle();
    expect(mockSecici.bekleyen).toHaveBeenCalledTimes(1);
    expect([baslarken.mock.calls.length, mockToast.mock.calls.length]).toEqual([0, 0]);
  });

  it("okuma düşerse ekran çalışır; iPhone'da ve hayvan seçili değilken hiç bakılmaz", async () => {
    platform("android");
    await izKoy(iz());
    mockSecici.bekleyen.mockRejectedValue(new Error("yerel"));
    kur();
    await bekle();
    expect(baslarken).not.toHaveBeenCalled();
    const oku = AsyncStorage.getItem as jest.Mock;
    oku.mockClear();
    platform("ios");
    kur();
    platform("android");
    mockHasta = null;
    kur();
    await bekle();
    expect(oku).not.toHaveBeenCalled();
  });

  it("SIRA: kullanıcı bu arada yeni fotoğraf seçtiyse eski çekim onun ÜSTÜNE gelmez", async () => {
    platform("android");
    await izKoy(iz());
    let coz!: (v: unknown) => void;
    mockSecici.bekleyen.mockReturnValue(new Promise((r) => { coz = r; }));
    mockSecici.galeri.mockResolvedValue(secim("file:///yeni.jpg"));
    const { result } = kur();
    await bekle();
    await act(async () => { await result.current.galeriden(); });
    await act(async () => { coz(secim("file:///eski-cekim.jpg")); });
    await bekle();
    expect(secildi.mock.calls.map((c) => c[0].uri)).toEqual(["file:///yeni.jpg#kucuk"]);
  });

  it("SIRA: modül kapandıysa iz tüketilmez (sonra yeniden açılınca alınır); sonuç geç gelirse yazılmaz", async () => {
    platform("android");
    await izKoy(iz());
    let coz!: (v: unknown) => void;
    (AsyncStorage.getItem as jest.Mock).mockReturnValueOnce(new Promise((r) => { coz = r; }));
    const ilk = kur();
    ilk.unmount();
    await act(async () => { coz(JSON.stringify(iz())); });
    await bekle();
    expect(mockSecici.bekleyen).not.toHaveBeenCalled();
    let coz2!: (v: unknown) => void;
    mockSecici.bekleyen.mockReturnValue(new Promise((r) => { coz2 = r; }));
    const ikinci = kur();
    await bekle();
    ikinci.unmount();
    await act(async () => { coz2(secim("file:///gec.jpg")); });
    await bekle();
    expect(baslarken).not.toHaveBeenCalled();
  });
});

describe("son seçilen kazanır (DA-18 / DG-4)", () => {
  const ertelenen = () => {
    const cozler: Record<string, () => void> = {};
    mockKucult.mockImplementation((uri: string) => new Promise((r) => { cozler[uri] = () => r({ uri: `${uri}#kucuk`, base64: "Qg==" }); }));
    return cozler;
  };

  it("KRİTİK SIRA: A küçültülürken B seçilir, A SONRA biter → yalnız B; seçim ANINDA eski görüntü görünmüyor sayılır", async () => {
    const cozler = ertelenen();
    const { result } = kur();
    expect(result.current.gorunuyorMu("file:///eski.jpg")).toBe(true);
    mockSecici.galeri.mockResolvedValueOnce(secim("A")).mockResolvedValueOnce(secim("B"));
    await act(async () => { void result.current.galeriden(); });
    await bekle();
    expect(result.current.gorunuyorMu("file:///eski.jpg")).toBe(false);
    expect(baslarken).toHaveBeenCalledTimes(1);
    await act(async () => { void result.current.galeriden(); });
    await bekle();
    await act(async () => { cozler.B(); });
    await act(async () => { cozler.A(); });
    await bekle();
    expect(secildi.mock.calls.map((c) => c[0].uri)).toEqual(["B#kucuk"]);
    expect(result.current.gorunuyorMu("B#kucuk")).toBe(true);
  });

  it("KRİTİK SIRA: ekran henüz yeniden çizilmeden de eski görüntü geçersizdir (uçuştaki eski yanıt araya giremez)", async () => {
    ertelenen();
    mockSecici.galeri.mockResolvedValue(secim("A"));
    const { result } = renderHook(() => useGorselSecimi({ modul: "m1", gorunen: "file:///eski.jpg", baslarken, secildi })); // çizim eski adreste
    await act(async () => { void result.current.galeriden(); });
    await bekle();
    expect(baslarken).toHaveBeenCalledTimes(1);
    expect(result.current.gorunuyorMu("file:///eski.jpg")).toBe(false);
  });

  it("KRİTİK SIRA: `birak` (Yeni Fotoğraf / canlı) ya da ekranın kapanması süren küçültmeyi geçersiz kılar", async () => {
    const cozler = ertelenen();
    const u = kur();
    mockSecici.galeri.mockResolvedValue(secim("A"));
    await act(async () => { void u.result.current.galeriden(); });
    await bekle();
    act(() => u.result.current.birak());
    expect(u.result.current.gorunuyorMu(null)).toBe(true);
    await act(async () => { cozler.A(); });
    await bekle();
    expect(secildi).not.toHaveBeenCalled();
    await act(async () => { void u.result.current.galeriden(); });
    await bekle();
    u.unmount();
    await act(async () => { cozler.A(); });
    await bekle();
    expect(secildi).not.toHaveBeenCalled();
  });

  it("aynı fotoğraf yeniden seçilince de görünür sayılır (adres değişmez → sonucu yazılır)", async () => {
    mockKucult.mockRejectedValue(new Error("küçültülemedi")); // adres aynı kalır
    mockSecici.galeri.mockResolvedValue(secim("file:///ayni.jpg"));
    const { result } = kur();
    await act(async () => { await result.current.galeriden(); });
    await act(async () => { await result.current.galeriden(); });
    expect(result.current.gorunuyorMu("file:///ayni.jpg")).toBe(true);
  });
});

it("telefonda düğme her zaman kamera açar", () => expect(cihazKamerasiVar()).toBe(true));
