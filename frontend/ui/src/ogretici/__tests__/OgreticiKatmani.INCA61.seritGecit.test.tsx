// Author: mertaygn, cglrgrkn
/**
 * INC-A-61 (1) (Y708 · DG-1 / GUV-1 / GUV-2, YÜKSEK — YAYINI TIKAR) — tanıtım deposu + apiClient geçidi modül düzeyinde: sağlayıcı sökülünce
 * (profil değişimi, çıkış, hesap geçişi) ya da dil seçimi beklenirken çıkılınca kip ŞERİTSİZ açık kalıyordu → "Seans başladı" der, karta komut
 * gitmez, kayıt yazılmaz. DEĞİŞMEZ KURAL: TANITIM şeridi çizili ⟺ geçit AÇIK (iki yönde — şerit çizilirken gerçek karta komut da gitmez).
 * GERÇEK: sağlayıcı, katman, motor, depo, apiClient geçidi. Sahte: gerçek kart durumu, profil, gezinme, dil seçimi (sunucu yanıtı geciken), ağ.
 */
let mockGercek: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockGercek, gercekSnapshot: mockGercek, donanimBelirsiz: false }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockNav }) }));
const mockNav = jest.fn();
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
let mockDilCoz: () => void = () => undefined;
jest.mock("@/components/domain/DilSecimKarti", () => ({
  useDilSecimi: () => ({ etkin: "tr", sec: () => new Promise<void>((r) => (mockDilCoz = r)) }),
}));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: false }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BackHandler } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/ogretici/OgreticiContext";
import { OgreticiKatmani } from "@/ogretici/OgreticiKatmani";
import { olcucusuz } from "@/ogretici/olcucu";
import { bolumKaydet, defteriBosalt } from "@/ogretici/kayit";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { apiPost } from "@/services/apiClient";
import { tanitimGecidiAcik } from "@/services/tanitimGecidi";

const ADIM = { ekran: null, hedef: null, metin: () => "metin", beklenen: "ileri" as const };
let o: ReturnType<typeof useOgretici> = null;
function Yakala() {
  o = useOgretici();
  return null;
}
const Agac = ({ katman = true }: { katman?: boolean }) => (
  <OgreticiProvider>
    <Yakala />
    {katman ? <OgreticiKatmani olcucu={olcucusuz} /> : null}
  </OgreticiProvider>
);
type U = ReturnType<typeof render>;
const seritVar = (u: U) => u.queryByTestId("ogretici-tanitim-seridi") !== null;
/** Değişmez kural — her adımda iki yönde. */
const kural = (u: U) => {
  expect(seritVar(u)).toBe(tanitimGecidiAcik());
  expect(tanitimDeposu.acikMi()).toBe(tanitimGecidiAcik());
};
const ciz = async () => {
  const u = render(<Agac />);
  await act(async () => {});
  return u;
};
const baslat = (ilkAcilis = false) => act(async () => void o!.baslat("V1", { ilkAcilis }));
const bas = (u: U, id: string) => act(async () => void fireEvent.press(u.getByTestId(id)));
const fetchMock = jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}) }));
/** Gerçek seans başlatma isteği ağa çıkıyor mu? */
const gercekBaslat = async () => {
  fetchMock.mockClear();
  await apiPost("/session/start", {}, null, { silent: true });
  return fetchMock.mock.calls.length > 0;
};

beforeEach(async () => {
  await AsyncStorage.clear();
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  defteriBosalt();
  bolumKaydet("veterinarian", "masaustu", { id: "V1", baslik: () => "x", ekranlar: [], adimlar: [{ id: "1", ...ADIM }, { id: "2", ...ADIM }] });
  mockGercek = {};
});

describe("INC-A-61 (1) — TANITIM şeridi yoksa geçit KAPALI", () => {
  it("KRİTİK SIRA: tanıtım açık → sağlayıcı SÖKÜLÜR (profil değişimi / çıkış / hesap geçişi) → geçit kapanır, Başlat GERÇEĞE gider", async () => {
    const u = await ciz();
    await baslat();
    kural(u);
    expect(await gercekBaslat()).toBe(false); // aparat: tanıtımda ağ yok
    await act(async () => u.unmount());
    expect(tanitimGecidiAcik()).toBe(false);
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(await gercekBaslat()).toBe(true);
    // Yeniden kurulunca (yeni profil) eski kapanış iletisi ÇIKMAZ.
    const yeni = await ciz();
    expect(yeni.queryByTestId("ogretici-kapanis-iletisi")).toBeNull();
    kural(yeni);
  });

  it("KRİTİK SIRA: yalnız KATMAN (şerit) sökülür → geçit kapanır, motor da durur (şeritsiz bölüm sürmez)", async () => {
    const u = await ciz();
    await baslat();
    await act(async () => u.rerender(<Agac katman={false} />));
    expect(tanitimGecidiAcik()).toBe(false);
    expect(o!.durum.bolum).toBeNull();
    expect(o!.durum.son).toBe("cikildi");
  });

  it("KRİTİK: şerit takılı değilken depo AÇILMAZ; öğretici de başlamaz (balon var, geçit yok hâli de oluşmaz)", async () => {
    expect(tanitimDeposu.ac(null)).toBe("seritYok");
    expect(tanitimGecidiAcik()).toBe(false);
    render(<Agac katman={false} />);
    await act(async () => {});
    let sonuc: unknown;
    await act(async () => void (sonuc = o!.baslat("V1")));
    expect(sonuc).toBe("seritYok");
    expect(o!.durum.bolum).toBeNull();
  });

  it("iki katman varken biri sökülünce tanıtım SÜRER (öbürünün şeridi çizili); sonuncusu sökülünce kapanır", async () => {
    const birak1 = tanitimDeposu.seridiBagla();
    const birak2 = tanitimDeposu.seridiBagla();
    expect(tanitimDeposu.ac(null)).toBeNull();
    birak1();
    birak1(); // iki kez bırakmak sayacı bozmaz
    expect(tanitimGecidiAcik()).toBe(true);
    birak2();
    expect(tanitimGecidiAcik()).toBe(false);
  });
});

describe("INC-A-61 (1) — dil seçimi beklenirken", () => {
  it("dil sorusunda şerit ÇİZİLMEZ (geçit kapalı: Başlat gerçeğe gider); çıkış düğmesi var", async () => {
    const u = await ciz();
    await baslat(true);
    expect(u.queryByTestId("ogretici-dil-sorusu")).not.toBeNull();
    kural(u);
    expect(await gercekBaslat()).toBe(true);
    await bas(u, "ogretici-dil-cik");
    expect(u.queryByTestId("ogretici-dil-sorusu")).toBeNull();
    kural(u);
  });

  it("KARŞIT: dil yanıtı gelince tanıtım açılır, şerit çizilir", async () => {
    const u = await ciz();
    await baslat(true);
    await bas(u, "ogretici-dil-en");
    kural(u); // yanıt gelmedi: hâlâ kapalı
    expect(tanitimGecidiAcik()).toBe(false);
    await act(async () => mockDilCoz());
    expect(tanitimGecidiAcik()).toBe(true);
    kural(u);
  });

  it("KRİTİK SIRA: dil seçildi, yanıt GELMEDEN çıkıldı → geç yanıt tanıtımı AÇMAZ", async () => {
    const u = await ciz();
    await baslat(true);
    await bas(u, "ogretici-dil-tr");
    await act(async () => o!.cik());
    await act(async () => mockDilCoz());
    expect(tanitimGecidiAcik()).toBe(false);
    kural(u);
  });

  it("KRİTİK SIRA: dil seçildi, yanıt gelmeden sağlayıcı SÖKÜLDÜ → geç yanıt tanıtımı AÇMAZ (başka katman takılı olsa da)", async () => {
    const u = await ciz();
    await baslat(true);
    await bas(u, "ogretici-dil-tr");
    await act(async () => u.unmount());
    const birak = tanitimDeposu.seridiBagla(); // yeni hesabın katmanı takıldı
    await act(async () => mockDilCoz());
    expect(tanitimGecidiAcik()).toBe(false);
    birak();
  });

  it("KRİTİK SIRA: dil yanıtı beklenirken GERÇEK kart sürmeye başladı → geç yanıt tanıtımı AÇMAZ, öğretici kapanır", async () => {
    const u = await ciz();
    await baslat(true);
    await bas(u, "ogretici-dil-tr");
    mockGercek = { coils: [{ id: 1, running: true }] };
    await act(async () => u.rerender(<Agac />));
    const ac = jest.spyOn(tanitimDeposu, "ac");
    await act(async () => mockDilCoz());
    expect(ac.mock.results.map((r) => r.value)).toEqual(["gercekSuruyor"]); // eski çizimin "engel yok"u ile açmayı DENEMEZ
    ac.mockRestore();
    expect(o!.durum.bolum).toBeNull();
    kural(u);
  });

  it("Android geri: dil sorusunda çıkar (telefonda dil seçmeden çıkış yolu)", async () => {
    const dinleyiciler: (() => boolean)[] = [];
    const ekle = jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_ad: string, f: () => boolean) => {
      dinleyiciler.push(f);
      return { remove: () => undefined };
    }) as never);
    const u = await ciz();
    await baslat(true);
    await act(async () => void expect(dinleyiciler[dinleyiciler.length - 1]()).toBe(true));
    expect(u.queryByTestId("ogretici-dil-sorusu")).toBeNull();
    ekle.mockRestore();
  });
});

it("INC-A-61 (1) — depo öğretici dışından açık kaldıysa bile şerit ÇİZİLİ ve [Tanıtımdan çık] kapatır", async () => {
  const u = await ciz();
  await act(async () => void tanitimDeposu.ac(null));
  kural(u);
  expect(seritVar(u)).toBe(true);
  await bas(u, "ogretici-cik");
  expect(tanitimGecidiAcik()).toBe(false);
  kural(u);
});
