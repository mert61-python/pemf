// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #13 / 14 / 33 / 51 — ekran yalnız ÖLÇÜLENİ söyler.
 * ÖNCE: ilk saniyelerde önceki hazırlığın kuyusu («Kuyu C4 görünüyor», hedef B4), boş kabinde «Petri plakası görünüyor», hiçbir şey
 * bulunmamışken «Konum ölçülüyor», hiç başlamamışken «AI Pro durdu» yazıyordu.
 * SÖZLEŞME: sunucunun `evre`si (araniyor | olculuyor | bulundu) belirler; alan gelmezse (eski sunucu) özne bilgisine bakılır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = {};
const mockPost = jest.fn(async (_yol: string, _g?: unknown, _y?: unknown, _s?: { onHttpError?: (d: number, x?: string) => void }): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: async (yol: string) => (yol === "/ai/hazirlik" ? { moduller: [{ modul: "petri_yolo", hazir: true }] } : mockDurum),
  apiPost: (yol: string, ...a: []) => mockPost(yol, ...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
let mockVision: Record<string, unknown> | undefined;
let mockBagli = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: mockBagli, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com" }),
}));
jest.mock("@/components/domain/CabinCameraCard", () => ({ CabinCameraCard: () => null }));
jest.mock("@/components/domain/CabinCalibrationCard", () => ({ CabinCalibrationCard: () => null }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";

import { AppNavProvider, type SelectedPatient, useAppNav } from "@/context/AppNavContext";

import { AiProPanel } from "../AiProPanel";

const BOSTA = { active: false, localized: false };
let nav: ReturnType<typeof useAppNav>;
function Tasiyici({ profil }: { profil: "veterinarian" | "researcher" }) {
  nav = useAppNav();
  return (
    <AiProPanel patientName={nav.selectedPatient?.name ?? ""} secilebilirModeller={profil === "researcher" ? ["fantom", "petri"] : ["kedi"]} kullaniciKipi={profil} />
  );
}
function BaskaEkran() { nav = useAppNav(); return null; }
const Kabuk = ({ profil, goster = true }: { profil: "veterinarian" | "researcher"; goster?: boolean }) => (
  <AppNavProvider navigateTo={() => {}} profil={profil}>{goster ? <Tasiyici profil={profil} /> : <BaskaEkran />}</AppNavProvider>
);
const HASTA: SelectedPatient = { id: "h-1", name: "Pamuk" };
const bekle = async (ms = 3000) => {
  for (let t = 0; t < ms; t += 1000) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};
const baslat = () => act(async () => { fireEvent.press(screen.getByLabelText(/^AI Pro otonom (seansı|deneyi) başlat$/)); });
const ekran = () => JSON.stringify(screen.toJSON());
async function ac(profil: "veterinarian" | "researcher", model?: RegExp) {
  const u = render(<Kabuk profil={profil} />);
  await act(async () => {});
  await act(async () => { nav.setSelectedPatient(HASTA); });
  if (model) await act(async () => { fireEvent.press(screen.getByLabelText(model)); });
  return u;
}
beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...BOSTA };
  mockVision = undefined;
  mockBagli = true;
  mockPost.mockReset().mockResolvedValue({ status: "success" });
});
afterEach(() => jest.useRealTimers());

const SURER = () => i18n.t("ai.pro.hazirlikDurumu.surer");
const satir = (ad: string, durum: string) => screen.queryByTestId(`aipro-hazirlik-ilerleme-${ad}-${durum}`) !== null;
const oku = async (d: Record<string, unknown>) => { mockDurum = { ...BOSTA, hazirlikActive: true, ...d }; await bekle(); };

describe("#14 / #33 — hazırlığın evresi", () => {
  it("KRİTİK SIRA (petri): araniyor → olculuyor → araniyor; «görünüyor» ve «Konum ölçülüyor» yalnız ölçülürken yazar", async () => {
    await ac("researcher", /^Petri Kuyu/);
    await baslat();
    expect(screen.queryByText(SURER())).toBeNull();
    await oku({ evre: "araniyor", subjectDetected: true, catDetected: true }); // evre bağlayıcıdır: önceki hazırlıktan kalan bayrak yazdırmaz
    expect([satir("ozne", "pending"), satir("ozne", "done")]).toEqual([true, false]);
    expect(screen.queryByText(SURER())).toBeNull();
    await oku({ evre: "olculuyor", subjectDetected: true });
    expect(satir("ozne", "done")).toBe(true);
    expect(screen.getByText(SURER())).toBeTruthy();
    await oku({ evre: "araniyor" });
    expect(satir("ozne", "pending")).toBe(true);
    expect(screen.queryByText(SURER())).toBeNull();
  });

  it("KRİTİK (kedi): hayvan aranırken «Konum ölçülüyor» yazmaz; görününce yazar, bulununca kalkar", async () => {
    await ac("veterinarian");
    await baslat();
    await oku({ evre: "araniyor" });
    expect(screen.queryByText(SURER())).toBeNull();
    expect(ekran()).toContain("ilk ölçüm bekleniyor");
    expect(ekran()).not.toContain("Hayvan görünüyor");
    await oku({ evre: "olculuyor", catDetected: true });
    expect(screen.getByText(SURER())).toBeTruthy();
    expect(ekran()).toContain("Hayvan görünüyor");
    mockPost.mockResolvedValue(null); // öneri henüz yok: hazırlıkta kalır
    await oku({ evre: "bulundu", localized: true, catDetected: true });
    expect(screen.queryByText(SURER())).toBeNull();
  });

  it("canlı kare durum yoklamasından önce gelir: evresi hemen yazar; bağlantı koptuysa yoklamanınki geçerlidir", async () => {
    const u = await ac("researcher", /^Petri Kuyu/);
    await baslat();
    await oku({ evre: "araniyor" });
    mockVision = { imageBase64: "QUJD", evre: "olculuyor", detected: false };
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    expect(satir("ozne", "done")).toBe(true);
    mockBagli = false;
    await act(async () => { u.rerender(<Kabuk profil="researcher" />); });
    expect(satir("ozne", "pending")).toBe(true);
  });

  it("KARŞIT (eski sunucu, evre yok): özne bayrağı belirler", async () => {
    await ac("researcher", /^Petri Kuyu/);
    await baslat();
    await oku({ subjectDetected: false });
    expect(satir("ozne", "pending")).toBe(true);
    await oku({ subjectDetected: true });
    expect(satir("ozne", "done")).toBe(true);
    expect(screen.getByText(SURER())).toBeTruthy();
  });
});

describe("#13 — seansın hedefi", () => {
  const ONERI = {
    proposalId: "p-1", hedefGosterim: "Kuyu B4", meta: {},
    specs: { model: "petri", organ_id: 8, target_label: "Kuyu B4", duration_minutes: 20, freq: 100, coils: [], odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
  };
  it("KRİTİK: onaylanan kuyu yazar — sunucu ilk saniyelerde eski kuyunun adını yollasa da", async () => {
    mockPost.mockImplementation(async (yol: string) => (yol === "/ai/pro/propose" ? ONERI : { status: "success", ownerClientId: "web-id" }));
    await ac("researcher", /^Petri Kuyu/);
    await baslat();
    await oku({ evre: "bulundu", localized: true, subjectDetected: true });
    await bekle();
    mockVision = { imageBase64: "QUJD", detected: true, reliability: 0.9 };
    mockDurum = { active: true, ownerClientId: "web-id", targetLabel: "Kuyu C4" };
    await act(async () => { fireEvent.press(screen.getByTestId("ai-onay-onayla")); });
    await bekle();
    expect(screen.getByTestId("aipro-goruntu-durumu").props.children).toBe("Kuyu B4 görünüyor · güven %90");
  });

  it("panel yeniden açılınca onaylanan ad bilinmez: sunucunun adı yazar; o da boşsa (ilk ölçüm gelmedi) modelin genel adı", async () => {
    mockDurum = { active: true, model: "petri", targetLabel: "Kuyu C4" };
    mockVision = { imageBase64: "QUJD", detected: true, reliability: 0.9 };
    await ac("researcher");
    await bekle();
    expect(screen.getByTestId("aipro-goruntu-durumu").props.children).toBe("Kuyu C4 görünüyor · güven %90");
    mockDurum = { active: true, model: "petri", targetLabel: "" };
    await bekle();
    expect(screen.getByTestId("aipro-goruntu-durumu").props.children).toBe("Kuyu görünüyor · güven %90");
  });
});

describe("#51 — «AI Pro durdu» yalnız çalıştıktan sonra", () => {
  const DURDU = () => i18n.t("ai.pro.kamera.durdu");
  it("KRİTİK: hiç başlamadan «Kamera kapalı»; hazırlık başlayıp durunca «AI Pro durdu»; başka hastada yeniden «Kamera kapalı»", async () => {
    await ac("veterinarian");
    expect(ekran()).not.toContain(DURDU());
    expect(screen.getByText("Kamera kapalı")).toBeTruthy();
    await baslat();
    expect(screen.queryByText("Kamera kapalı")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    expect(screen.getByText(DURDU())).toBeTruthy();
    await act(async () => { nav.setSelectedPatient({ id: "h-2", name: "Mia" }); });
    expect(screen.getByText("Kamera kapalı")).toBeTruthy();
  });

  it("KRİTİK: hazırlık öneriyle bitince ve öneri kapatılınca son görüntünün başlığı «durdu» demez; başka ekrandan dönünce de", async () => {
    mockPost.mockImplementation(async (yol: string) => (yol === "/ai/pro/propose"
      ? { proposalId: "p-1", specs: { duties: [10], phases: [0], frequency: 100, duration_minutes: 20 }, meta: {}, surusAcik: true }
      : { status: "success" }));
    const u = await ac("veterinarian");
    await baslat();
    mockDurum = { ...BOSTA, hazirlikActive: true, evre: "bulundu", localized: true, catDetected: true, reliability: 0.9, targetX: 1, targetY: 2, targetZ: 3 };
    mockVision = { imageBase64: "QUJD", evre: "bulundu", detected: true, reliability: 0.9, target: { x: 1, y: 2, z: 3 } };
    await bekle(9000);
    expect(mockPost.mock.calls.filter(([y]) => y === "/ai/pro/propose")).toHaveLength(1);
    mockDurum = { ...BOSTA };
    await bekle();
    expect(screen.getByTestId("aipro-son-goruntu").props.children).toBe("Son görüntü, canlı değil");
    await act(async () => { u.rerender(<Kabuk profil="veterinarian" goster={false} />); });
    await act(async () => { u.rerender(<Kabuk profil="veterinarian" />); });
    expect(ekran()).not.toContain(DURDU());
  });

  it("başka ekrana gidip dönünce hatırlanır; süren seans bitince de «AI Pro durdu»", async () => {
    const u = await ac("veterinarian");
    await baslat();
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    await act(async () => { u.rerender(<Kabuk profil="veterinarian" goster={false} />); });
    await act(async () => { u.rerender(<Kabuk profil="veterinarian" />); });
    expect(screen.getByText(DURDU())).toBeTruthy();
    await act(async () => { nav.setSelectedPatient({ id: "h-2", name: "Mia" }); });
    mockDurum = { ...BOSTA, active: true, ownerClientId: "baska" };
    await bekle();
    mockDurum = { ...BOSTA };
    await bekle();
    expect(screen.getByText(DURDU())).toBeTruthy();
  });
});
