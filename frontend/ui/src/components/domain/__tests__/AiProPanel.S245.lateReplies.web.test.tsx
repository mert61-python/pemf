// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #53 / 57 — GEÇ GELEN VERİ: hazırlığın kimliği (profil + model + hasta) değiştikten sonra dönen HER yanıt atılır. Ana senaryolar
 * `AiProPanel.S245.identity…`da; burada pencere içi istekler (yeniden hesap, konum tazeleme, onay, ret), işaret denetimi, vazgeçme ve sökülme.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
type Secenek = { onHttpError?: (d: number, x?: string) => void };
type Post = (yol: string, govde?: Record<string, unknown>, yedek?: unknown, secenek?: Secenek) => Promise<unknown>;
const OK = { status: "success" };
let mockDurum: Record<string, unknown> = {};
const mockGet = jest.fn(async (_yol: string): Promise<unknown> => mockDurum);
const mockPost = jest.fn<ReturnType<Post>, Parameters<Post>>(async () => OK);
const mockConfirm = jest.fn(async (): Promise<boolean> => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (yol: string) => (yol === "/ai/hazirlik" ? Promise.resolve({ moduller: [{ modul: "petri_yolo", hazir: true }] }) : mockGet(yol)),
  apiPost: (...a: Parameters<Post>) => mockPost(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: () => mockConfirm(),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/services/latchNotice", () => ({ ...jest.requireActual("@/services/latchNotice"), latchNotice: jest.fn(async () => null) }));
let mockVision: Record<string, unknown> | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/components/domain/CabinCameraCard", () => ({ CabinCameraCard: () => null }));
jest.mock("@/components/domain/CabinCalibrationCard", () => ({ CabinCalibrationCard: () => null }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import { AppNavProvider, type SelectedPatient, useAppNav } from "@/context/AppNavContext";
import { platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const BIR: SelectedPatient = { id: "o-1", name: "Örnek-1" };
const IKI: SelectedPatient = { id: "o-2", name: "Örnek-2" };
const BOSTA = { active: false, localized: false, model: "petri" };
const HAZIR = { ...BOSTA, hazirlikActive: true, localized: true, targetsModel: "petri" };
const ONERI = {
  proposalId: "p-1", meta: {}, expiresAt: 0,
  specs: {
    organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0,
    model: "petri", target_label: "Kuyu C6", odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] },
  },
};
let nav: ReturnType<typeof useAppNav>;
function Tasiyici({ goster }: { goster: boolean }) {
  nav = useAppNav();
  return goster ? <AiProPanel patientName={nav.selectedPatient?.name ?? ""} secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" /> : null;
}
const Kabuk = ({ goster = true }: { goster?: boolean }) => (
  <AppNavProvider navigateTo={() => {}} profil="researcher"><Tasiyici goster={goster} /></AppNavProvider>
);
const cagrilar = (yol: string) => mockPost.mock.calls.filter((k) => k[0] === yol);
const DURDUR = "/ai/pro/hazirlik/durdur";
const BASLAT = "/ai/pro/hazirlik/baslat";
const bekle = async (ms = 3000) => {
  for (let t = 0; t < ms; t += 1000) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};
const sec = (h: SelectedPatient | null) => act(async () => { nav.setSelectedPatient(h); });
const bas = (id: string) => act(async () => { fireEvent.press(screen.getByTestId(id)); });
const baslat = () => act(async () => { fireEvent.press(screen.getByLabelText("AI Pro otonom deneyi başlat")); });
const hazirlikta = () => screen.queryByTestId("ai-pro-hazirlik-durdur") !== null;
const pencere = () => screen.queryByTestId("ai-onay-onayla") !== null;
const ekran = () => JSON.stringify(screen.toJSON());
/** `yol`a giden istekler testin elinde bekler (sırayla). Ötekiler hemen yanıtlanır; öneri ONERI döner. */
function askida(yol: string) {
  const bekleyen: { coz: (v: unknown) => void; hata?: Secenek["onHttpError"] }[] = [];
  mockPost.mockImplementation((y, _g, _y, s) =>
    y === yol ? new Promise((coz) => { bekleyen.push({ coz, hata: s?.onHttpError }); }) : Promise.resolve(y === "/ai/pro/propose" ? ONERI : OK));
  return {
    yanitla: (v: unknown, sira = 0) => act(async () => { bekleyen[sira].coz(v); await Promise.resolve(); }),
    reddet: (durum: number, detay: string, sira = 0) => act(async () => { bekleyen[sira].hata?.(durum, detay); bekleyen[sira].coz(null); await Promise.resolve(); }),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...BOSTA };
  mockVision = undefined;
  mockGet.mockReset().mockImplementation(async () => mockDurum);
  mockPost.mockReset().mockImplementation(async (y) => (y === "/ai/pro/propose" ? ONERI : OK));
  mockConfirm.mockReset().mockResolvedValue(true);
  (platformAlert as jest.Mock).mockClear();
});
afterEach(() => jest.useRealTimers());

async function petri(hasta: SelectedPatient | null = BIR) {
  const u = render(<Kabuk />);
  await act(async () => {});
  await sec(hasta);
  await act(async () => { fireEvent.press(screen.getByLabelText(/^Petri Kuyu/)); });
  return u;
}
async function onayda() {
  const u = await petri();
  await baslat();
  mockDurum = { ...HAZIR };
  await bekle(6000);
  expect(pencere()).toBe(true); // ön-doğrulama
  mockDurum = { ...BOSTA };
  mockPost.mockClear();
  return u;
}

describe("onay penceresindeki istekler", () => {
  it.each([
    ["öneri", (i: ReturnType<typeof askida>) => i.yanitla({ ...ONERI, proposalId: "p-2" })],
    ["ret", (i: ReturnType<typeof askida>) => i.reddet(409, "ESKİ NEDEN")],
  ])("KRİTİK: yeniden hesap yoldayken örnek düşer → dönen %s pencereyi yeniden açmaz", async (_ad, don) => {
    await onayda();
    const istek = askida("/ai/pro/propose");
    fireEvent.press(screen.getByTestId("ai-onay-ayrintilar-ac"));
    fireEvent.changeText(screen.getByTestId("odak-doz-girdi"), "0,8");
    await bas("odak-yeniden-hesapla");
    expect(cagrilar("/ai/pro/propose")[0][1]).toMatchObject({ patient_id: "o-1", client_mode: "researcher", doz_mT: 0.8 });
    await sec(null);
    expect(pencere()).toBe(false);
    await don(istek);
    expect(pencere()).toBe(false);
    expect(ekran()).not.toContain("ESKİ NEDEN");
  });

  it("KRİTİK: konum tazelenirken örnek değişir → yoklama biter, önizleme bırakılır, eski örnek için öneri istenmez", async () => {
    await onayda();
    fireEvent.press(screen.getByTestId("ai-onay-ayrintilar-ac"));
    await bas("odak-konum-tazele");
    expect(cagrilar(BASLAT)[0][1]).toMatchObject({ patient_id: "o-1", model: "petri" });
    await sec(IKI);
    mockDurum = { ...HAZIR };
    await bekle(6000);
    expect(cagrilar(DURDUR)).toHaveLength(1);
    expect(cagrilar("/ai/pro/propose")).toHaveLength(0);
    expect(pencere()).toBe(false);
  });

  it("KRİTİK SIRA: konum tazelenirken örnek değişir ve yeni örneğin hazırlığı başlar → eski akış onu DURDURMAZ", async () => {
    await onayda();
    fireEvent.press(screen.getByTestId("ai-onay-ayrintilar-ac"));
    await bas("odak-konum-tazele");
    await sec(IKI);
    await baslat();
    await bekle(6000);
    expect(hazirlikta()).toBe(true);
    expect(cagrilar(DURDUR)).toHaveLength(0);
  });

  it("KRİTİK: ret yoldayken örnek değişir → «öneri reddedildi» yeni örneğin ekranına yazılmaz; gerekçe yazılamadıysa uyarı yine çıkar", async () => {
    await onayda();
    const istek = askida("/ai/pro/reject");
    fireEvent.press(screen.getByLabelText("Öneriyi reddet"));
    fireEvent.changeText(screen.getByLabelText("Red gerekçesi"), "doz yüksek");
    await act(async () => { fireEvent.press(screen.getByLabelText("Reddi onayla")); });
    await sec(IKI);
    await istek.yanitla({ status: "success", gerekceKaydedildi: false });
    expect(screen.queryByTestId("aipro-oneri-reddedildi")).toBeNull();
    expect(platformAlert).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK: başlatma yoldayken örnek düşer ve seans BAŞLAR → Durdur görünür; bitince kartı ve görüntüsü kalmaz", async () => {
    await onayda();
    const istek = askida("/ai/pro/start");
    await bas("ai-onay-onayla");
    await sec(IKI);
    mockVision = { imageBase64: "QUJD", detected: true, target: { x: 1, y: 2, z: 3 } };
    mockDurum = { ...BOSTA, active: true, ownerClientId: "web-id" };
    await istek.yanitla({ ...OK, ownerClientId: "web-id" });
    expect(screen.getByLabelText("AI Pro otonom deneyi durdur")).toBeTruthy();
    await bekle();
    mockDurum = { ...BOSTA };
    await bekle();
    expect(screen.queryByTestId("ai-pro-son-seans")).toBeNull();
    expect(ekran()).not.toContain("QUJD");
  });

  it("başlatma yoldayken örnek düşer ve sunucu REDDEDER → eski ret yeni örneğin sonraki penceresine taşınmaz", async () => {
    await onayda();
    const istek = askida("/ai/pro/start");
    await bas("ai-onay-onayla");
    await sec(IKI);
    await istek.reddet(409, "ESKİ BAŞLATMA REDDİ");
    expect(screen.queryByLabelText("AI Pro otonom deneyi durdur")).toBeNull();
    await baslat();
    mockDurum = { ...HAZIR };
    await bekle(6000);
    expect(pencere()).toBe(true);
    expect(ekran()).not.toContain("ESKİ BAŞLATMA REDDİ");
  });
});

describe("hazırlığa girerken", () => {
  it("KRİTİK SIRA: eski örneğin başlatma yanıtı yeni örneğin başlatmasından SONRA gelir → yeni önizleme durdurulmaz", async () => {
    await petri();
    const istek = askida(BASLAT);
    await baslat();
    await sec(IKI);
    await bekle(1000); // düğmenin çift basış koruması
    await baslat();
    await istek.yanitla(OK, 1);
    expect(hazirlikta()).toBe(true);
    await istek.yanitla(OK, 0);
    expect(hazirlikta()).toBe(true);
    expect(cagrilar(DURDUR)).toHaveLength(0);
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
  });

  it("KARŞIT (AP-B1): başlatma yanıtı panel söküldükten sonra gelirse önizleme durdurulmaz; dönüşte sürer", async () => {
    const u = await petri();
    const istek = askida(BASLAT);
    await baslat();
    await act(async () => { u.rerender(<Kabuk goster={false} />); });
    await istek.yanitla(OK);
    expect(cagrilar(DURDUR)).toHaveLength(0);
    mockDurum = { ...BOSTA, hazirlikActive: true };
    await act(async () => { u.rerender(<Kabuk />); });
    await bekle();
    expect(hazirlikta()).toBe(true);
  });

  it("KRİTİK: «örneksiz başlat» sorusu açıkken örnek seçilir → soruya verilen onay yeni örneğin hazırlığını başlatmaz", async () => {
    await petri(null);
    let coz: (v: boolean) => void = () => undefined;
    mockConfirm.mockImplementationOnce(() => new Promise((r) => { coz = r; }));
    await baslat();
    await sec(BIR);
    await act(async () => { coz(true); await Promise.resolve(); });
    expect(cagrilar(BASLAT)).toHaveLength(0);
  });

  it("sunucu istenen hedefi modelde bulamazsa: aradığı hedef ve açıklaması gösterilir (SOZLESME hedef_uymuyor)", async () => {
    mockPost.mockImplementation(async (y) => (y === BASLAT ? { ...OK, neden: "hedef_uymuyor", organId: 11, uyari: "Seçilen kuyu bu modelde yok." } : OK));
    await petri();
    await baslat();
    expect(screen.getByText("Seçilen kuyu bu modelde yok.")).toBeTruthy();
    mockDurum = { ...HAZIR };
    await bekle();
    expect(cagrilar("/ai/pro/propose")[0][1]).toMatchObject({ organ_id: 11 });
  });
});

it("ilk başlatma yoldayken örnek değişir → açılan önizleme bırakılır ve nedeni yazılır (2.4.5 İNC A-2)", async () => {
  await petri();
  const istek = askida(BASLAT);
  await baslat();
  await sec(IKI);
  expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull(); // hazırlık daha başlamadı
  await istek.yanitla(OK);
  expect(cagrilar(DURDUR)).toHaveLength(1);
  expect(screen.queryAllByText(/^Örnek değiştiği için/)).toHaveLength(1);
});

describe("hazırlık sürerken", () => {
  async function hazirlik() {
    await petri();
    await baslat();
    mockDurum = { ...BOSTA, hazirlikActive: true };
    await bekle();
    expect(hazirlikta()).toBe(true);
    mockPost.mockClear();
  }

  it("KRİTİK: öneri yoldayken hazırlık durdurulur → sonradan gelen öneri pencere açmaz", async () => {
    await hazirlik();
    const istek = askida("/ai/pro/propose");
    mockDurum = { ...HAZIR };
    await bekle();
    expect(cagrilar("/ai/pro/propose")).toHaveLength(1);
    await bas("ai-pro-hazirlik-durdur");
    await istek.yanitla(ONERI);
    expect(pencere()).toBe(false);
    expect(hazirlikta()).toBe(false);
  });

  it("KRİTİK SIRA: «konumlandı» ile örnek değişimi AYNI çizimde gelirse öneri istenmez", async () => {
    await hazirlik();
    let coz: (v: unknown) => void = () => undefined;
    mockGet.mockImplementationOnce(() => new Promise((r) => { coz = r; }));
    await bekle();
    await act(async () => { coz({ ...HAZIR }); await Promise.resolve(); await Promise.resolve(); nav.setSelectedPatient(IKI); });
    expect(hazirlikta()).toBe(false);
    expect(cagrilar("/ai/pro/propose")).toHaveLength(0);
  });

  it("KRİTİK: işaret denetimi sürerken örnek değişir → hazırlık yeni örnek için kendiliğinden başlamaz", async () => {
    await hazirlik();
    mockDurum = { ...BOSTA, hazirlikActive: true, method: "sabit_duzlem", kapiEylem: "Kamera oynamış", kapiEylemKodu: "kamera_oynamis" };
    await bekle();
    const istek = askida("/ai/pro/kalibrasyon/isaret");
    await bas("aipro-isaret-denetle");
    await sec(IKI);
    await istek.yanitla({ isaret: { gecerli: true, yazildi: true } });
    expect(cagrilar(BASLAT)).toHaveLength(0);
    expect(hazirlikta()).toBe(false);
    expect(screen.queryByTestId("aipro-isaret-sonucu")).toBeNull();
  });

  /** Önizlemeyi bırakma istekleri yolda kalır (örnek değişince paneldeki de gider), hepsi birlikte döner; öteki istekler `yanit` ile döner. */
  function birakmaAskida(yanit: (yol: string) => unknown) {
    const bekleyen: ((v: unknown) => void)[] = [];
    mockPost.mockImplementation((y) => (y === DURDUR ? new Promise((r) => { bekleyen.push(r); }) : Promise.resolve(yanit(y))));
    return () => act(async () => { bekleyen.forEach((coz) => coz(OK)); for (let i = 0; i < 4; i += 1) await Promise.resolve(); });
  }

  it("KRİTİK SIRA: öneri geldi, önizleme bırakılırken örnek değişti → pencere eski örneğin önerisiyle açılmaz", async () => {
    await hazirlik();
    const birakildi = birakmaAskida((y) => (y === "/ai/pro/propose" ? ONERI : OK));
    mockDurum = { ...HAZIR };
    await bekle();
    expect(cagrilar(DURDUR)).toHaveLength(1); // ön-doğrulama: öneri geldi, bırakma bekleniyor
    await sec(IKI);
    await birakildi();
    expect(pencere()).toBe(false);
    expect(hazirlikta()).toBe(false);
  });

  it("KRİTİK SIRA: işaret denetimi kameranın bırakılmasını beklerken örnek değişti → hazırlık yeni örnek için başlamaz", async () => {
    await hazirlik();
    mockDurum = { ...BOSTA, hazirlikActive: true, method: "sabit_duzlem", kapiEylem: "Kamera oynamış", kapiEylemKodu: "kamera_oynamis" };
    await bekle();
    mockPost.mockClear();
    const birakildi = birakmaAskida((y) => (y === "/ai/pro/kalibrasyon/isaret" ? { isaret: { gecerli: true, yazildi: true } } : OK));
    await bas("aipro-isaret-denetle");
    await sec(IKI);
    await birakildi();
    expect(cagrilar(BASLAT)).toHaveLength(0);
    expect(hazirlikta()).toBe(false);
    expect(screen.queryByTestId("aipro-isaret-sonucu")).toBeNull();
  });
});

/** İNC A-1 — sunucuda tek hazırlık vardır; bu pencere yalnız KENDİ hazırlığını durdurur, kendi hazırlığı durursa bunu öğrenir. */
describe("öteki ekranlar", () => {
  const suren = (patient_id?: string, ek: Record<string, unknown> = {}) => ({
    ...BOSTA, hazirlikActive: true, ...(patient_id === undefined ? {} : { hazirlikKimligi: { patient_id, client_mode: "researcher" } }), ...ek,
  });
  /** Birinci örneğin hazırlığı sürerken ekrandan çıkılır, ikinci örnek seçilir; `ilk` = dönüşteki ilk durum okuması. */
  async function ornekDegisipDonus(ilk: Record<string, unknown>) {
    const u = await petri();
    await baslat();
    mockDurum = suren("o-1");
    await bekle();
    await act(async () => { u.rerender(<Kabuk goster={false} />); });
    await sec(IKI);
    mockDurum = ilk;
    await act(async () => { u.rerender(<Kabuk />); });
    await act(async () => {});
  }

  it.each([
    ["kendi eski hazırlığı", suren("o-1"), 1],
    ["kimlik söylemeyen sunucu", suren(), 1],
    ["başka örneğin hazırlığı", suren("o-9"), 0],
    ["aynı örneğin başka hedefle hazırlığı", suren("o-1", { model: "fantom" }), 0],
  ])("KRİTİK: dönüşte süren %s → durdurma isteği", async (_ad, durum, adet) => {
    await ornekDegisipDonus(durum);
    await bekle(6000);
    expect(cagrilar(DURDUR)).toHaveLength(adet);
    expect(screen.queryAllByTestId("aipro-hazirlik-notu")).toHaveLength(adet);
    expect(hazirlikta()).toBe(false);
  });

  it.each([
    ["başka örnekle", suren("o-9")],
    ["aynı örnekle", suren("o-1")],
    ["kimliksiz", suren()],
  ])("KRİTİK SIRA: eski hazırlık çoktan bitti, sonra başka pencere %s başlattı → durdurulmaz", async (_ad, durum) => {
    await ornekDegisipDonus({ ...BOSTA });
    await bekle();
    mockDurum = durum;
    await bekle(6000);
    expect(cagrilar(DURDUR)).toHaveLength(0);
  });

  it("KRİTİK SIRA: başlatma yanıtı yoldayken okunan durum yeni hazırlığı gösterir → kendi hazırlığı durdurulmaz", async () => {
    await ornekDegisipDonus({ ...BOSTA });
    const istek = askida(BASLAT);
    await baslat();
    mockDurum = suren();
    await bekle();
    await istek.yanitla(OK);
    await bekle();
    expect(cagrilar(DURDUR)).toHaveLength(0);
    expect(hazirlikta()).toBe(true);
  });

  async function suruyor() {
    await petri();
    await baslat();
    mockDurum = suren("o-1", { model: "petri" });
    await bekle();
    expect(hazirlikta()).toBe(true); // KARŞIT: kendi hazırlığı sürer
    mockPost.mockClear();
  }
  it.each([
    ["durdurdu", { ...BOSTA, hazirlikActive: false }, 1],
    ["başka örnekle yeniden başlattı", suren("o-9"), 1],
    ["başka hedefle yeniden başlattı", suren("o-1", { model: "fantom" }), 1],
    ["seans başlattı", { ...BOSTA, active: true, hazirlikActive: false, ownerClientId: "baska" }, 0],
  ])("KRİTİK: başka ekran bu hazırlığı %s → ekran hemen öğrenir, yanlış neden yazmaz, başkasınınkine dokunmaz", async (_ad, durum, not) => {
    await suruyor();
    mockDurum = durum;
    await bekle();
    expect(hazirlikta()).toBe(false);
    expect(screen.queryAllByText(/^Hazırlık durdu: başka bir ekran/)).toHaveLength(not);
    await bekle(130_000);
    expect(platformAlert).not.toHaveBeenCalled();
    expect(cagrilar(DURDUR)).toHaveLength(0);
  });

  it("KARŞIT: hazırlığı bitiren bir seanssa ekranda seans görünür, «hazırlık durdu» seans sürerken de bitince de yazmaz", async () => {
    await suruyor();
    mockDurum = { ...BOSTA, active: true, hazirlikActive: false };
    await bekle();
    expect(hazirlikta()).toBe(false);
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
    mockDurum = { ...BOSTA };
    await bekle(6000);
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
    await bas("aipro-ayarlara-don"); // «Son seans» kartı notu göstermez; ayarlara dönülünce de çıkmamalı
    expect(screen.getByTestId("ai-pro-ayarlar")).toBeTruthy();
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
  });
  it("KARŞIT: hazırlığın sürüp sürmediğini söylemeyen eski sunucuda hazırlık sürer", async () => {
    await suruyor();
    mockDurum = { ...BOSTA };
    await bekle(6000);
    expect(hazirlikta()).toBe(true);
  });

  it("KARŞIT: öneri alınırken önizlemenin bırakılması «başka ekran durdurdu» sayılmaz", async () => {
    await suruyor();
    const istek = askida("/ai/pro/propose");
    mockDurum = { ...HAZIR };
    await bekle();
    mockDurum = { ...BOSTA, hazirlikActive: false };
    await bekle();
    expect(hazirlikta()).toBe(true);
    await istek.yanitla(ONERI);
    expect(pencere()).toBe(true);
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
  });

  it("KARŞIT: sunucu önizlemeyi kendi süre sınırında bitirir → neden bulunamayan konumdur", async () => {
    await suruyor();
    await bekle(113_000);
    mockDurum = { ...BOSTA, hazirlikActive: false };
    await bekle(6000);
    expect(platformAlert).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
  });

  it("KARŞIT: önizleme hatayla bittiyse neden o hatadır", async () => {
    await suruyor();
    mockDurum = { ...BOSTA, hazirlikActive: false, hazirlikHata: "Kamera açılamadı" };
    await bekle();
    expect(platformAlert).toHaveBeenCalledWith(expect.any(String), "Kamera açılamadı");
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
  });

  it("KRİTİK: konum tazelenirken başka ekran kendi hazırlığını başlatır → onunki durdurulmaz, konumu bizim öneriye girmez", async () => {
    await onayda();
    fireEvent.press(screen.getByTestId("ai-onay-ayrintilar-ac"));
    await bas("odak-konum-tazele");
    mockDurum = { ...suren("o-9"), localized: true };
    await bekle(6000);
    expect(cagrilar(DURDUR)).toHaveLength(0);
    expect(cagrilar("/ai/pro/propose")).toHaveLength(0);
    expect(pencere()).toBe(true);
    expect(ekran()).toContain("Konum tazelenemedi");
  });
});

it.each([
  ["vazgeçilir", () => bas("ai-pro-hazirlik-durdur"), 0],
  ["örnek değişir", () => sec(IKI), 1],
])("İNC A-2: yeniden konumlama yoldayken %s → «örnek değişti» notu yalnız örnek değişince yazılır", async (_ad, eylem, adet) => {
  await petri();
  await baslat();
  mockDurum = { ...BOSTA, hazirlikActive: true, kapiUyari: "UYARI" };
  await bekle(6000);
  const istek = askida(BASLAT);
  await bas("aipro-kapi-tekrar-dene");
  await eylem();
  await istek.yanitla(OK);
  expect(hazirlikta()).toBe(false);
  expect(screen.queryAllByText(/^Örnek değiştiği için/)).toHaveLength(adet);
  expect(cagrilar(DURDUR)).toHaveLength(2); // vazgeçiş / değişim + sonradan açılan önizleme
});
