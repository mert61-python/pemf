// Author: mertaygn, cglrgrkn
/**
 * 2.4.4 DA5 — hasta seçici: BG83 = DA-47 (liste okunamayınca "Kayıtlı hasta yok" DENMEZ; ilk sayfa hızlı gelir, kalanı alta eklenir) ·
 * BG92 (seans bitince yukarı çıkan kart, "Durdur"a çift basışın ikincisini almaz). GERÇEK: PatientGate + AppNavProvider. SAHTE: ağ, bağlamlar.
 */
let mockProfil: "vet" | "sahip" = "vet";
let mockWs = true;
let mockEposta = "a@x.com";
/** Yanıtı testin verdiği an gelen okuma istekleri (sırayla). */
const mockWaiting: { path: string; reply: (v: unknown) => void }[] = [];
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn((path: string) => new Promise((reply) => { mockWaiting.push({ path, reply }); })),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ isExpert: mockProfil === "vet", isResearcher: false }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: mockEposta, operators: [{ email: "a@x.com" }] }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ wsConnected: mockWs }) }));

import React from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { PATIENT_PAGE, PatientGate } from "@/components/domain/PatientGate";
import { AppNavProvider, useAppNav, type SelectedPatient } from "@/context/AppNavContext";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const H = (n: number, ek: object = {}) => ({ id: `h${n}`, name: `Hasta ${n}`, species: "Kedi", operator_email: "a@x.com", ...ek });
const sira = (bas: number, son: number, ek: object = {}) => Array.from({ length: son - bas + 1 }, (_, i) => H(bas + i, ek));
let nav: ReturnType<typeof useAppNav>;
const mockGit = jest.fn();
function Yakala() { nav = useAppNav(); return null; }
const durdur = jest.fn();
const Agac = ({ suruyor = false }: { suruyor?: boolean }) => (
  <AppNavProvider navigateTo={mockGit}>
    <Yakala />
    <PatientGate soft seansSuruyor={suruyor}><Pressable testID="durdur" onPress={durdur}><Text>Durdur</Text></Pressable></PatientGate>
  </AppNavProvider>
);
type Ekran = ReturnType<typeof render>;
const bas = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const yanit = async (v: unknown) => {
  const istek = mockWaiting.shift()!;
  await act(async () => istek.reply(v));
  return istek.path;
};
const satirlar = (u: Ekran) => u.queryAllByLabelText(/^Seç: /).map((s) => String(s.props.accessibilityLabel).replace("Seç: ", ""));
const YOK = () => T("hasta.sozluk.klinik.bos");
/** Öğe ekranda yok. `toBeNull()` düşünce bütün öğe ağacını yazdırıp belleği tüketiyor. */
const yok = (oge: unknown) => expect(oge === null).toBe(true);
const ac = async (secili: SelectedPatient | null = null) => {
  const u = render(<Agac />);
  if (secili) await act(async () => nav.setSelectedPatient(secili));
  await bas(secili ? u.getByLabelText(new RegExp(`${secili.name}`)) : u.getByLabelText(T("hasta.sozluk.klinik.secKisa")));
  return u;
};
beforeEach(() => {
  mockProfil = "vet"; mockWs = true; mockEposta = "a@x.com"; mockWaiting.length = 0;
  durdur.mockClear(); mockGit.mockClear();
});
afterEach(() => jest.useRealTimers());

describe("BG83 = DA-47 — veterinerin seçicisi", () => {
  it.each([["503 / kopma", null], ["bozuk yanıt", { status: "error" }]])(
    "KRİTİK (%s): 'Kayıtlı hasta yok' DENMEZ — okunamadığı yazar, 'Tekrar dene' okur", async (_ad, bozuk) => {
      const u = await ac();
      expect(await yanit(bozuk)).toBe(`/patients?limit=${PATIENT_PAGE}`);
      yok(u.queryByText(YOK()));
      expect(u.getByText(T("hasta.kapi.hizliOkunamadi"))).toBeTruthy();
      yok(u.queryByTestId("hasta-secici-kalan")); // dönen çark kalmaz
      await bas(u.getByTestId("hasta-secici-yeniden"));
      await yanit({ data: [H(1)], total: 1 });
      expect(satirlar(u)).toEqual(["Hasta 1"]);
      yok(u.queryByText(T("hasta.kapi.hizliOkunamadi")));
      expect(mockWaiting).toHaveLength(0); // hepsi ilk sayfada → ikinci istek yok
    });

  it("KRİTİK (GEÇ GELEN VERİ): bağlantı geri gelince kendiliğinden yeniden okunur; tamamlanan liste yeniden İSTENMEZ", async () => {
    mockWs = false;
    const u = await ac();
    await yanit(null);
    mockWs = true;
    u.rerender(<Agac />);
    await act(async () => {});
    await yanit({ data: [H(1)], total: 1 });
    expect(satirlar(u)).toEqual(["Hasta 1"]);
    mockWs = false;
    u.rerender(<Agac />);
    await act(async () => {});
    expect(mockWaiting).toHaveLength(0);
  });

  it("KARŞIT: liste okundu ve boş → 'Kayıtlı hasta yok'; aramada eşleşme yoksa 'Eşleşme yok'", async () => {
    const u = await ac();
    await yanit({ data: [], total: 0 });
    expect(u.getByText(YOK())).toBeTruthy();
    u.unmount();
    const y = await ac();
    await yanit({ data: [H(1)], total: 1 });
    act(() => void fireEvent.changeText(y.getByLabelText(T("hasta.kapi.araEtiketi")), "Limon"));
    expect(y.getByText(T("hasta.kapi.eslesmeYok"))).toBeTruthy();
  });

  it("KRİTİK SIRA: ilk sayfa hemen seçilir; kalanı ALTA eklenir (görünen satır yer değiştirmez), yinelenen kayıt bir kez", async () => {
    const u = await ac({ id: "h40", name: "Hasta 40" });
    await yanit({ data: sira(1, PATIENT_PAGE), total: 41 });
    const ilk = satirlar(u);
    expect(ilk).toHaveLength(PATIENT_PAGE);
    expect(u.getByTestId("hasta-secici-kalan")).toBeTruthy();
    // Kalan beklenirken arama "eşleşme yok" DEMEZ
    const ara = (m: string) => act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.kapi.araEtiketi")), m));
    ara("Hasta 41");
    expect(satirlar(u)).toEqual([]);
    yok(u.queryByText(T("hasta.kapi.eslesmeYok")));
    expect(await yanit({ data: [H(41), ...sira(1, 40)] })).toBe("/patients");
    expect(satirlar(u)).toEqual(["Hasta 41"]);
    ara("");
    expect(satirlar(u)).toEqual([...ilk, "Hasta 41", ...sira(31, 40).map((h) => h.name)]);
    yok(u.queryByTestId("hasta-secici-kalan"));
    await bas(u.getByLabelText("Seç: Hasta 41"));
    expect(nav.selectedPatient).toMatchObject({ id: "h41" });
  });

  it("KRİTİK: sunucu toplamı söylüyorsa ona bakılır — tam dolu tek sayfada ikinci istek YOK, kısa gelen sayfanın kalanı istenir", async () => {
    const u = await ac();
    await yanit({ data: sira(1, PATIENT_PAGE), total: PATIENT_PAGE });
    expect([satirlar(u).length, mockWaiting.length]).toEqual([PATIENT_PAGE, 0]);
    u.unmount();
    const y = await ac();
    await yanit({ data: sira(1, 2), total: 3 });
    expect(await yanit({ data: sira(1, 3) })).toBe("/patients");
    expect(satirlar(y)).toEqual(["Hasta 1", "Hasta 2", "Hasta 3"]);
  });

  it("seçili hasta ilk sayfadaysa başta", async () => {
    const u = await ac({ id: "h3", name: "Hasta 3" });
    await yanit({ data: sira(1, 3), total: 3 });
    expect(satirlar(u)).toEqual(["Hasta 3", "Hasta 1", "Hasta 2"]);
  });

  it("KRİTİK: kalanı okunamazsa ilk sayfa DURUR, eksik olduğu yazar; aramada 'eşleşme yok' denmez; 'Tekrar dene' tamamlar", async () => {
    const u = await ac();
    await yanit({ data: sira(1, PATIENT_PAGE), total: 31 });
    await yanit(null);
    expect(satirlar(u)).toHaveLength(PATIENT_PAGE);
    expect(u.getByText(T("hasta.kapi.kalaniOkunamadi"))).toBeTruthy();
    act(() => void fireEvent.changeText(u.getByLabelText(T("hasta.kapi.araEtiketi")), "Hasta 31"));
    yok(u.queryByText(T("hasta.kapi.eslesmeYok")));
    await bas(u.getByTestId("hasta-secici-yeniden"));
    await yanit({ data: sira(1, PATIENT_PAGE), total: 31 });
    await yanit({ data: sira(1, 31) });
    expect(satirlar(u)).toEqual(["Hasta 31"]);
    yok(u.queryByTestId("hasta-secici-eksik"));
  });

  it("eski sunucu (toplam göndermez): dolu sayfanın ardı istenir, dolu olmayanın istenmez", async () => {
    const u = await ac();
    await yanit({ data: sira(1, PATIENT_PAGE) });
    expect(await yanit({ data: sira(1, 32) })).toBe("/patients");
    expect(satirlar(u)).toHaveLength(32);
    u.unmount();
    await ac();
    await yanit({ data: sira(1, PATIENT_PAGE - 1) });
    expect(mockWaiting).toHaveLength(0);
  });

  it("Y103: kimlik yokken beklenmez / eksik denmez — kimlik istemi yazar", async () => {
    mockEposta = "";
    const u = await ac();
    await yanit({ data: sira(1, PATIENT_PAGE), total: 31 });
    expect(satirlar(u)).toEqual([]);
    yok(u.queryByTestId("hasta-secici-kalan"));
    await yanit(null);
    yok(u.queryByTestId("hasta-secici-eksik"));
  });

  it("SIRA: seçici yanıttan önce kapatılırsa geç yanıt bir şey istemez / çizmez", async () => {
    const u = await ac();
    await bas(u.getByLabelText(T("ortak.kapat")));
    await yanit({ data: sira(1, PATIENT_PAGE), total: 31 });
    expect(mockWaiting).toHaveLength(0);
    await bas(u.getByLabelText(T("hasta.sozluk.klinik.secKisa")));
    await yanit({ data: sira(1, PATIENT_PAGE), total: 31 });
    await bas(u.getByLabelText(T("ortak.kapat")));
    await yanit({ data: sira(1, 31) });
    expect(satirlar(u)).toEqual([]);
  });
});

describe("DA-47 — ev sahibinin kapısı (tek hayvan kendiliğinden seçilir)", () => {
  const baskasi = { operator_email: "b@x.com" };
  const kapi = async () => { mockProfil = "sahip"; const u = render(<Agac />); await act(async () => {}); return u; };

  it("KRİTİK: ilk sayfada tek hayvan ama liste uzun → karar BÜTÜN listeyle (ikinci hayvan arkadaysa seçilmez)", async () => {
    await kapi();
    expect(await yanit({ data: [H(1), ...sira(2, PATIENT_PAGE, baskasi)], total: 31 })).toBe(`/patients?limit=${PATIENT_PAGE}`);
    expect(nav.selectedPatient).toBeNull();
    await yanit({ data: [H(1), ...sira(2, PATIENT_PAGE, baskasi), H(31)] });
    expect(nav.selectedPatient).toBeNull();
  });

  it("tek hayvanı ilk sayfanın arkasındaysa bulunur ve seçilir; ilk sayfada iki hayvan varsa kalanı istenmez", async () => {
    const u = await kapi();
    await yanit({ data: sira(1, PATIENT_PAGE, baskasi), total: 31 });
    expect(u.queryByLabelText(T("hasta.sozluk.sahip.secKisa"))).toBeTruthy(); // "hiç hayvanınız yok" denmedi
    await yanit({ data: [...sira(1, PATIENT_PAGE, baskasi), H(31)] });
    expect(nav.selectedPatient).toMatchObject({ id: "h31", kendiliginden: "pet_owner" });
    u.unmount();
    await kapi();
    await yanit({ data: sira(1, PATIENT_PAGE), total: 90 });
    expect(mockWaiting).toHaveLength(0);
    expect(nav.selectedPatient).toBeNull();
  });

  it("okunamazsa ilk kurulum karşılaması ve yalnız 'Ekle' kartı ÇIKMAZ; okunan boş listede çıkar", async () => {
    const u = await kapi();
    await yanit(null);
    yok(u.queryByTestId("kapi-karsilama"));
    expect(u.queryByLabelText(T("hasta.sozluk.sahip.secKisa")) !== null).toBe(true);
    u.unmount();
    const y = await kapi();
    await yanit({ data: [], total: 0 });
    expect(y.getByTestId("kapi-karsilama")).toBeTruthy();
    yok(y.queryByLabelText(T("hasta.sozluk.sahip.secKisa")));
  });

  it("SIRA: ekran yanıttan önce sökülürse geç yanıt seçim kurmaz (iki isteğin arasında da)", async () => {
    const u = await kapi();
    u.unmount();
    await yanit({ data: [H(1)], total: 1 });
    const y = await kapi();
    await yanit({ data: [H(1), ...sira(2, PATIENT_PAGE, baskasi)], total: 31 });
    const { setSelectedPatient } = nav;
    expect(setSelectedPatient).toBeDefined();
    y.unmount();
    await yanit({ data: [H(1)] });
    expect(nav.selectedPatient).toBeNull();
  });
});

describe("BG92 — seans bitince kart yukarı çıkar", () => {
  it("KRİTİK: kart yarım saniye dokunuş almaz, 'Durdur' HER AN basılır; süre dolunca kart açılır; seans başlarken / hiç yokken kapanmaz", async () => {
    jest.useFakeTimers();
    // Geniş pencere: telefonda Seans'ın hasta satırında yalnız "Hasta seçin" durur (tasarım s. 144), "Hasta Ekle" açılan listededir.
    jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue({ width: 1280, height: 800, scale: 1, fontScale: 1 });
    const u = render(<Agac />);
    const kart = () => u.getByTestId("hasta-kapisi").props.pointerEvents;
    expect(kart()).toBe("auto");
    u.rerender(<Agac suruyor />);
    expect(kart()).toBe("auto");
    u.rerender(<Agac />);
    expect(kart()).toBe("none");
    fireEvent.press(u.getByTestId("kapi-ekle"));
    expect(mockGit).not.toHaveBeenCalled();
    fireEvent.press(u.getByTestId("durdur"));
    expect(durdur).toHaveBeenCalledTimes(1);
    act(() => { jest.advanceTimersByTime(TAP_GUARD_MS); });
    expect(kart()).toBe("auto");
    fireEvent.press(u.getByTestId("kapi-ekle"));
    expect(mockGit).toHaveBeenCalledWith("patients");
  });
});
