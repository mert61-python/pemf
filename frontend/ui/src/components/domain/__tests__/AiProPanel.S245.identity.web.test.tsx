// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #11 / 53 / 57 / 34 — HAZIRLIĞIN KİMLİĞİ: profil + hasta + model.
 * ÖNCE: petri kuyusu (11) fantoma taşınıyor («Hedef 17 'Fantom Tümör' için desteklenmiyor»); veterinerde Pamuk için başlayan hazırlık profil
 * değişince sürüyor ve «Hasta: seçilmedi» diye onaya çıkıyor; önceki hastanın son görüntüsü ve hedefleri yeni hastanın ekranında duruyordu.
 * SÖZLEŞME: hedef, ölçüm, görüntü, öneri ve süren hazırlık yalnız bu kimliğindir. Kimlik değişince hazırlık durur (web'de sunucuya söylenir),
 * hepsi silinir; eski kimliğin uçuştaki yanıtı yeni ekrana yazamaz (GEÇ GELEN VERİ). SÜREN SEANS kesilmez, bitince izi silinir.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
type Post = (yol: string, govde?: Record<string, unknown>, yedek?: unknown, secenek?: { onHttpError?: (d: number, x?: string) => void }) => Promise<unknown>;
const OK = { status: "success" };
let mockDurum: Record<string, unknown> = {};
const mockGet = jest.fn(async (_yol: string): Promise<unknown> => mockDurum);
const mockPost = jest.fn<ReturnType<Post>, Parameters<Post>>(async () => OK);
jest.mock("@/services/apiClient", () => ({
  apiGet: (yol: string) => (yol === "/ai/hazirlik" ? Promise.resolve({ moduller: [{ modul: "petri_yolo", hazir: true }] }) : mockGet(yol)),
  apiPost: (...a: Parameters<Post>) => mockPost(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
let mockVision: Record<string, unknown> | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com" }),
}));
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

const PAMUK: SelectedPatient = { id: "h-pamuk", name: "Pamuk" };
const MIA: SelectedPatient = { id: "h-mia", name: "Mia" };
const C6 = { id: 11, label: "Kuyu C6", etiketGosterim: "Kuyu C6", pxn: [0.6, 0.5], reliability: 0.9 };
const BOSTA = { active: false, localized: false };
const ONERI = { proposalId: "p1", specs: { model: "kedi", organ_id: 0, duration_minutes: 20 }, meta: {} };

let nav: ReturnType<typeof useAppNav>;
function Tasiyici({ profil }: { profil: "veterinarian" | "researcher" }) {
  nav = useAppNav();
  return (
    <AiProPanel
      patientName={nav.selectedPatient?.name ?? ""}
      secilebilirModeller={profil === "researcher" ? ["fantom", "petri"] : ["kedi"]}
      kullaniciKipi={profil}
    />
  );
}
/** Uygulamadaki gibi: bellek sağlayıcısı kalır; profil değişince ekran SÖKÜLÜP yeniden kurulur (PemfApp anahtarı), hasta YERİNDE değişir. */
function Kabuk({ profil = "veterinarian", goster = true }: { profil?: "veterinarian" | "researcher"; goster?: boolean }) {
  return <AppNavProvider navigateTo={() => {}} profil={profil}>{goster ? <Tasiyici key={profil} profil={profil} /> : <BaskaEkran />}</AppNavProvider>;
}
function BaskaEkran() { nav = useAppNav(); return null; }
const cagrilar = (yol: string) => mockPost.mock.calls.filter((k) => k[0] === yol);
const govde = (yol: string) => cagrilar(yol).pop()?.[1];
const bekle = async (ms = 3000) => {
  for (let t = 0; t < ms; t += 1000) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};
const sec = (h: SelectedPatient | null) => act(async () => { nav.setSelectedPatient(h); });
const baslat = () => act(async () => { fireEvent.press(screen.getByLabelText(/^AI Pro otonom (seansı|deneyi) başlat$/)); });
const hazirlikta = () => screen.queryByTestId("ai-pro-hazirlik-durdur") !== null;
const onayPenceresi = () => screen.queryByTestId("ai-onay-onayla") !== null;
const goruntu = () => JSON.stringify(screen.toJSON()).includes("data:image/jpeg;base64,");
/** Yanıtı testin elinde kalan istek (geç gelen yanıt). */
function askida(yol: string) {
  let coz: (v: unknown) => void = () => undefined;
  let hata: ((d: number, x?: string) => void) | undefined;
  mockPost.mockImplementation((y, _g, _y, s) => {
    if (y !== yol) return Promise.resolve(OK);
    hata = s?.onHttpError;
    return new Promise((r) => { coz = r; });
  });
  return {
    yanitla: (v: unknown) => act(async () => { coz(v); await Promise.resolve(); }),
    reddet: (durum: number, detay: string) => act(async () => { hata?.(durum, detay); coz(null); await Promise.resolve(); }),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...BOSTA };
  mockVision = undefined;
  mockGet.mockReset().mockImplementation(async () => mockDurum);
  mockPost.mockReset().mockImplementation(async () => OK);
  (platformAlert as jest.Mock).mockClear();
});
afterEach(() => jest.useRealTimers());

async function vet(hasta: SelectedPatient | null = PAMUK) {
  const u = render(<Kabuk />);
  await act(async () => {});
  await sec(hasta);
  return u;
}
async function vetHazirlik() {
  const u = await vet();
  await baslat();
  mockDurum = { ...BOSTA, hazirlikActive: true, model: "kedi" };
  await bekle();
  expect(hazirlikta()).toBe(true); // ön-doğrulama
  return u;
}

describe("#11 — model değişince hedef taşınmaz", () => {
  async function petriKuyusuSecili() {
    render(<Kabuk profil="researcher" />);
    await act(async () => {});
    await sec({ id: "o-1", name: "Örnek-1" });
    await act(async () => { fireEvent.press(screen.getByLabelText(/^Petri Kuyu/)); });
    await baslat();
    mockDurum = { ...BOSTA, hazirlikActive: true, model: "petri", targetsModel: "petri", targets: [C6] };
    await bekle();
    await act(async () => { fireEvent.press(screen.getByTestId("hedef-satir-11")); });
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    mockDurum = { ...BOSTA, model: "petri", targetsModel: "petri", targets: [C6] };
    await bekle();
  }

  it("KRİTİK: petride kuyu 11 seçiliyken fantoma geçilir → hazırlık hedefsiz (0) başlar", async () => {
    await petriKuyusuSecili();
    await act(async () => { fireEvent.press(screen.getByLabelText(/^Fantom Tümör/)); });
    expect(screen.queryByTestId("hedef-satir-11")).toBeNull();
    await baslat();
    expect(govde("/ai/pro/hazirlik/baslat")).toMatchObject({ organ_id: 0, model: "fantom" });
  });

  it("KARŞIT (AP-B5): aynı modelin kartına yeniden basmak seçilen kuyuyu silmez", async () => {
    await petriKuyusuSecili();
    await act(async () => { fireEvent.press(screen.getByLabelText(/^Petri Kuyu/)); });
    await baslat();
    expect(govde("/ai/pro/hazirlik/baslat")).toMatchObject({ organ_id: 11, model: "petri" });
  });

  it("KRİTİK GEÇ GELEN VERİ: eski modelin reddedilen hedef isteği sonradan dönerse yeni modele eski kuyuyu geri yazmaz, uyarı da çıkarmaz", async () => {
    await petriKuyusuSecili();
    const istek = askida("/ai/pro/organ");
    await act(async () => { fireEvent.press(screen.getByTestId("hedef-satir-11")); });
    await act(async () => { fireEvent.press(screen.getByLabelText(/^Fantom Tümör/)); });
    await istek.reddet(422, "Hedef desteklenmiyor");
    await baslat();
    expect(govde("/ai/pro/hazirlik/baslat")).toMatchObject({ organ_id: 0, model: "fantom" });
    expect(platformAlert).not.toHaveBeenCalled();
  });
});

describe("#53 / 57 — hasta ya da profil değişince hazırlık durur", () => {
  it("hazırlık ve öneri isteği aynı kimliği taşır (hasta, profil)", async () => {
    await vetHazirlik();
    const kimlik = { patient_id: "h-pamuk", patient_name: "Pamuk", client_mode: "veterinarian" };
    expect(govde("/ai/pro/hazirlik/baslat")).toMatchObject({ ...kimlik, model: "kedi" });
    mockDurum = { ...mockDurum, localized: true };
    await bekle();
    expect(govde("/ai/pro/propose")).toMatchObject(kimlik);
  });

  it("KRİTİK: hazırlık sürerken hasta değişir → hazırlık durur, sunucuya söylenir, nedeni yazar; yeni hastaya öneri istenmez", async () => {
    await vetHazirlik();
    await act(async () => { fireEvent.press(screen.getByText("Ayarları değiştir")); });
    await act(async () => { fireEvent.press(screen.getByLabelText("Hedef organ: Mide")); });
    await sec(MIA);
    expect(hazirlikta()).toBe(false);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(1);
    expect(screen.getByTestId("aipro-hazirlik-notu")).toBeTruthy();
    mockDurum = { ...BOSTA, model: "kedi", localized: true, organId: 1 };
    await bekle();
    expect(cagrilar("/ai/pro/propose")).toHaveLength(0);
    await baslat();
    expect(govde("/ai/pro/hazirlik/baslat")).toMatchObject({ patient_id: "h-mia", organ_id: 0 });
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull();
  });

  it("KARŞIT: hastanın kaydı düzenlenince (kimlik aynı, ad yeni) hazırlık sürer", async () => {
    await vetHazirlik();
    await sec({ ...PAMUK, name: "Pamuk B." });
    expect(hazirlikta()).toBe(true);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
  });

  it("KRİTİK (B12): veterinerde başlayan hazırlık Araştırma'da sürmez, onaya çıkmaz; kamera bırakılır", async () => {
    const u = await vetHazirlik();
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    await bekle();
    expect(hazirlikta()).toBe(false);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(1);
    expect(screen.queryByTestId("aipro-hazirlik-notu")).toBeNull(); // profili kullanıcı değiştirdi; ekran zaten yeni
    mockDurum = { ...mockDurum, localized: true };
    await bekle(6000);
    expect(cagrilar("/ai/pro/propose")).toHaveLength(0);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(1); // bir kez: başka pencerenin hazırlığıyla kavga etmez
  });

  it("KRİTİK: başka ekranda hasta değişip dönülür → eski hazırlık durdurulur, nedeni yazar; hedef organ taşınmaz", async () => {
    const u = await vetHazirlik();
    await act(async () => { u.rerender(<Kabuk goster={false} />); });
    await sec(MIA);
    await act(async () => { u.rerender(<Kabuk />); });
    await bekle();
    expect(hazirlikta()).toBe(false);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(1);
    expect(screen.getByTestId("aipro-hazirlik-notu")).toBeTruthy();
  });

  it("SIRA: ilk durum okuması eski hazırlığı henüz görmezse sonraki okumada durdurulur", async () => {
    const u = await vetHazirlik();
    mockDurum = { ...BOSTA };
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    await act(async () => {});
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
    mockDurum = { ...BOSTA, hazirlikActive: true, model: "kedi" };
    await bekle();
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(1);
    expect(hazirlikta()).toBe(false);
  });

  it("KARŞIT: aynı hasta ve profille ekrandan çıkıp dönünce hazırlık sürer (AP-B1)", async () => {
    const u = await vetHazirlik();
    await act(async () => { u.rerender(<Kabuk goster={false} />); });
    await act(async () => { u.rerender(<Kabuk />); });
    await bekle();
    expect(hazirlikta()).toBe(true);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
  });

  it.each([
    ["başka hastanın", { patient_id: "h-pamuk", client_mode: "veterinarian" }, false],
    ["başka profilin", { patient_id: "h-mia", client_mode: "researcher" }, false],
    ["hastasız başlayan", { patient_id: "", client_mode: "veterinarian" }, false],
    ["aynı hastanın", { patient_id: "h-mia", client_mode: "veterinarian" }, true],
    ["kimliğini söylemeyen (null: uzaktan okuma)", null, true],
    ["kimliğini söylemeyen (eski sunucu)", undefined, true],
  ])("bu pencerede kaydı olmayan, %s sunucu hazırlığı → sürdürülür mü", async (_ad, hazirlikKimligi, surer) => {
    mockDurum = { ...BOSTA, hazirlikActive: true, model: "kedi", hazirlikKimligi };
    const u = render(<Kabuk goster={false} />); // hasta başka ekranda seçilir, panel sonra açılır
    await sec(MIA);
    await act(async () => { u.rerender(<Kabuk />); });
    await bekle();
    expect(hazirlikta()).toBe(surer);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0); // başka pencerenin olabilir: durdurulmaz
  });

  it("bu profilde seçilemeyen modelin sunucu hazırlığı (başka pencere) benimsenmez", async () => {
    mockDurum = { ...BOSTA, hazirlikActive: true, model: "kedi", localized: true };
    render(<Kabuk profil="researcher" />);
    await bekle(6000);
    expect(hazirlikta()).toBe(false);
    expect(cagrilar("/ai/pro/propose")).toHaveLength(0);
  });
});

describe("#3 — durdurma isteği hangi hazırlıktan vazgeçildiğini söyler (sunucu başkasınınkini durdurmaz)", () => {
  const DURDUR = "/ai/pro/hazirlik/durdur";
  const PAMUKUN = { patient_id: "h-pamuk", patient_name: "Pamuk", client_mode: "veterinarian", model: "kedi" };

  it("KRİTİK: «Vazgeç» bu ekranın başlattığı hazırlığın kimliğiyle gider", async () => {
    await vetHazirlik();
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN]);
  });

  it("KRİTİK: hasta değişince ESKİ hastanın hazırlığı durdurulur, yeninin kimliği gönderilmez", async () => {
    await vetHazirlik();
    await sec(MIA);
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN]);
  });

  it("KRİTİK GEÇ GELEN VERİ: başlatma yanıtı hasta değiştikten sonra gelir → bırakılan önizleme eski hastanınki", async () => {
    await vet();
    const istek = askida("/ai/pro/hazirlik/baslat");
    await baslat();
    await sec(MIA);
    await istek.yanitla(OK);
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN]);
  });

  it("KRİTİK GEÇ GELEN VERİ: yeni hastanın süren önizlemesi benimsendikten sonra gelen eski başlatma yanıtı onu değil eski hastanınkini bırakır", async () => {
    mockGet.mockImplementation(async () => null); // ilk durum okuması geç gelir
    await vet();
    const istek = askida("/ai/pro/hazirlik/baslat");
    await baslat();
    await sec(MIA);
    mockGet.mockImplementation(async () => ({ ...BOSTA, hazirlikActive: true, model: "kedi", hazirlikKimligi: { patient_id: "h-mia", client_mode: "veterinarian" } }));
    await bekle();
    expect(hazirlikta()).toBe(true); // ön-doğrulama: Mia'nınki benimsendi
    await istek.yanitla(OK);
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN]);
  });

  it("öneri gelince ve süre dolunca bırakılan önizleme de kendi kimliğiyle gider", async () => {
    await vetHazirlik();
    await bekle(121_000);
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN]);
    mockPost.mockImplementation(async (y) => (y === "/ai/pro/propose" ? ONERI : OK));
    await baslat();
    mockDurum = { ...mockDurum, localized: true };
    await bekle();
    expect(cagrilar("/ai/pro/propose")).toHaveLength(1);
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN, PAMUKUN]);
  });

  it("KRİTİK: ekran yeniden açılınca sürdürülen hazırlıktan vazgeçilirse kimlik yine gider", async () => {
    const u = await vetHazirlik();
    await act(async () => { u.rerender(<Kabuk goster={false} />); });
    await act(async () => { u.rerender(<Kabuk />); });
    await bekle();
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([PAMUKUN]);
  });

  it.each([
    [undefined, { client_mode: "veterinarian", model: "kedi" }],
    [{ patient_id: "h-pamuk", client_mode: "veterinarian" }, { client_mode: "veterinarian", model: "kedi", patient_id: "h-pamuk", patient_name: "" }],
  ])("profil değişince önceki profilin hazırlığı kendi kimliğiyle durdurulur (sunucunun söylediği: %j)", async (hazirlikKimligi, beklenen) => {
    const u = await vetHazirlik();
    mockDurum = { ...mockDurum, hazirlikKimligi };
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    await bekle();
    expect(cagrilar(DURDUR).map((c) => c[1])).toEqual([beklenen]);
  });
});

describe("GEÇ GELEN VERİ — eski kimliğin uçuştaki yanıtı yeni ekrana yazamaz", () => {
  it("KRİTİK: öneri yanıtı hasta değiştikten sonra gelirse onay penceresi AÇILMAZ, yeni hastanın önizlemesi durdurulmaz", async () => {
    await vetHazirlik();
    const istek = askida("/ai/pro/propose");
    mockDurum = { ...mockDurum, localized: true };
    await bekle();
    expect(cagrilar("/ai/pro/propose")).toHaveLength(1);
    await sec(MIA);
    mockDurum = { ...BOSTA };
    await baslat();
    const once = cagrilar("/ai/pro/hazirlik/durdur").length;
    await istek.yanitla(ONERI);
    expect(onayPenceresi()).toBe(false);
    expect(hazirlikta()).toBe(true);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(once);
  });

  it("KRİTİK: reddedilen öneri yanıtı sonradan gelirse eski hastanın nedeni yeni hazırlıkta yazmaz", async () => {
    await vetHazirlik();
    const istek = askida("/ai/pro/propose");
    mockDurum = { ...mockDurum, localized: true };
    await bekle();
    await sec(MIA);
    mockDurum = { ...BOSTA };
    await baslat();
    await istek.reddet(409, "ESKİ HASTANIN NEDENİ");
    expect(JSON.stringify(screen.toJSON())).not.toContain("ESKİ HASTANIN NEDENİ");
  });

  it("KRİTİK: hazırlık başlatma yanıtı hasta değiştikten sonra gelirse hazırlığa girilmez, açılan önizleme bırakılır", async () => {
    await vet();
    const istek = askida("/ai/pro/hazirlik/baslat");
    await baslat();
    await sec(MIA);
    await istek.yanitla(OK);
    expect(hazirlikta()).toBe(false);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(1);
  });

  it("KRİTİK: hazırlık başlatma REDDİ hasta değiştikten sonra gelirse yeni hastanın kutusuna yazılmaz", async () => {
    await vet();
    const istek = askida("/ai/pro/hazirlik/baslat");
    await baslat();
    await sec(MIA);
    await istek.reddet(409, "ESKİ RET");
    expect(JSON.stringify(screen.toJSON())).not.toContain("ESKİ RET");
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
  });

  it("KRİTİK: durum yoklamasının eski yanıtı yeni kimliğin ekranına yazılmaz", async () => {
    render(<Kabuk profil="researcher" />);
    await act(async () => {});
    await sec({ id: "o-1", name: "Örnek-1" });
    await act(async () => { fireEvent.press(screen.getByLabelText(/^Petri Kuyu/)); });
    let coz: (v: unknown) => void = () => undefined;
    mockGet.mockImplementationOnce(() => new Promise((r) => { coz = r; }));
    await bekle();
    await sec({ id: "o-2", name: "Örnek-2" });
    await act(async () => { coz({ ...BOSTA, model: "petri", targetsModel: "petri", targets: [C6] }); await Promise.resolve(); });
    expect(screen.queryByTestId("hedef-satir-11")).toBeNull();
  });
});

describe("öneri penceresi açıkken hasta seçimi düşer (kilit, hekim değişimi)", () => {
  async function pencereAcik() {
    await vetHazirlik();
    mockPost.mockImplementation(async (y) => (y === "/ai/pro/propose" ? ONERI : OK));
    mockDurum = { ...mockDurum, localized: true };
    await bekle();
    expect(onayPenceresi()).toBe(true);
    mockDurum = { ...BOSTA };
  }
  it("KRİTİK: pencere kapanır, seans başlamaz", async () => {
    await pencereAcik();
    await sec(null);
    expect(onayPenceresi()).toBe(false);
    expect(cagrilar("/ai/pro/start")).toHaveLength(0);
  });
  it("KRİTİK SIRA: onay uçuştayken hasta düşerse /start GÖNDERİLMEZ", async () => {
    await pencereAcik();
    const istek = askida("/ai/pro/approve");
    await act(async () => { fireEvent.press(screen.getByTestId("ai-onay-onayla")); });
    await sec(null);
    await istek.yanitla(OK);
    expect(cagrilar("/ai/pro/start")).toHaveLength(0);
  });
});

describe("#34 — son görüntü, hedefler ve biten seans önceki hastanındır", () => {
  const kare = { imageBase64: "QUJD", imageW: 640, imageH: 480, detected: true, reliability: 0.9, target: { x: 1, y: 2, z: 3 } };
  async function durmusHazirlik() {
    const u = await vetHazirlik();
    mockVision = { ...kare };
    await bekle();
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    mockDurum = { ...BOSTA };
    await bekle();
    expect(goruntu()).toBe(true); // ön-doğrulama: aynı hastada son görüntü durur
    return u;
  }

  it("KRİTİK: hasta değişince son görüntü kalkar; uçuştaki son kare sonradan gelse de çizilmez", async () => {
    await durmusHazirlik();
    await sec(MIA);
    expect(goruntu()).toBe(false);
    mockVision = { ...kare, imageBase64: "R0VD" };
    await bekle();
    expect(goruntu()).toBe(false);
  });

  it("KRİTİK: profil değişip ekran yeniden kurulunca da önceki profilin görüntüsü çizilmez", async () => {
    const u = await durmusHazirlik();
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    await bekle();
    await act(async () => { fireEvent.press(screen.getByLabelText(/^Petri Kuyu/)); });
    expect(goruntu()).toBe(false);
  });

  it("KARŞIT: aynı hastayla ekrandan çıkıp dönünce son görüntü durur", async () => {
    const u = await durmusHazirlik();
    await act(async () => { u.rerender(<Kabuk goster={false} />); });
    await act(async () => { u.rerender(<Kabuk />); });
    await bekle();
    expect(goruntu()).toBe(true);
  });

  it("KRİTİK: seans sürerken hasta değişirse seans KESİLMEZ; bitince kartı ve görüntüsü yeni hastada kalmaz", async () => {
    await vet();
    mockDurum = { ...BOSTA, active: true, localized: true, model: "kedi", ownerClientId: "web-id", organId: 1 };
    mockVision = { ...kare };
    await bekle();
    await sec(MIA);
    await bekle();
    expect(cagrilar("/ai/pro/stop")).toHaveLength(0);
    expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
    expect(screen.getByLabelText(/^AI Pro otonom (seansı|deneyi) durdur$/)).toBeTruthy();
    expect(goruntu()).toBe(true);
    mockDurum = { ...BOSTA };
    await bekle();
    expect(goruntu()).toBe(false);
    expect(screen.queryByTestId("ai-pro-son-seans")).toBeNull();
    await baslat();
    expect(govde("/ai/pro/hazirlik/baslat")).toMatchObject({ patient_id: "h-mia", organ_id: 0 });
  });

  it("KRİTİK: veterinerde süren seans Araştırma'da açılır; bitince kartı ve görüntüsü araştırmada kalmaz", async () => {
    const u = await vet();
    mockDurum = { ...BOSTA, active: true, localized: true, model: "kedi", ownerClientId: "web-id", organId: 1 };
    mockVision = { ...kare };
    await bekle();
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    await bekle();
    expect(screen.getByLabelText(/^AI Pro otonom (seansı|deneyi) durdur$/)).toBeTruthy();
    mockDurum = { ...BOSTA };
    await bekle();
    expect(goruntu()).toBe(false);
    expect(screen.queryByTestId("ai-pro-son-seans")).toBeNull();
  });

  it("KARŞIT: aynı hastanın biten seansı kartta durur", async () => {
    await vet();
    mockDurum = { ...BOSTA, active: true, localized: true, model: "kedi", ownerClientId: "web-id", organId: 1 };
    mockVision = { ...kare };
    await bekle();
    mockDurum = { ...BOSTA };
    await bekle();
    expect(screen.getByTestId("ai-pro-son-seans")).toBeTruthy();
    expect(goruntu()).toBe(true);
  });
});
